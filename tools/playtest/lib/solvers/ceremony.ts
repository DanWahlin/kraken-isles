/**
 * Ceremonies (docs/specs/PLAYTESTS.md §6.4): the paint stand, the christening, and the songs and
 * scenes that are a talk and a watch. The driver answers whatever they put on the screen.
 */
import { board, quiet, talk } from '../act';
import { goTo } from '../walker';
import { courseStep, facing, followThrough, force, npcFor, standBy, stepNow, tick } from './common';
import type { Solver } from './types';

type Spot = { x: number; z: number; heading?: number; h?: number };

/** A talk and a watch: each step's NPC (or target), then the driver until the quest moves on. */
export const ceremony: Solver = async (ctx) => {
  await followThrough(ctx, 150_000);
  return 'played';
};

/** The paint stand: stand at it, press E, pick the first sail and confirm. */
export const palette: Solver = async (ctx) => {
  const { g, isle, runtimeId, puzzle } = ctx;
  tick(ctx);
  const sp = await g.puzzle<Spot>(runtimeId, 'spot');
  if (!sp) {
    g.report.fail(isle.id, `${puzzle.name}: no spot()`);
    return force(ctx);
  }
  const h = sp.heading ?? sp.h ?? 0;
  await goTo(g, isle.id, sp.x, sp.z, h, undefined, 'the paint stand', (f) => !!f?.endsWith(':stand'));
  await g.look(h + 0.25, 0.22);
  await g.wait(500);
  let focused = (await g.state()).focus?.endsWith(':stand') ?? false;
  if (!focused)
    focused = await standBy(
      g,
      sp.x + Math.sin(h) * 1.2,
      sp.z + Math.cos(h) * 1.2,
      (f) => !!f?.endsWith(':stand'),
    );
  if (!focused) {
    g.report.fail(isle.id, `${puzzle.name}: the stand never takes focus`);
    return force(ctx);
  }
  await g.tap('KeyE');
  if (!(await g.waitFor(`!!document.querySelector('.ci-palette-card[data-id]')`, 8000))) {
    g.report.fail(isle.id, `${puzzle.name}: E at the stand opened no cards`);
    return force(ctx);
  }
  tick(ctx);
  g.act('click', { sel: 'palette-card' });
  await g.page.click('.ci-palette-card[data-id]');
  await g.wait(300);
  g.act('click', { sel: 'palette-primary' });
  await g.page.click('.ci-palette-actions .ci-btn.primary');
  await g.wait(600);
  await ctx.d.run(`${puzzle.name} painted`, quiet, 30_000);
  await followThrough(ctx);
  return 'played';
};

/** The christening: talk to its NPC, watch the naming and the throw, then board and sail. */
export const christening: Solver = async (ctx) => {
  const { g, d, isle, puzzle, quest } = ctx;
  const start = courseStep(puzzle, 'start');
  const sail = courseStep(puzzle, 'sail');
  const past = (s: string | undefined) => s === sail || s === 'done';
  if ((await stepNow(g, quest)) === start) {
    const npc = npcFor(isle, quest, start);
    if (npc) await talk(g, isle.id, npc);
    tick(ctx);
    let s = await d.run(`${puzzle.name} start`, (x) => past(x.quests[quest]), 150_000);
    if (!past(s.quests[quest]))
      s = await d.run(`${puzzle.name} start (more)`, (x) => past(x.quests[quest]), 90_000);
    if (!past(s.quests[quest])) {
      g.report.fail(isle.id, `${puzzle.name}: ${quest} never reached ${sail}`);
      return force(ctx);
    }
  }
  const st = await g.puzzle<{ named: boolean; thrown: boolean }>(ctx.runtimeId, 'state');
  if (st && (!st.named || !st.thrown))
    g.report.fail(isle.id, `${puzzle.name}: named ${st.named}, thrown ${st.thrown}`);
  if ((await stepNow(g, quest)) === sail) {
    await board(g, isle.id);
    const s = await d.run(`${puzzle.name} sail`, (x) => x.quests[quest] === 'done', 90_000);
    if (s.quests[quest] !== 'done')
      g.report.fail(isle.id, `${puzzle.name}: ${quest} at ${s.quests[quest]} after boarding`);
  }
  return 'played';
};

/** Faces a point from where the player stands (for solvers that walk up to a thing). */
export const faceTo = async (
  ctx: {
    g: { state: () => Promise<{ x: number; z: number }>; look: (y: number, p?: number) => Promise<void> };
  },
  x: number,
  z: number,
  pitch = 0.25,
) => {
  const at = await ctx.g.state();
  await ctx.g.look(facing(at.x, at.z, x, z), pitch);
};
