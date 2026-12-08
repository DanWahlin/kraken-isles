/**
 * Routes (docs/specs/PLAYTESTS.md §6.4): the sluice (turn the mill race's channels with E, then the
 * water runs) and the routing board (rotate the gates' tiles, run the water, place each crew, and
 * answer the twist). Every move is a key or a click on the puzzle's own UI.
 */
import { quiet, targetsFor, use } from '../act';
import type { Game } from '../game';
import {
  askHints,
  courseStep,
  followThrough,
  force,
  hooksOf,
  npcFor,
  playStepTarget,
  stepNow,
  stillOwned,
  tick,
} from './common';
import type { SolveContext, Solver } from './types';
import { approach, goTo } from '../walker';

type P = { x: number; z: number };
type SluiceSpots = { top: number; lever: P; cells: (P & { turns: boolean })[] };
type SluiceState = { gate: boolean; solved: boolean; focus: number; turning: boolean };

const SIDES = [0, 1, -1, 2, -2, 3, -3, 4];

/** Stands at a channel cell, facing it, until the sluice focuses that cell. */
async function atCell(g: Game, id: string, i: number, c: P, top: number): Promise<boolean> {
  if (g.real)
    return approach(g, g.report.at, `channel ${i}`, { x: c.x, y: top, z: c.z }, async (p) => {
      if (p.focus !== 'mill:tile') return false;
      return (await g.puzzle<SluiceState>(id, 'state'))?.focus === i;
    });
  for (const r of [1.4, 1.0, 2.0]) {
    for (const k of SIDES) {
      const a = (k * Math.PI) / 4;
      const h = a + Math.PI;
      await g.teleport(c.x + Math.sin(a) * r, c.z + Math.cos(a) * r, h, top + 0.2);
      await g.look(h, 0.35);
      await g.wait(250);
      const s = await g.puzzle<SluiceState>(id, 'state');
      if (s?.focus === i && (await g.state()).focus === 'mill:tile') return true;
    }
  }
  return false;
}

/** Walks to the mill's lever and pulls it (the hook pulls it, with a fail, when it never takes focus). */
async function pullLever(ctx: SolveContext, lever: P): Promise<void> {
  const { g, isle, puzzle, runtimeId: id } = ctx;
  await goTo(
    g,
    isle.id,
    lever.x + 1.1,
    lever.z,
    -Math.PI / 2,
    undefined,
    'the lever',
    (f) => !!f?.endsWith(':lever'),
  );
  await g.look(-Math.PI / 2 + 0.5, 0.3);
  await g.wait(700);
  const focus = (await g.state()).focus;
  if (focus?.endsWith(':lever')) {
    g.act('use', { id: focus });
    await g.tap('KeyE');
  } else {
    g.report.fail(isle.id, `${puzzle.name}: the lever has no focus (${focus})`);
    await g.puzzle(id, 'lever');
  }
  await g.wait(900);
}

async function turnCell(ctx: SolveContext, spots: SluiceSpots, i: number, times: number): Promise<boolean> {
  const { g, runtimeId: id } = ctx;
  if (!(await atCell(g, id, i, spots.cells[i]!, spots.top))) return false;
  for (let n = 0; n < times; n++) {
    tick(ctx);
    g.act('use', { id: 'mill:tile', cell: i });
    await g.tap('KeyE');
    await g.wait(200);
    await g.waitFor(`!${hooksOf(id)}?.state().turning`, 4000);
  }
  return true;
}

export const sluice: Solver = async (ctx) => {
  const { g, d, isle, puzzle, quest, mode, runtimeId: id } = ctx;
  const spots = await g.puzzle<SluiceSpots>(id, 'spots');
  if (!spots) {
    g.report.fail(isle.id, `${puzzle.name}: no spots()`);
    return force(ctx);
  }
  const state = () => g.puzzle<SluiceState>(id, 'state');
  const left = async () => (await g.puzzle<number[]>(id, 'turnsLeft')) ?? [];
  let forced = false;

  if ((await stepNow(g, quest)) === courseStep(puzzle, 'sluice') && !(await state())?.solved) {
    if (!(await state())?.gate) await pullLever(ctx, spots.lever);
    if (mode === 'hint') await askHints(g, 3);
    if (mode === 'wrongFirst') {
      // A right channel turned out of line: the water stops there, and the player turns it back.
      const now = await left();
      const i = spots.cells.findIndex((c, k) => c.turns && now[k] === 0);
      if (i >= 0) await turnCell(ctx, spots, i, 1);
    }
    for (let pass = 0; pass < 3 && !(await state())?.solved; pass++) {
      const now = await left();
      for (let i = 0; i < now.length; i++) {
        tick(ctx);
        const need = now[i]!;
        if (!need) continue;
        if (!(await turnCell(ctx, spots, i, need))) {
          g.report.fail(isle.id, `${puzzle.name}: channel ${i} never takes focus`);
          for (let n = 0; n < need; n++) await g.puzzle(id, 'turn', i);
          forced = true;
        } else if (((await left())[i] ?? 0) >= need) {
          g.report.fail(isle.id, `${puzzle.name}: E at channel ${i} didn't turn it`);
          for (let n = 0; n < need; n++) await g.puzzle(id, 'turn', i);
          forced = true;
        }
      }
    }
    if (!(await g.waitFor(`!!${hooksOf(id)}?.state().solved`, 15_000))) {
      g.report.fail(isle.id, `${puzzle.name}: every channel turned, but the race isn't solved`);
      return force(ctx);
    }
    await d.run(`${puzzle.name} solved`, quiet, 30_000);
  }
  await followThrough(ctx);
  return forced ? 'forced' : 'played';
};

