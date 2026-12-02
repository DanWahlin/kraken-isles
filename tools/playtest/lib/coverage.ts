/**
 * The coverage oracle (docs/specs/PLAYTESTS.md §9): every quest step and puzzle of the islands a run
 * played was reached or played by at least one of its cases, and every mechanic they use was played.
 * A course whose playtest config sets `gateCoverage` fails on a gap; any other course only reports it
 * (§13: a course still in the making has parts no player can reach yet).
 */
import type { CourseModel } from './course-model';
import type { CaseResult } from './report';
import { MECHANICS_WITH_SOLVERS } from './solvers/index';

export interface Tally {
  total: number;
  done: number;
  missing: string[];
}

export interface Coverage {
  gated: boolean;
  islands: string[];
  /** Whether the optional quests' steps and puzzles were counted (a persona in the run plays them). */
  optional: boolean;
  steps: Tally;
  puzzles: Tally;
  mechanics: Tally;
  /** Quest puzzles of a mechanic no solver plays: `<puzzle>: <mechanic>`. */
  unsolved: string[];
}

function tally(expected: readonly string[], seen: ReadonlySet<string>): Tally {
  const missing = expected.filter((k) => !seen.has(k));
  return { total: expected.length, done: expected.length - missing.length, missing };
}

export function coverage(
  model: CourseModel,
  islands: readonly string[],
  cases: readonly Pick<CaseResult, 'steps' | 'puzzles'>[],
  o: { optional: boolean; gated: boolean },
): Coverage {
  const here = new Set(islands);
  const optionalQuests = new Set(islands.flatMap((id) => model.island(id).optional.map((q) => q.id)));
  const counted = (quest: string | null) => o.optional || !quest || !optionalQuests.has(quest);

  const steps = model
    .allSteps()
    .filter((s) => here.has(s.island) && (o.optional || !s.optional))
    .map((s) => `${s.quest}:${s.step}`);
  const puzzles = islands.flatMap((id) => model.puzzlesOn(id)).filter((p) => counted(p.quest));
  const reached = new Set(cases.flatMap((c) => c.steps));
  const played = new Set(cases.flatMap((c) => c.puzzles));
  const mechanics = [...new Set(puzzles.map((p) => p.mechanic))].sort();
  const playedMechanics = new Set(puzzles.filter((p) => played.has(p.name)).map((p) => p.mechanic));
  const solvable = new Set<string>(MECHANICS_WITH_SOLVERS);

  return {
    gated: o.gated,
    islands: [...islands],
    optional: o.optional,
    steps: tally(steps, reached),
    puzzles: tally(
      puzzles.map((p) => p.name),
      played,
    ),
    mechanics: tally(mechanics, playedMechanics),
    unsolved: puzzles
      .filter((p) => p.quest && !solvable.has(p.mechanic))
      .map((p) => `${p.name}: ${p.mechanic}`),
  };
}

/** One line for each gap, as the report's failures (or notes, for a course that isn't gated) read. */
export function coverageGaps(c: Coverage): string[] {
  return [
    ...c.unsolved.map((u) => `no solver for mechanic ${u.split(': ')[1]} (${u.split(': ')[0]})`),
    ...(c.steps.missing.length ? [`quest steps not reached: ${c.steps.missing.join(', ')}`] : []),
    ...(c.puzzles.missing.length ? [`puzzles not played: ${c.puzzles.missing.join(', ')}`] : []),
    ...(c.mechanics.missing.length ? [`mechanics not played: ${c.mechanics.missing.join(', ')}`] : []),
  ];
}

/** `steps 137/137 · puzzles 31/31 · mechanics 9/9`. */
export function coverageLine(c: Coverage): string {
  const t = (name: string, x: Tally) => `${name} ${x.done}/${x.total}`;
  return [t('steps', c.steps), t('puzzles', c.puzzles), t('mechanics', c.mechanics)].join(' · ');
}
