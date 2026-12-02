/** Circuits (docs/specs/PLAYTESTS.md §6.4): each lap's stations through `act.circuit`. */
import { circuit as playLap, talk } from '../act';
import { followThrough, npcFor, stepNow, tick } from './common';
import type { Solver } from './types';

export const circuit: Solver = async (ctx) => {
  const { g, d, isle, puzzle, quest, runtimeId: id } = ctx;
  const laps = puzzle.laps.length
    ? puzzle.laps
    : [{ id: puzzle.id, quest, step: ctx.step, solved: 'solved', close: '' }];
  for (let guard = 0; guard < 6; guard++) {
    tick(ctx);
    let lap = null;
    for (const l of laps) if (l.quest === quest && (await stepNow(g, l.quest)) === l.step) lap = l;
    if (!lap) break;
    if (!(await g.puzzle(id, 'station'))) {
      const npc = npcFor(isle, lap.quest, lap.step);
      if (npc) await talk(g, isle.id, npc);
      await d.run(`${puzzle.name} ${lap.step} start`, () => false, 3000);
    }
    await playLap(g, d, isle.id, id, lap.quest, lap.step);
    if ((await stepNow(g, lap.quest)) === lap.step) {
      g.report.fail(isle.id, `${puzzle.name}: ${lap.quest} stays at ${lap.step} after its lap`);
      break;
    }
  }
  await followThrough(ctx);
  return 'played';
};
