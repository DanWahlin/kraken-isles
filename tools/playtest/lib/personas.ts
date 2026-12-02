/**
 * The players the playtests send round the islands (docs/specs/PLAYTESTS.md §9). A persona is only how
 * it plays: how it answers, how it plays a puzzle, what it does off the main route. Nothing here names a
 * course, a quest or a puzzle.
 */
import type { SolveMode } from './solvers/types';

export interface Persona {
  id: string;
  /** What it does, for the report. */
  what: string;
  /** How it plays each puzzle. */
  solve: SolveMode;
  /** The course's "answer wrong once" quizzes (its playtest JSON) are answered wrong first. */
  wrongOnce: boolean;
  /** Every one-answer quiz is answered wrong first. */
  wrongAll: boolean;
  /** At each circuit station, a wrong pick before the right one. */
  wrongFirst: boolean;
  /** The island's first trial is failed once, then passed. */
  failTrialFirst: boolean;
  /** Talks to everyone on the island before following the main route (beats out of order). */
  wander: boolean;
  /** Plays the island's optional quests. */
  optional: boolean;
  /** Opens the chests, reads the bottles and picks up the starfish. */
  collect: boolean;
  /** Skips every setup form. */
  skipSetup: boolean;
}

export const PERSONAS: Readonly<Record<string, Persona>> = {
  'first-timer': {
    id: 'first-timer',
    what: 'follows the tracker and the compass, reads every line, fails the first trial once',
    solve: 'solve',
    wrongOnce: true,
    wrongAll: false,
    wrongFirst: true,
    failTrialFirst: true,
    wander: false,
    optional: true,
    collect: true,
    skipSetup: false,
  },
  struggling: {
    id: 'struggling',
    what: 'answers every quiz and station wrong first, plays each puzzle with a wrong move first',
    solve: 'wrongFirst',
    wrongOnce: true,
    wrongAll: true,
    wrongFirst: true,
    failTrialFirst: true,
    wander: false,
    optional: false,
    collect: false,
    skipSetup: false,
  },
  speedrunner: {
    id: 'speedrunner',
    what: 'answers right first time, skips every setup form, plays only the main route',
    solve: 'solve',
    wrongOnce: false,
    wrongAll: false,
    wrongFirst: false,
    failTrialFirst: false,
    wander: false,
    optional: false,
    collect: false,
    skipSetup: true,
  },
  explorer: {
    id: 'explorer',
    what: 'talks to everyone first, asks the Wingman for hints, plays the optional quests and collects everything',
    solve: 'hint',
    wrongOnce: false,
    wrongAll: false,
    wrongFirst: false,
    failTrialFirst: false,
    wander: true,
    optional: true,
    collect: true,
    skipSetup: false,
  },
};

export function persona(id: string): Persona {
  const p = PERSONAS[id];
  if (!p) throw new Error(`no persona "${id}" (there are ${Object.keys(PERSONAS).join(', ')})`);
  return p;
}
