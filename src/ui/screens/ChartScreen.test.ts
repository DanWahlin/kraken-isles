import { describe, expect, it } from 'vitest';
import { ARCHIPELAGO } from '../chart/archipelago';
import { opensDetail } from './ChartScreen';

const island = (id: string, status: 'current' | 'visited') => ({
  ...ARCHIPELAGO.find((i) => i.id === id)!,
  status,
});

describe("choosing an island on the Captain's Chart", () => {
  it('keeps the card, with its Travel button, for an island you have left', () => {
    expect(opensDetail(island('anchorage', 'visited'), 'anchorage', false)).toBe(false);
  });

  it('opens the detail chart where you are, and from the title', () => {
    expect(opensDetail(island('anchorage', 'current'), 'anchorage', false)).toBe(true);
    expect(opensDetail(island('anchorage', 'visited'), 'anchorage', true)).toBe(true);
    expect(opensDetail(island('meridian', 'current'), 'anchorage', false)).toBe(false);
  });
});
