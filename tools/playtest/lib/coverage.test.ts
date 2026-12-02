import { describe, expect, test } from 'vitest';
import type { CourseModel, PuzzleRef } from './course-model';
import { coverage, coverageGaps } from './coverage';

const puzzle = (name: string, mechanic: string, quest: string | null): PuzzleRef =>
  ({ name, id: name, mechanic, island: 'isle', quest, disabled: false }) as PuzzleRef;

const step = (quest: string, step: string, optional = false) => ({
  island: 'isle',
  quest,
  step,
  optional,
  target: null,
});

const model = {
  allSteps: () => [
    step('Q1', 'talk'),
    step('Q1', 'solve'),
    step('Q2', 'go', true),
    { ...step('X', 'a'), island: 'far' },
  ],
  island: () => ({ optional: [{ id: 'Q2' }] }),
  puzzlesOn: () => [
    puzzle('gate', 'route', 'Q1'),
    puzzle('side', 'match', null),
    puzzle('extra', 'route', 'Q2'),
  ],
} as unknown as CourseModel;

describe('coverage', () => {
  test('counts only the run’s islands, and the optional quests only when a persona plays them', () => {
    const c = coverage(model, ['isle'], [{ steps: ['Q1:talk', 'Q1:solve'], puzzles: ['gate', 'side'] }], {
      optional: false,
      gated: true,
    });
    expect(coverageGaps(c)).toEqual([]);
    expect([c.steps.total, c.puzzles.total, c.mechanics.total]).toEqual([2, 2, 2]);
  });

  test('a step or puzzle no case reached is a gap, joined across cases', () => {
    const c = coverage(
      model,
      ['isle'],
      [
        { steps: ['Q1:talk'], puzzles: ['gate'] },
        { steps: ['Q2:go'], puzzles: [] },
      ],
      { optional: true, gated: true },
    );
    expect(c.steps.missing).toEqual(['Q1:solve']);
    expect(c.puzzles.missing).toEqual(['side', 'extra']);
    expect(c.mechanics.missing).toEqual(['match']);
  });

  test('a quest puzzle of a mechanic no solver plays is a gap; a side activity’s isn’t', () => {
    const odd = {
      ...model,
      puzzlesOn: () => [puzzle('loom', 'weave', 'Q1'), puzzle('side', 'weave', null)],
    } as unknown as CourseModel;
    const c = coverage(odd, ['isle'], [{ steps: [], puzzles: ['loom', 'side'] }], {
      optional: false,
      gated: false,
    });
    expect(c.unsolved).toEqual(['loom: weave']);
    expect(coverageGaps(c)[0]).toBe('no solver for mechanic weave (loom)');
  });
});
