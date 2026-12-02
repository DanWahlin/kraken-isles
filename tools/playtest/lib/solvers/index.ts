/**
 * Picks the solver for a puzzle (docs/specs/PLAYTESTS.md §6.4) by the hooks the running puzzle has,
 * never by its name: the same island plays the same way whichever course binds its puzzle. A puzzle a
 * course turns off is skipped; one with no solver is finished through its `solve()` hook, with a fail.
 */
import type { PuzzleMechanic } from '../../../../src/course/pack';
import { puzzleId } from '../act';
import { market } from './budget';
import { ceremony, christening, palette } from './ceremony';
import { gear } from './checklist';
import { firstWords, helms } from './choose-tool';
import { circuit } from './circuit';
import { crates, letters } from './classify';
import { Abandoned, force, stillOwned } from './common';
import { crane } from './procedure';
import { routing, sluice } from './route';
import type { SolveContext, SolveResult, Solver } from './types';

type Variant = { name: string; has: (h: ReadonlySet<string>) => boolean; solve: Solver };

/** First match wins: a hook set that two variants share goes to the more specific one first. */
const VARIANTS: readonly Variant[] = [
  { name: 'sluice', has: (h) => h.has('turnsLeft'), solve: sluice },
  { name: 'crane', has: (h) => h.has('dry') && h.has('yes'), solve: crane },
  { name: 'crates', has: (h) => h.has('push') && h.has('refused'), solve: crates },
  { name: 'letters', has: (h) => h.has('file') && h.has('desk'), solve: letters },
  { name: 'helms', has: (h) => h.has('hear') && h.has('choose'), solve: helms },
  { name: 'routing', has: (h) => h.has('best') && h.has('wrong'), solve: routing },
  { name: 'market', has: (h) => h.has('fits') || h.has('pickJob'), solve: market },
  { name: 'first-words', has: (h) => h.has('speak'), solve: firstWords },
  { name: 'circuit', has: (h) => h.has('station') && h.has('lap'), solve: circuit },
  { name: 'christening', has: (h) => h.has('cue') && h.has('frame'), solve: christening },
  { name: 'bard', has: (h) => h.has('seat'), solve: ceremony },
  { name: 'palette', has: (h) => h.has('spot') && h.has('open'), solve: palette },
  { name: 'gear', has: (h) => h.has('run') && h.has('spots'), solve: gear },
];

/** The mechanics a quest's puzzle may use (the L0 check fails on a course puzzle of any other kind). */
export const MECHANICS_WITH_SOLVERS: readonly PuzzleMechanic[] = [
  'classify',
  'choose-tool',
  'route',
  'procedure',
  'checklist',
  'budget',
  'ceremony',
  'circuit',
  'rounds',
];

/** How long an abandoning player plays before walking off. */
const ABANDON_AFTER_MS = 8000;

export type PuzzleCall = Omit<SolveContext, 'runtimeId' | 'stop'>;

/** Plays one puzzle as the persona's mode says, and records it in the report. */
export async function solvePuzzle(call: PuzzleCall): Promise<SolveResult> {
  const { g, isle, puzzle } = call;
  if (puzzle.disabled || !puzzle.quest) return 'skipped';
  const live = await puzzleId(g, puzzle);
  const hooks = new Set(live ? await g.hooks(live) : []);
  const variant = VARIANTS.find((v) => v.has(hooks));
  // A ceremony, or rounds played in a talk: the driver answers its cards as it plays the quest.
  const solve: Solver | null =
    variant?.solve ?? (puzzle.mechanic === 'ceremony' || puzzle.mechanic === 'rounds' ? ceremony : null);
  const ctx: SolveContext = { ...call, runtimeId: live ?? puzzle.id };
  g.act('puzzle', { puzzle: puzzle.name, variant: variant?.name ?? puzzle.mechanic, mode: call.mode });
  let result: SolveResult;
  if (!solve) {
    g.report.fail(isle.id, `${puzzle.name}: no solver for its hooks (${[...hooks].join(', ') || 'none'})`);
    result = await force(ctx);
  } else {
    result = await play(ctx, solve);
  }
  g.report.played(puzzle.name);
  g.report.trace('puzzle-result', { puzzle: puzzle.name, result, mode: call.mode });
  if (result === 'forced') g.report.note(`${puzzle.name}: finished through its solve() hook`);
  return result;
}

async function play(ctx: SolveContext, solve: Solver): Promise<SolveResult> {
  const { g, isle, puzzle } = ctx;
  try {
    if (ctx.mode !== 'abandon') return await solve(ctx);
    const until = Date.now() + ABANDON_AFTER_MS;
    try {
      return await solve({ ...ctx, stop: () => Date.now() > until });
    } catch (e) {
      if (!(e instanceof Abandoned)) throw e;
    }
    // Walk off: close what's open and step away, then come back and finish it.
    g.act('abandon', { puzzle: puzzle.name });
    await g.tap('Escape');
    await g.tap('Escape');
    await g.hold(['KeyS'], 2500);
    if (!(await stillOwned(ctx))) return 'played';
    return await solve({ ...ctx, mode: 'solve' });
  } catch (e) {
    g.report.fail(isle.id, `${puzzle.name}: ${e instanceof Error ? e.message : String(e)}`);
    return force(ctx);
  }
}
