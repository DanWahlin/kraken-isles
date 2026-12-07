/** What every solver needs: the quest's step, the steps a puzzle owns, standing at a thing, and finishing up. */
import { quiet, talk, targetsFor, use } from '../act';
import type { IslandModel, PuzzleRef } from '../course-model';
import type { Game } from '../game';
import { approach } from '../walker';
import type { SolveContext } from './types';

const SIDES = [0, 1, -1, 2, -2, 3, -3, 4];

/** Thrown at a tick once an abandoning player's time is up. */
export class Abandoned extends Error {
  constructor() {
    super('abandoned');
  }
}

/** Call in every solver loop: an abandoning player walks off here. */
export function tick(ctx: SolveContext): void {
  if (ctx.stop?.()) throw new Abandoned();
}

export async function stepNow(g: Game, quest: string): Promise<string | undefined> {
  return (await g.quests())[quest];
}

/** The course's name for one of the game's puzzle steps. */
export function courseStep(p: PuzzleRef, gameStep: string): string {
  return p.stepNames[gameStep] ?? gameStep;
}

/**
 * True when the puzzle names this quest step: one of its steps (under the course's names), a lap's
 * step or its `solved`, or a lesson's practice step (not the step after it: that's the teacher's).
 */
export function namesStep(p: PuzzleRef, quest: string, step: string): boolean {
  if (p.laps.some((l) => l.quest === quest && (l.step === step || l.solved === step))) return true;
  if (p.practices.some((pr) => pr.quest === quest && pr.step === step)) return true;
  return p.quest === quest && p.steps.some((s) => courseStep(p, s) === step || s === step);
}

/**
 * True when the puzzle plays this quest step: a step it names, or any step but `done` for a puzzle
 * that names none (a ceremony). A circuit that names its steps only through its laps isn't a ceremony:
 * its quest's `start` is the NPC's.
 */
export function owns(p: PuzzleRef, quest: string, step: string | undefined): boolean {
  if (!step || step === 'done') return false;
  if (namesStep(p, quest, step)) return true;
  return p.quest === quest && isCeremony(p);
}

/** A quest's puzzle that names no step, lap or practice: it plays its whole quest (a script's ceremony). */
export function isCeremony(p: PuzzleRef): boolean {
  return !!p.quest && !p.steps.length && !p.laps.length && !p.practices.length;
}

export async function stillOwned(ctx: SolveContext): Promise<boolean> {
  return owns(ctx.puzzle, ctx.quest, await stepNow(ctx.g, ctx.quest));
}

/** The NPC a quest step points at (its target's `npc:<id>`), if any. */
export function npcFor(isle: IslandModel, quest: string, step: string): string | null {
  const id = isle.targets[`${quest}:${step}`]?.ids.find((i) => i.startsWith('npc:'));
  return id ? id.slice(4) : null;
}

/** The heading that faces from one point to another (the game's heading: +z at 0, +x at π/2). */
export const facing = (fromX: number, fromZ: number, toX: number, toZ: number) =>
  Math.atan2(toX - fromX, toZ - fromZ);

/**
 * Stands round a point, facing it, until the game's focus passes `ok`. Tries eight sides at each reach.
 */
export async function standBy(
  g: Game,
  x: number,
  z: number,
  ok: (focus: string | null) => boolean,
  opts: { reach?: number[]; pitch?: number; y?: number } = {},
): Promise<boolean> {
  if (g.real) {
    const y = opts.y ?? (await g.state()).y;
    return approach(g, g.report.at, 'a thing to use', { x, y, z }, (p) => ok(p.focus));
  }
  for (const r of opts.reach ?? [1.3, 1.9]) {
    for (const k of SIDES) {
      const a = (k * Math.PI) / 4;
      const h = a + Math.PI;
      await g.teleport(x + Math.sin(a) * r, z + Math.cos(a) * r, h, opts.y);
      await g.look(h, opts.pitch ?? 0.25);
      await g.wait(300);
      if (ok((await g.state()).focus)) return true;
    }
  }
  return false;
}

export async function press(g: Game, ...codes: string[]): Promise<void> {
  for (const c of codes) {
    await g.tap(c);
    await g.wait(220);
  }
}

/** Asks the game for hints (Q) the way a stuck player does: each press is the next, plainer one. */
export async function askHints(g: Game, n: number): Promise<void> {
  for (let i = 0; i < n; i++) {
    g.act('key', { code: 'KeyQ', hint: i + 1 });
    await g.tap('KeyQ');
    await g.wait(i ? 900 : 400);
  }
}

/** An expression for the puzzle's debug hooks in the page. */
export const hooksOf = (id: string) => `window.__dev.session().debug.puzzle(${JSON.stringify(id)})`;

/** The live puzzle whose hooks include all of these (another puzzle's part, like the mill's lever). */
export async function puzzleWith(g: Game, ...names: string[]): Promise<string | null> {
  for (const p of await g.D<{ id: string }[]>('d.puzzles()')) {
    const hooks = await g.hooks(p.id);
    if (names.every((n) => hooks.includes(n))) return p.id;
  }
  return null;
}

/**
 * Talks to the step's NPC, or uses its target, then drives until the quest leaves the step. `step` is
 * undefined for an optional quest not yet taken (its `start` target offers it). A Trial the persona
 * leaves on purpose ends the drive too, with the step unmoved (returns false).
 */
export async function playStepTarget(
  ctx: Pick<SolveContext, 'g' | 'd' | 'isle'> & { puzzle: { name: string } },
  quest: string,
  step: string | undefined,
  ms: number,
): Promise<boolean> {
  const { g, d, isle } = ctx;
  const at = step ?? 'start';
  const npc = npcFor(isle, quest, at);
  if (npc) await talk(g, isle.id, npc);
  else {
    const ids = isle.targets[`${quest}:${at}`]?.ids ?? [];
    const t = (await targetsFor(g, ids)).find((x) => x.on);
    if (t) await use(g, isle.id, t, { quiet: true });
  }
  const left = d.trialsLeft;
  const after = await d.run(
    `${ctx.puzzle.name} ${at}`,
    (s) => quiet(s) && (s.quests[quest] !== step || d.trialsLeft > left),
    ms,
  );
  return after.quests[quest] !== step;
}

/**
 * Once the puzzle's own play is over, plays the rest of its steps (most end with a talk), until the
 * quest leaves the puzzle's steps. Fails on a step that doesn't move.
 */
export async function followThrough(ctx: SolveContext, ms = 90_000): Promise<void> {
  const { g, d, quest, puzzle, isle } = ctx;
  for (let i = 0; i < 8; i++) {
    // A solve can start its debrief at once (quizzes and pages in a script): play it out before
    // reading the step, or the talk walks up to the NPC mid-script, where no prompt shows.
    await d.run(`${puzzle.name} settle`, quiet, ms);
    const s = await stepNow(g, quest);
    if (!s || !owns(puzzle, quest, s)) return;
    if (!(await playStepTarget(ctx, quest, s, ms))) {
      g.report.fail(isle.id, `${puzzle.name}: ${quest} stays at ${s}`);
      return;
    }
  }
}

/** Finishes the puzzle through its `solve()` hook (a fail is already on the report) and plays on. */
export async function force(ctx: SolveContext): Promise<'forced'> {
  const { g, runtimeId } = ctx;
  if ((await g.hooks(runtimeId)).includes('solve')) {
    g.act('force', { puzzle: runtimeId });
    await g.puzzle(runtimeId, 'solve');
    await ctx.d.run(`${ctx.puzzle.name} forced`, quiet, 20_000);
  }
  await followThrough(ctx);
  return 'forced';
}
