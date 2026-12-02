import { describe, expect, it } from 'vitest';
import { coveTravelPoints } from './chart';

describe('Anchorage chart travel points', () => {
  it('uses the landmark and quest giver names for Nell’s marker', () => {
    const points = coveTravelPoints({
      harbourmasterDoor: { x: 10, z: 20, heading: 0 },
    });

    expect(points.find((point) => point.id === 'nell')?.label).toBe("Harbormaster's house · Nell Tidewell");
  });

  it('does not add Nell’s marker when her door is not available', () => {
    const points = coveTravelPoints({});

    expect(points.some((point) => point.id === 'nell')).toBe(false);
  });
});
