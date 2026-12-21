/**
 * One island played start to finish by one persona (docs/specs/PLAYTESTS.md §6.3): arrive, wander if
 * the persona wanders, follow the main quests the way the tracker and the compass lead (a puzzle's
 * steps go to its solver, the rest to the step's NPC or target), then the optional quests, the
 * chests, and the gangway. Every id comes from the course model and the course's playtest JSON.
 */
import { SHIP_TARGET } from '../../../src/game/compass-goals';
import { setupPlan, type SetupPlan } from '../../lib/setup-forms.mjs';
import { arrive, ashore, board, collect, puzzleId, quiet, talk } from './act';
import type { CourseModel, IslandModel, PuzzleRef } from './course-model';
import { Driver, firstBias, type DrivePlan } from './drive';
import type { Game, Hitch, HitchCause } from './game';
import type { Persona } from './personas';
import type { CaseResult, Report } from './report';
import { isCeremony, namesStep, owns, playStepTarget } from './solvers/common';
import { hoistEvery } from './solvers/classify';
import { solvePuzzle } from './solvers/index';

/** A course's playtest answers (`tools/playtest/courses/<id>.json`): what the course's own forms need. */
export interface CourseConfig {
  /** App tasks put off with Later (the rest are confirmed). */
  cardLater: string[];
  /** Quizzes a careful persona still answers wrong once. */
  wrongOnce: string[];
  /** The fork form's answers in the order it opens. */
  fork: string[];
  /** What the fork form must read back for an address. */
  forkRead: string | null;
  /** The setup forms' answers by kind (the default plan when left out). */
  setup?: SetupPlan;
  /** A coverage gap fails the run (a finished course); left out, gaps are only reported (§13). */
  gateCoverage?: boolean;
}

/** Steps the main loop may take on one island before it gives up. */
const MAX_STEPS = 80;
/** A step that doesn't move this many times running is stuck. */
const STUCK_AFTER = 2;
const STEP_MS = 120_000;
const OPTIONAL_ROUNDS = 3;
/** How far from the captain a cast member may stand and still count as this island's. */
const CAST_REACH = 700;

export async function playIsland(
  g: Game,
  model: CourseModel,
  isle: IslandModel,
  persona: Persona,
  cfg: CourseConfig,
  opts: { fixture?: boolean; label?: string } = {},
): Promise<CaseResult | null> {
  const { report } = g;
  report.begin(isle.id, opts.label ?? persona.id);
  const plan: DrivePlan = {
    wrongOnce: new Set(persona.wrongOnce ? cfg.wrongOnce : []),
    wrongAll: persona.wrongAll,
    cardLater: cfg.cardLater,
    setup: persona.skipSetup ? setupPlan('skip') : (cfg.setup ?? setupPlan()),
    fork: persona.skipSetup ? ['skip'] : cfg.fork,
    forkRead: persona.skipSetup ? null : cfg.forkRead,
    stations: model.stations,
    wrongFirst: persona.wrongFirst,
    trials: model.trials[isle.chapter] ?? [],
    failTrialFirst: persona.failTrialFirst,
  };
  const d = new Driver(g, isle.id, plan);
  g.onBusy = async () => void (await d.settle('on the way'));
  const puzzles = model.puzzlesOn(isle.id);
  const feed = questFeed(g, isle);
  let lost = 0;
  try {
    await arrive(g, model, isle, d, { fixture: opts.fixture });
    // Arriving sets the islands before this one's quests: those events aren't this case's.
    await g.events();
    lost = g.lostEvents;
    d.every = await overlays(g, isle, persona, puzzles);
    if (persona.wander) await wander(g, model, isle, d);
    await mainQuests(g, model, isle, persona, d, puzzles);
    await feed.drain();
    checkTrials(g, isle, plan, d);
    const sealed = plan.trials.length ? await g.isle<boolean>(isle.id, 'showing', 'sealed') : null;
    if (sealed === false) report.fail(isle.id, `the island doesn't show its seal after the trial`);
    if (persona.optional || persona.collect) await ashore(g, isle.id, d);
    if (persona.optional) await optionalQuests(g, model, isle, persona, d, puzzles);
    if (persona.collect) await collect(g, model, isle, d);
    const target = model.mainTarget(isle.id, await g.quests());
    if (target === SHIP_TARGET || target?.ids.includes(SHIP_TARGET.ids[0]!)) await board(g, isle.id);
    else
      report.fail(
        isle.id,
        `the compass points at ${target?.ids.join(', ') ?? 'nothing'}, not the ship, at the end`,
      );
  } catch (e) {
    report.fail(isle.id, `the run threw: ${e instanceof Error ? (e.stack ?? e.message) : String(e)}`);
    await g.shot('threw').catch(() => undefined);
  }
  await feed.drain().catch(() => undefined);
  await sidePlays(g, puzzles, feed.done).catch(() => undefined);
  if (g.lostEvents > lost)
    report.note(`the session's event log dropped ${g.lostEvents - lost} event(s): coverage may be short`);
  for (const [what, orders] of [
    ['quiz', d.quizOrders],
    ['card', d.cardOrders],
  ] as const) {
    const bias = firstBias(orders);
    if (bias) report.fail(isle.id, `${what} shuffle: ${bias}`);
  }
  await checkHitches(g, report, isle.id);
  for (const e of g.takeErrors()) report.fail(isle.id, `console: ${e.slice(0, 400)}`);
  if (g.pad && g.keyboardFallbacks.size)
    report.note(
      `pad: keys with no pad input, pressed on the keyboard: ${[...g.keyboardFallbacks].map(([k, n]) => `${k} ×${n}`).join(', ')}`,
    );
  report.trace('actions', { hash: g.actionHash(), count: g.actionCount });
  return report.end();
}

