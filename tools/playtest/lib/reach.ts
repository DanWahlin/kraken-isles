/**
 * The compass reach check (docs/specs/PLAYTESTS.md §10 Reach, §15 P2): on each island, from its
 * landing, the walker follows the compass to every quest step's target in the course model and must
 * come within reach of it (the target takes the focus, or the captain stands inside its radius). The
 * quest state is set for each step (a check, not a journey: §7's L1 setup), and the walk is real input
 * only. Each step's compass target must be one of the pack's ids for it (the Guidance oracle). Misses
 * are failures with the place the walker stopped.
 */
import { SHIP_TARGET } from '../../../src/game/compass-goals';
import { arrive } from './act';
import type { CourseModel, IslandModel } from './course-model';
import type { Driver } from './drive';
import type { Game, Target } from './game';
import { probe, walk, type WalkProbe } from './walker';

export interface ReachResult {
  key: string;
  ok: boolean;
  /** Not checked: the step's thing is placed only once its puzzle runs (it's parked far off until then). */
  skipped?: boolean;
  metres: number;
  seconds: number;
  why?: string;
}

/** A target id matches an interaction id (a trailing `*` is a prefix). */
export const matches = (ids: readonly string[], id: string | null) =>
  !!id && ids.some((t) => (t.endsWith('*') ? id.startsWith(t.slice(0, -1)) : t === id));

const SHIP = SHIP_TARGET.ids[0]!;
/** Farther than this (m) from the captain on the island is parked, not placed. */
const PLACED = 1500;

export async function reachIsland(
  g: Game,
  model: CourseModel,
  isle: IslandModel,
  d: Driver,
): Promise<ReachResult[]> {
  const out: ReachResult[] = [];
  await arrive(g, model, isle, d);
  const quests = [...isle.main, ...isle.optional];
  for (const q of quests) {
    for (const step of model.steps(q)) {
      if (step === 'done') continue;
      const key = `${q.id}:${step}`;
      const target = isle.targets[key];
      if (!target) continue;
      g.report.trace('setup', { quest: q.id, step });
      await g.D(`d.quest(${JSON.stringify(q.id)}, ${JSON.stringify(step)})`);
      await g.wait(400);
      await d.settle(`${key} setup`, 60_000);
      if ((await g.state()).mode !== 'walk') {
        out.push({ key, ok: false, metres: 0, seconds: 0, why: `not ashore (${(await g.state()).mode})` });
        g.report.fail(isle.id, `reach ${key}: the captain isn't ashore after the step was set`);
        continue;
      }
      out.push(await reachOne(g, isle, key, target.ids, !!q.optional));
    }
    await g.D(`d.quest(${JSON.stringify(q.id)}, 'done')`);
    await g.wait(300);
    await d.settle(`${q.id} done`, 60_000);
  }
  return out;
}

async function reachOne(
  g: Game,
  isle: IslandModel,
  key: string,
  ids: readonly string[],
  optional: boolean,
): Promise<ReachResult> {
  const t0 = Date.now();
  const from = await g.state();
  const ship = ids.includes(SHIP);
  // Guidance: where the compass points is one of the step's targets.
  const c = await g.compass();
  if (!optional && !ship && c.main && !c.main.ids.every((id) => ids.includes(id)))
    g.report.fail(isle.id, `reach ${key}: the compass is on ${c.main.ids.join(', ')}, not ${ids.join(', ')}`);
  // A puzzle parks its parts far off until it runs (its quest set by hand doesn't run it).
  const placed = (await g.targets(ids)).filter((t) => Math.hypot(t.x - from.x, t.z - from.z) < PLACED);
  const live = placed.filter((t) => t.on);
  let aim: Target | null = null;
  if (!ship) {
    aim = nearest(live.length ? live : placed, from.x, from.z);
    if (!aim) {
      const anywhere = (await g.targets(ids)).length > 0;
      if (anywhere) {
        g.report.note(
          `reach ${key}: ${ids.join(', ')} is placed only once its puzzle runs (not checked here)`,
        );
        return { key, ok: false, skipped: true, metres: 0, seconds: 0, why: 'placed by its puzzle' };
      }
      g.report.fail(isle.id, `reach ${key}: none of ${ids.join(', ')} is in the world`);
      return { key, ok: false, metres: 0, seconds: 0, why: 'no target' };
    }
  }
  const inReach = (p: WalkProbe) => {
    if (ship) return /Board/.test(p.prompt);
    if (matches(ids, p.focus)) return true;
    return !!aim && Math.hypot(p.x - aim.x, p.z - aim.z) <= aim.radius && Math.abs(p.y - aim.y) < 2;
  };
  const useCompass = !optional && !!c.aim && Math.hypot(c.aim.x - from.x, c.aim.z - from.z) < PLACED;
  const ok = await walk(g, isle.id, {
    label: key,
    to: useCompass || ship ? 'compass' : { x: aim!.x, y: aim!.y, z: aim!.z },
    until: inReach,
  });
  const end = await probe(g, from);
  const res: ReachResult = {
    key,
    ok: ok || inReach(end),
    metres: Math.round(Math.hypot(end.x - from.x, end.z - from.z)),
    seconds: Math.round((Date.now() - t0) / 100) / 10,
  };
  g.act('reach', { key, ok: res.ok, m: res.metres, s: res.seconds });
  if (!res.ok) {
    res.why = `stopped at (${end.x.toFixed(1)}, ${end.y.toFixed(1)}, ${end.z.toFixed(1)})`;
    g.report.fail(isle.id, `reach ${key}: the walker never came in reach of ${ids.join(', ')} (${res.why})`);
    await g.shot(`reach-miss-${key}`);
  }
  return res;
}

function nearest(list: readonly Target[], x: number, z: number): Target | null {
  let best: Target | null = null;
  for (const t of list)
    if (!best || Math.hypot(t.x - x, t.z - z) < Math.hypot(best.x - x, best.z - z)) best = t;
  return best;
}
