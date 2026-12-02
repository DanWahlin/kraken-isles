/**
 * The puzzle solvers' shared types (docs/specs/PLAYTESTS.md §6.4). A solver plays one puzzle the way a
 * player does: it stands where the puzzle is played, presses the keys and clicks the UI. It picks its
 * ids from the game's hooks and the course model, never from a course's words.
 */
import type { CourseModel, IslandModel, PuzzleRef } from '../course-model';
import type { Driver } from '../drive';
import type { Game } from '../game';

/** How a persona plays a puzzle: straight, a wrong move first, walking off part-way, or asking for hints. */
export type SolveMode = 'solve' | 'wrongFirst' | 'abandon' | 'hint';

/** Played through real input, finished through the puzzle's `solve()` hook, or not played (disabled). */
export type SolveResult = 'played' | 'forced' | 'skipped';

export interface SolveContext {
  g: Game;
  d: Driver;
  model: CourseModel;
  isle: IslandModel;
  puzzle: PuzzleRef;
  /** The puzzle's id in the running game (`act.puzzleId`). */
  runtimeId: string;
  /** The quest and step the island's loop stood at when it asked for the solver. */
  quest: string;
  step: string;
  mode: SolveMode;
  /** True once an abandoning player should walk off (the solver throws `Abandoned` at its next tick). */
  stop?: () => boolean;
}

export type Solver = (ctx: SolveContext) => Promise<SolveResult>;
