/** Checklists (docs/specs/PLAYTESTS.md §6.4): the gear rack, one check per press. */
import { quiet } from '../act';
import { courseStep, followThrough, force, hooksOf, standBy, stepNow, tick } from './common';
import type { Solver } from './types';
import { goTo } from '../walker';

type Rack = { x: number; z: number; h?: number; heading?: number };

/** The gear rack: stand at it, press E, and let each check play, while the quest waits on its checks. */
export const gear: Solver = async (ctx) => {
  const { g, d, isle, puzzle, quest, runtimeId } = ctx;
  const checks = courseStep(puzzle, 'checks');
  for (let i = 0; i < 8 && (await stepNow(g, quest)) === checks; i++) {
    tick(ctx);
    const rack = (await g.puzzle<{ rack: Rack }>(runtimeId, 'spots'))?.rack;
    if (!rack) {
      g.report.fail(isle.id, `${puzzle.name}: no rack spot`);
      return force(ctx);
    }
    await goTo(g, isle.id, rack.x, rack.z, rack.h ?? rack.heading, undefined, 'the gear rack', (f) => !!f);
    const h = rack.h ?? rack.heading ?? (await g.state()).heading;
    await g.look(h + 0.3, 0.2);
    await g.wait(400);
    if (!(await g.state()).focus && !(await standBy(g, rack.x, rack.z, (f) => !!f))) {
      g.report.fail(isle.id, `${puzzle.name}: the rack never takes focus`);
      return force(ctx);
    }
    await g.tap('KeyE');
    await g.wait(600);
    await g.waitFor(`!${hooksOf(runtimeId)}?.state()?.busy`, 30_000);
    await d.run(`${puzzle.name} check ${i + 1}`, quiet, 30_000);
  }
  if ((await stepNow(g, quest)) === checks) {
    g.report.fail(isle.id, `${puzzle.name}: ${quest} still at ${checks} after 8 presses`);
    return force(ctx);
  }
  await followThrough(ctx);
  return 'played';
};