// The routing board.

type RouteState = { open: boolean; busy: boolean; twist: boolean; round?: number; cursor?: [number, number] };
type Choice = { id: string; right?: boolean };

const ARROWS = { r: ['ArrowUp', 'ArrowDown'], c: ['ArrowLeft', 'ArrowRight'] } as const;
const GO = `(() => { const b = document.querySelector('.ci-cr-go'); return !!b && !b.disabled; })()`;
const TWIST = `!!document.querySelector('.ci-cr-twist')`;
const CHOICES = `(() => { const b = document.querySelector('.ci-cr-choices button'); return !!b && !b.disabled; })()`;
const CREWS = `!!document.querySelector('.ci-cr-crews')`;
const MESSAGE = `(document.querySelector('.ci-cr-message')?.textContent ?? '')`;

/** Runs the water (F) and waits for the run to end (the message leaves "gates are open"). */
async function runWater(g: Game): Promise<string> {
  g.act('key', { code: 'KeyF' });
  await g.tap('KeyF');
  await g.wait(600);
  await g.waitFor(`!/gates are open/i.test(${MESSAGE})`, 25_000);
  return g.js<string>(MESSAGE);
}

/** Round 1 or 2: rotates each wrong tile with the arrows and E (a click if the cursor won't go). */
async function tiles(ctx: SolveContext, wrongFirst: boolean): Promise<void> {
  const { g, isle, puzzle, runtimeId: id } = ctx;
  if (wrongFirst) {
    await runWater(g);
    await g.waitFor(GO, 15_000);
  }
  for (let guard = 0; guard < 60; guard++) {
    tick(ctx);
    const w = await g.puzzle<[number, number] | null>(id, 'wrong');
    if (!w) break;
    const at = (await g.puzzle<RouteState>(id, 'state'))?.cursor ?? [0, 1];
    const keys: string[] = [];
    for (let k = at[0]; k !== w[0]; k += Math.sign(w[0] - k)) keys.push(ARROWS.r[w[0] > k ? 1 : 0]);
    for (let k = at[1]; k !== w[1]; k += Math.sign(w[1] - k)) keys.push(ARROWS.c[w[1] > k ? 1 : 0]);
    for (const k of keys) {
      await g.tap(k);
      await g.wait(60);
    }
    const now = (await g.puzzle<RouteState>(id, 'state'))?.cursor;
    if (now && (now[0] !== w[0] || now[1] !== w[1])) {
      g.report.fail(isle.id, `${puzzle.name}: the arrows left the cursor at ${now} for ${w}`);
      g.act('click', { tile: w });
      await g.page.click(`.ci-cr-tile[data-cell="${w[0]},${w[1]}"]`);
    } else {
      g.act('key', { code: 'KeyE', tile: w });
      await g.tap('KeyE');
    }
    await g.wait(120);
  }
  const said = await runWater(g);
  g.act('ran', { said: said.slice(0, 40) });
}

/** Round 3: puts each crew in the place its order fits (Digit keys on each row, down the rows). */
async function places(ctx: SolveContext, wrongFirst: boolean): Promise<void> {
  const { g, isle, puzzle, runtimeId: id } = ctx;
  const rows = await g.js<{ crew: string; ws: string[] }[]>(
    `[...document.querySelectorAll('.ci-cr-crews [data-crew]')].map((r) => ({ crew: r.dataset.crew, ws: [...r.querySelectorAll('[data-ws]')].map((b) => b.dataset.ws) }))`,
  );
  const best = (await g.puzzle<string[]>(id, 'best')) ?? [];
  const picked = (crew: string) =>
    g.js<string | null>(
      `document.querySelector('[data-crew="${crew}"] .ci-cr-ws [aria-checked="true"]')?.dataset.ws ?? null`,
    );
  const pick = async (row: number, ws: string) => {
    const r = rows[row]!;
    const k = r.ws.indexOf(ws);
    g.act('key', { code: `Digit${k + 1}`, crew: r.crew, ws });
    await g.tap(`Digit${k + 1}`);
    await g.wait(200);
    if ((await picked(r.crew)) !== ws) {
      g.report.fail(isle.id, `${puzzle.name}: Digit${k + 1} didn't put ${r.crew} in ${ws}`);
      await g.page.click(`[data-crew="${r.crew}"] [data-ws="${ws}"]`);
      await g.wait(200);
    }
  };
  if (wrongFirst && rows[0]) {
    const wrong = rows[0].ws.find((w) => w !== best[0]);
    if (wrong) {
      await pick(0, wrong);
      await runWater(g);
      await g.waitFor(`!!document.querySelector('.ci-cr-verdict')`, 10_000);
      await g.waitFor(GO, 15_000);
      for (let i = 0; i < rows.length; i++) await g.tap('ArrowUp');
    }
  }
  for (let i = 0; i < rows.length; i++) {
    tick(ctx);
    if (i > 0) {
      await g.tap('ArrowDown');
      await g.wait(120);
    }
    if (best[i]) await pick(i, best[i]!);
  }
  g.act('key', { code: 'KeyF' });
  await g.tap('KeyF');
  await g.wait(600);
  await g.waitFor(`/fits/i.test(${MESSAGE}) || ${TWIST}`, 25_000);
  // The round's content is the island's quest-less match puzzle (it has no puzzle of its own to play).
  for (const p of ctx.model.puzzlesOn(isle.id))
    if (!p.quest && p.mechanic === 'match') g.report.played(p.name);
}

