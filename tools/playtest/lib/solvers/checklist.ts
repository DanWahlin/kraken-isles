/** Checklists (docs/specs/PLAYTESTS.md §6.4): the gear rack, one check per press. */
import { quiet } from '../act';
import { courseStep, followThrough, force, hooksOf, standBy, stepNow, tick } from './common';
import type { Solver } from './types';
import { goTo } from '../walker';

type Rack = { x: number; z: number; h?: number; heading?: number };
const RACK = 'gear:rack';
type RackState = { intro: boolean; next: number; staleShown: boolean; signedIn: boolean };

/**
 * The gear rack: stand at it, press E, and let each check play, while the quest waits on its checks.
 * A press can land as a line ends and do nothing: those are counted apart, with a pause after each.
 */
export const gear: Solver = async (ctx) => {
  const { g, d, isle, puzzle, quest, runtimeId } = ctx;
  const checks = courseStep(puzzle, 'checks');
  const progress = async () => {
    const s = await g.puzzle<RackState>(runtimeId, 'state');
    return s ? `${s.intro}:${s.next}:${s.staleShown}:${s.signedIn}` : '';
  };
  let presses = 0;
  for (let idle = 0; presses < 24 && idle < 5 && (await stepNow(g, quest)) === checks; presses++) {
    tick(ctx);
    const before = await progress();
    const rack = (await g.puzzle<{ rack: Rack }>(runtimeId, 'spots'))?.rack;
    if (!rack) {
      g.report.fail(isle.id, `${puzzle.name}: no rack spot`);
      return force(ctx);
    }
    // Bo stands beside his rack: only the rack's own focus will do.
    const atRack = (f: string | null) => f === RACK;
    await goTo(g, isle.id, rack.x, rack.z, rack.h ?? rack.heading, undefined, 'the gear rack', atRack);
    const h = rack.h ?? rack.heading ?? (await g.state()).heading;
    await g.look(h + 0.3, 0.2);
    await g.wait(400);
    if (!atRack((await g.state()).focus) && !(await standBy(g, rack.x, rack.z, atRack))) {
      g.report.fail(isle.id, `${puzzle.name}: the rack never takes focus`);
      return force(ctx);
    }
    await g.tap('KeyE');
    await g.wait(600);
    await g.waitFor(`!${hooksOf(runtimeId)}?.state()?.busy`, 30_000);
    await d.run(`${puzzle.name} check ${presses + 1}`, quiet, 30_000);
    if ((await progress()) === before) {
      idle++;
      await g.wait(1000);
    } else idle = 0;
  }
  if ((await stepNow(g, quest)) === checks) {
    g.report.fail(isle.id, `${puzzle.name}: ${quest} still at ${checks} after ${presses} presses`);
    return force(ctx);
  }
  await followThrough(ctx);
  return 'played';
};