/**
 * The session's quest events for this island's quests: every step set is a step reached (a script
 * sets steps the step loop never sees), and each quest that reached `done` is kept for `sidePlays`.
 */
function questFeed(g: Game, isle: IslandModel): { done: Set<string>; drain(): Promise<void> } {
  const mine = new Set(isle.quests.map((q) => q.id));
  const done = new Set<string>();
  return {
    done,
    async drain() {
      for (const e of await g.events()) {
        if (e.kind !== 'quest' || !mine.has(e.id) || !e.step) continue;
        if (e.step === 'done') done.add(e.id);
        else g.report.reached(e.id, e.step);
      }
    },
  };
}

/**
 * The puzzles no solver plays, counted as played from what the session shows: a ceremony (a script's
 * cue, with no puzzle object) once its quest is done, and a side activity with no quest once its
 * `solved` hook holds (a board played inside a talk, like Rook's dispatch board).
 */
async function sidePlays(g: Game, puzzles: readonly PuzzleRef[], done: ReadonlySet<string>): Promise<void> {
  for (const p of puzzles) {
    if (isCeremony(p) && done.has(p.quest!)) g.report.played(p.name);
    if (p.quest || g.report.hasPlayed(p.name)) continue;
    const id = await puzzleId(g, p);
    if (id && (await g.puzzle(id, 'solved')) === true) g.report.played(p.name);
  }
}

/**
 * An island's quest-less overlay that plays inside a talk (a hoist): answered by the driver at every
 * step, and its puzzle counted as played the first time it acts. Null when the island has none.
 */
async function overlays(
  g: Game,
  isle: IslandModel,
  persona: Persona,
  puzzles: readonly PuzzleRef[],
): Promise<Driver['every']> {
  if ((await g.isle(isle.id, 'hoist')) === null) return null;
  const hoist = hoistEvery(g, isle.id, persona.solve);
  const name = puzzles.find((p) => !p.quest && !p.disabled && p.mechanic === 'classify')?.name ?? 'hoist';
  return async () => {
    const r = await hoist();
    if (r === 'handled') g.report.played(name);
    return r;
  };
}

/** Talks to everyone on the island before the main route (beats out of order). */
async function wander(g: Game, model: CourseModel, isle: IslandModel, d: Driver): Promise<void> {
  const first = model.islands.indexOf(isle) === 0;
  const me = await g.state();
  const cast = (await g.cast(first))
    .filter((c) => c.talks && Math.hypot(c.x - me.x, c.z - me.z) < CAST_REACH)
    .sort((a, b) => a.id.localeCompare(b.id));
  for (const c of cast) {
    g.act('wander', { npc: c.id });
    await talk(g, isle.id, c.id);
    await d.run(`wander ${c.id}`, quiet, 60_000);
  }
}

/**
 * The puzzle that plays a quest step. `live` is the save's step (undefined before the quest starts,
 * where the model reads `start`): a puzzle that names no steps (a ceremony) plays only a started quest,
 * since the start belongs to the quest's NPC or target.
 */
function stepPuzzle(
  puzzles: readonly PuzzleRef[],
  quest: string,
  step: string | undefined,
  live: string | undefined,
): PuzzleRef | undefined {
  if (!step) return undefined;
  return puzzles.find((p) => (live === undefined ? namesStep(p, quest, step) : owns(p, quest, step)));
}

/**
 * Plays a quest step the way the tracker leads: its puzzle's solver, or its NPC or target. True when
 * the save's step moved.
 */
async function playStep(
  g: Game,
  model: CourseModel,
  isle: IslandModel,
  persona: Persona,
  d: Driver,
  puzzles: readonly PuzzleRef[],
  quest: string,
  step: string | undefined,
  live: string | undefined,
): Promise<boolean> {
  const puzzle = stepPuzzle(puzzles, quest, step, live);
  if (puzzle && step) {
    await solvePuzzle({ g, d, model, isle, puzzle, quest, step, mode: persona.solve });
    return (await g.quests())[quest] !== live;
  }
  return playStepTarget({ g, d, isle, puzzle: { name: quest } }, quest, live, STEP_MS);
}