/** The twist: a right choice (after a wrong one for a struggling player). */
async function twist(ctx: SolveContext, wrongFirst: boolean): Promise<void> {
  const { g, isle, puzzle } = ctx;
  const choices = ((puzzle.file.twist as { choices?: Choice[] } | undefined)?.choices ?? []).filter(
    (c) => c.id,
  );
  const right = choices.find((c) => c.right);
  if (!right) {
    g.report.fail(isle.id, `${puzzle.name}: the twist has no right choice in its file`);
    return;
  }
  await g.waitFor(CHOICES, 20_000);
  const click = async (c: Choice) => {
    tick(ctx);
    g.act('click', { choice: c.id });
    await g.page.click(`.ci-cr-choices button[data-choice="${c.id}"]`);
    await g.wait(500);
  };
  const wrong = choices.find((c) => !c.right);
  if (wrongFirst && wrong) {
    await click(wrong);
    await g.waitFor(CHOICES, 20_000);
  }
  await click(right);
}

export const routing: Solver = async (ctx) => {
  const { g, d, isle, puzzle, quest, mode, runtimeId: id } = ctx;
  const state = () => g.puzzle<RouteState>(id, 'state');
  const start = courseStep(puzzle, 'start');
  if ((await stepNow(g, quest)) === start) {
    tick(ctx);
    const npc = npcFor(isle, quest, start);
    if (npc) await playStepTarget(ctx, quest, start, 60_000);
  }
  if (!(await state())?.open) {
    // The board is a thing on the quay: walk up and press E.
    const step = (await stepNow(g, quest)) ?? '';
    const ids = isle.targets[`${quest}:${step}`]?.ids ?? [];
    const t = (await targetsFor(g, ids)).find((x) => x.on && !x.id.startsWith('npc:'));
    if (t) await use(g, isle.id, t, { quiet: true });
    if (!(await g.waitFor(`!!${hooksOf(id)}?.state().open`, 8000))) {
      await d.run(`${puzzle.name} opening`, (s) => quiet(s), 30_000);
      if (!(await state())?.open) {
        g.report.fail(isle.id, `${puzzle.name}: the board never opened at ${step}`);
        await g.puzzle(id, 'open');
      }
    }
  }
  const wrongFirst = mode === 'wrongFirst';
  if (mode === 'hint') await askHints(g, 2);
  const played = new Set<string>();
  for (let guard = 0; guard < 12; guard++) {
    tick(ctx);
    if (!(await stillOwned(ctx))) break;
    await g.waitFor(`${GO} || (${TWIST} && ${CHOICES}) || !${hooksOf(id)}?.state().open`, 30_000);
    const s = await state();
    if (!s?.open) {
      await d.run(`${puzzle.name} between`, quiet, 30_000);
      if (!(await stillOwned(ctx)) || !(await state())?.open) break;
      continue;
    }
    const kind = (await g.js<boolean>(TWIST)) ? 'twist' : (await g.js<boolean>(CREWS)) ? 'places' : 'tiles';
    const key = `${kind}:${s.round ?? guard}`;
    const first = !played.has(kind);
    played.add(kind);
    g.act('round', { key });
    if (kind === 'twist') await twist(ctx, wrongFirst && first);
    else if (kind === 'places') await places(ctx, wrongFirst && first);
    else await tiles(ctx, wrongFirst && first);
    await g.wait(800);
  }
  if (await stillOwned(ctx)) {
    const s = await d.run(`${puzzle.name} closing`, (x) => !owns3(x.quests[quest]) && quiet(x), 90_000);
    if (owns3(s.quests[quest])) await followThrough(ctx);
  }
  if (await stillOwned(ctx)) {
    g.report.fail(isle.id, `${puzzle.name}: ${quest} stays at ${await stepNow(g, quest)}`);
    return force(ctx);
  }
  return 'played';

  function owns3(step: string | undefined) {
    return !!step && step !== 'done' && puzzle.steps.some((x) => courseStep(puzzle, x) === step);
  }
};
