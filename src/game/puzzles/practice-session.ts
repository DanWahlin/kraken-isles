import { COURSE_BRANCH, COURSE_ISSUE, COURSE_ISSUE_TITLE } from '../../learn/setup';
import { createRoundsPuzzle, type RoundsCard } from './rounds';

export const PRACTICE_SESSION_ID = 'tb.practice-session';

/**
 * Rook's dispatch board (Chapter 02 · Exercise: Start a Session from a Branch), played from his
 * brief before he sends you to the app: each work order goes to the session set up for it, with the
 * right base branch and the right issue attached. Every value is the course's practice value or a
 * sample: the board never reads the player's own setup. The orders are the course pack's
 * (`puzzles/practice-session.json`, rounds).
 */
export function createPracticeSession(card: RoundsCard & { readonly open: boolean }) {
  return createRoundsPuzzle({
    id: PRACTICE_SESSION_ID,
    name: 'practice-session',
    card,
    values: () => ({ courseBranch: COURSE_BRANCH, issue: COURSE_ISSUE, issueTitle: COURSE_ISSUE_TITLE }),
  });
}
