import { describe, expect, it } from 'vitest';
import { nearTarget } from './Hotspot';

describe('a fingertip on a picture quiz', () => {
  const targets = [
    { id: 'a', rect: [0.1, 0.5, 0.2, 0.1] as const },
    { id: 'b', rect: [0.4, 0.5, 0.2, 0.1] as const },
  ].map((t) => ({ ...t, rect: [...t.rect] as [number, number, number, number] }));

  it('counts for the nearest choice close by, and only there', () => {
    // A 300 × 150 px picture: choices 60 × 15 px, 30 px apart.
    expect(nearTarget(targets, 0.2, 0.66, 300, 150)).toBe('a');
    expect(nearTarget(targets, 0.36, 0.55, 300, 150)).toBe('b');
    expect(nearTarget(targets, 0.2, 0.9, 300, 150)).toBeNull();
    // On one: the grader reads the spot itself.
    expect(nearTarget(targets, 0.2, 0.55, 300, 150)).toBeNull();
  });
});