async function mainQuests(
  g: Game,
  model: CourseModel,
  isle: IslandModel,
  persona: Persona,
  d: Driver,
  puzzles: readonly PuzzleRef[],
): Promise<void> {
  let stuck = 0;
  for (let i = 0; i < MAX_STEPS; i++) {
    const quests = await g.quests();
    const cur = model.current(isle.id, quests);
    if (!cur) return;
    const live = quests[cur.id];
    g.report.reached(cur.id, cur.step);
    const ids = isle.targets[`${cur.id}:${cur.step}`]?.ids ?? [];
    // A puzzle may own a step that also points at the ship (it's played from the helm).
    if (!stepPuzzle(puzzles, cur.id, cur.step, live) && ids.includes(SHIP_TARGET.ids[0]!)) return;
    const left = d.trialsLeft;
    if (await playStep(g, model, isle, persona, d, puzzles, cur.id, cur.step, live)) stuck = 0;
    else if (d.trialsLeft > left) g.report.note(`${cur.id}:${cur.step}: left the trial on purpose`);
    else if (++stuck >= STUCK_AFTER) {
      g.report.fail(isle.id, `${cur.id}:${cur.step} didn't move after ${STUCK_AFTER} tries`);
      await g.shot(`stuck-${cur.id}-${cur.step}`);
      return;
    }
  }
  g.report.fail(isle.id, `the main quests weren't done after ${MAX_STEPS} steps`);
}

/** The trial was offered and passed (after the persona's failed first try, if it fails one). */
function checkTrials(g: Game, isle: IslandModel, plan: DrivePlan, d: Driver): void {
  if (!plan.trials.length) return;
  const want = plan.failTrialFirst ? 2 : 1;
  if (d.trialRounds < want)
    g.report.fail(isle.id, `the trial was played ${d.trialRounds} time(s), expected ${want}`);
}

async function optionalQuests(
  g: Game,
  model: CourseModel,
  isle: IslandModel,
  persona: Persona,
  d: Driver,
  puzzles: readonly PuzzleRef[],
): Promise<void> {
  for (const q of isle.optional) {
    for (let round = 0; round < OPTIONAL_ROUNDS; round++) {
      const step = (await g.quests())[q.id];
      if (step === 'done') break;
      g.report.reached(q.id, step ?? 'start');
      if (!(await playStep(g, model, isle, persona, d, puzzles, q.id, step, step))) break;
    }
    const end = (await g.quests())[q.id];
    if (end !== 'done') {
      g.report.fail(isle.id, `optional ${q.id} stopped at ${end ?? 'not started'}`);
      await g.shot(`optional-${q.id}`);
    }
  }
}

/** Fails `at` with a line for each cause of the hitch guard's growth so far (it must stay empty). */
export async function checkHitches(g: Game, report: Report, at: string): Promise<void> {
  const hitches = await g.hitches().catch(() => []);
  if (!hitches.length) return;
  const causes = await g.hitchCauses().catch(() => []);
  const where = await g.hitchWhere().catch(() => []);
  for (const line of explainHitches(hitches, causes, where)) report.fail(at, `hitch: ${line}`);
}

/**
 * One line for each cause of the hitch guard's growth: what was drawn, in which step, how often. Hitches
 * with no cause the probe saw (growth outside a draw) are listed by time.
 */
export function explainHitches(
  hitches: readonly Hitch[],
  causes: readonly HitchCause[],
  where: readonly { t: number; step: string; at: string }[] = [],
): string[] {
  const lines = new Map<string, { n: number; first: number; grew: string }>();
  for (const h of hitches) {
    // Growth after a frame's last draw is noted at the next draw: take that frame's if none is this one's.
    const exact = causes.filter((c) => Math.abs(c.t - h.t) < 1e-6);
    const next = causes.find((c) => c.t > h.t && c.t - h.t < 0.5);
    const here = exact.length ? exact : next ? [next] : [];
    const w = where.find((x) => Math.abs(x.t - h.t) < 1e-6);
    const place = w ? `, ${w.at}, during "${w.step}"` : '';
    const grew = (c: Hitch) =>
      [
        c.programs ? `+${c.programs} shader` : '',
        c.geometries ? `+${c.geometries} geometry` : '',
        c.textures ? `+${c.textures} texture` : '',
      ]
        .filter(Boolean)
        .join(' ');
    const keys = here.length
      ? here.map(
          (c) =>
            [
              `${c.object} (${c.material}${c.why ? `, ${c.why}` : ''}) in "${c.step}"${place}`,
              grew(c),
            ] as const,
        )
      : [[`no draw seen at t=${h.t.toFixed(1)}${h.stage ? ` (${h.stage})` : ''}${place}`, grew(h)] as const];
    for (const [key, what] of keys) {
      const line = lines.get(key);
      if (line) line.n++;
      else lines.set(key, { n: 1, first: h.t, grew: what });
    }
  }
  return [...lines].map(
    ([key, l]) => `${l.grew} at t=${l.first.toFixed(1)}${l.n > 1 ? ` (×${l.n})` : ''}: ${key}`,
  );
}
