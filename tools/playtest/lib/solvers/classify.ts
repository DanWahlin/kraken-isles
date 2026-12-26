/**
 * Classification puzzles (docs/specs/PLAYTESTS.md §6.4): the crate yard (push each crate to its
 * place), the lost letters (file each letter in its hole) and the flag hoist (answer each order).
 */
import type { Game } from '../game';
import { followThrough, force, standBy, tick } from './common';
import type { SolveMode, Solver } from './types';
import { goTo } from '../walker';

type Pose = { x: number; z: number; heading: number; y?: number; via?: { x: number; z: number }[] };
type Crates = { solved: boolean; moves: number };
type Letters = { index: number; misses: number; solved: boolean; open: boolean };

/** The crate yard: from each push's stand pose, press E, until every crate is home. */
export const crates: Solver = async (ctx) => {
  const { g, isle, puzzle, runtimeId: id, mode } = ctx;
  const state = () => g.puzzle<Crates>(id, 'state');
  const push = async (p: Pose) => {
    // Round the crates cell by cell, as a player threads the yard (a teleport needs none of it).
    if (g.real)
      for (const c of p.via ?? []) await goTo(g, isle.id, c.x, c.z, undefined, p.y, 'a crate (round)');
    await goTo(g, isle.id, p.x, p.z, p.heading, p.y, 'a crate');
    await g.look(p.heading, 0.2);
    await g.wait(250);
    g.act('push', { x: Math.round(p.x * 10) / 10, z: Math.round(p.z * 10) / 10 });
    await g.tap('KeyE');
    await g.wait(650);
  };
  if (mode === 'wrongFirst') {
    const r = await g.puzzle<Pose>(id, 'refused');
    if (r) {
      const before = (await state())?.moves;
      await push(r);
      if ((await state())?.moves !== before)
        g.report.fail(isle.id, `${puzzle.name}: a push into a wall moved a crate`);
    }
  }
  if (mode === 'hint') {
    await g.tap('KeyQ');
    await g.wait(800);
  }
  let stuck = 0;
  for (let guard = 0; guard < 160; guard++) {
    tick(ctx);
    const st = await state();
    if (!st || st.solved) break;
    const pose = await g.puzzle<Pose>(id, 'next');
    if (!pose) {
      if (++stuck > 6) break;
      await ctx.d.run(`${puzzle.name} wait`, () => true, 1000);
      continue;
    }
    await push(pose);
    if ((await state())?.moves === st.moves) {
      if (++stuck > 5) break;
    } else stuck = 0;
  }
  if (!(await state())?.solved) {
    g.report.fail(isle.id, `${puzzle.name}: the yard isn't solved (pushes stopped moving crates)`);
    return force(ctx);
  }
  await followThrough(ctx);
  return 'played';
};

/** A hole's key: 1-9, then 0, then the tray (N). */
const holeKey = (i: number) => (i < 9 ? `Digit${i + 1}` : i === 9 ? 'Digit0' : 'KeyN');

/** The lost letters: open the desk, then press each letter's hole and E, until every letter is filed. */
export const letters: Solver = async (ctx) => {
  const { g, d, isle, puzzle, runtimeId: id, mode } = ctx;
  const state = () => g.puzzle<Letters>(id, 'state');
  const openDesk = async () => {
    const desk = await g.puzzle<{ x: number; z: number }>(id, 'desk');
    if (!desk) return false;
    // Pell stands beside it: only the desk's own focus will do.
    if (!(await standBy(g, desk.x, desk.z, (f) => f === 'letters:desk'))) return false;
    await g.tap('KeyE');
    return g.waitFor(`!!window.__dev.session().debug.puzzle(${JSON.stringify(id)})?.state()?.open`, 4000);
  };
  let wrong = mode === 'wrongFirst';
  let opens = 0;
  for (let guard = 0; guard < 80; guard++) {
    tick(ctx);
    const st = await state();
    if (!st || st.solved) break;
    if (!st.open) {
      if (++opens > 4) break;
      // Right after Pell's talk the desk can't take E yet: clear what's showing and try again.
      if (!(await openDesk())) {
        await d.settle(`${puzzle.name} desk`, 20_000);
        await g.wait(1000);
      } else if (mode === 'hint' && opens === 1) {
        await g.tap('KeyQ');
        await g.wait(600);
      }
      continue;
    }
    const ans = await g.puzzle<number>(id, 'answer');
    if (ans === null || ans < 0) {
      await d.run(`${puzzle.name} wait`, () => true, 1200);
      continue;
    }
    const key = wrong ? holeKey((ans + 1) % 9) : holeKey(ans);
    wrong = false;
    g.act('file', { key });
    await g.tap(key);
    await g.wait(200);
    await g.tap('KeyE');
    await g.wait(700);
  }
  if (!(await state())?.solved) {
    g.report.fail(isle.id, `${puzzle.name}: the letters aren't all filed`);
    return force(ctx);
  }
  // The desk closes itself after the last letter: an Escape then would open the pause menu.
  const shut = `!window.__dev.session().debug.puzzle(${JSON.stringify(id)})?.state()?.open`;
  if (!(await g.waitFor(shut, 5000))) await g.tap('Escape');
  await followThrough(ctx);
  return 'played';
};

/**
 * The flag hoist plays inside a talk (it has no quest of its own): the driver's `every` answers each
 * order it shows, a wrong flag first for a player who makes mistakes.
 */
export function hoistEvery(g: Game, island: string, mode: SolveMode): () => Promise<'handled' | void> {
  let wrong = mode === 'wrongFirst';
  return async () => {
    const h = await g.isle<{ busy: boolean; open: boolean; right: number } | null>(island, 'hoist');
    if (!h?.open) return;
    if (h.busy) return 'handled';
    const n = wrong ? (h.right === 1 ? 2 : 1) : h.right;
    wrong = false;
    g.act('hoist', { n });
    await g.tap(`Digit${n}`);
    await g.wait(400);
    return 'handled';
  };
}
