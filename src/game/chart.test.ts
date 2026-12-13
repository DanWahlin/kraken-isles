import { describe, expect, it } from 'vitest';
import { buildChart, coveTravelPoints } from './chart';

describe('the saved voyage on the title chart', () => {
  it('keeps the earned landmark when the captain is back at an earlier port', () => {
    const chart = buildChart({}, null, 'meridian', [
      'Seal of Anchorage',
      'Seal of Meridian',
      'Seal of Thousand-Bough',
    ]);
    expect(chart.islands.filter((i) => i.status === 'current').map((i) => i.id)).toEqual(['meridian']);
    expect(chart.islands.find((i) => i.id === 'thousand-bough')).toMatchObject({
      seal: 'Seal of Thousand-Bough',
      status: 'visited',
    });
  });
});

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
