import type { Tier } from '../contracts';
import { BRIGANTINE_MASTS } from './brigantine-rig';
import { deckHeightAt, halfBeamAt } from './lines';
import { lerp, smoothstep } from '../../util/math';

/**
 * What stands on the brigantine's deck, in her own coordinates (+x port, +z the bow): the hull builder
 * draws it from here (brigantine-hull.ts) and the captain walks round it (`deckPlan`).
 */

/** The middle of the quarterdeck's platform. */
export const QUARTERDECK_Z = -8.0;
/** The ship's wheel stands athwartships on the quarterdeck, its hub this high above the deck line. */
export const WHEEL = { z: -8.95, hub: 0.78 } as const;
export const CAPSTAN = { z: -0.15, bars: 0.82 } as const;
export const BINNACLE = { z: -8.15, sx: 0.46, sz: 0.38 } as const;
export const BELL_Z = 7.85;

/** A flat top you walk on: its middle, its size, and how thick it's drawn (its top's `top`). */
export interface DeckBlock {
  x: number;
  z: number;
  sx: number;
  sz: number;
  top: number;
  thick: number;
}

const platform = (z: number, sx: number, sz: number, base: number, thick: number): DeckBlock => ({
  x: 0,
  z,
  sx,
  sz,
  top: deckHeightAt(z) + base + thick / 2,
  thick,
});
const QUARTERDECK = platform(QUARTERDECK_Z, 4.3, 5.8, 0.09, 0.18);
const FORECASTLE = platform(8.7, 3.5, 3.7, 0.08, 0.16);
/** The raised platforms and the hatches. */
export const DECK_PLATFORMS: readonly DeckBlock[] = [
  QUARTERDECK,
  FORECASTLE,
  platform(-2.45, 1.45, 2.05, 0.16, 0.22),
  platform(3.15, 1.25, 1.65, 0.16, 0.22),
  platform(-7.25, 1.55, 1.12, 0.18, 0.24),
];

/** A straight stair of solid steps on the centre line up to `to`'s edge, from the side at `dir` (+1 the bow). */
function stair(to: DeckBlock, dir: 1 | -1, steps: number, tread: number, width: number): DeckBlock[] {
  const edge = to.z + (dir * to.sz) / 2;
  const foot = deckHeightAt(edge + dir * steps * tread);
  return Array.from({ length: steps }, (_, i) => {
    const top = foot + ((to.top - foot) * (i + 1)) / (steps + 1);
    const z = edge + dir * (steps - i - 0.5) * tread;
    return { x: 0, z, sx: width, sz: tread, top, thick: top - deckHeightAt(z) + 0.04 };
  });
}
/** The steps up to the quarterdeck and the forecastle. */
export const DECK_STEPS: readonly DeckBlock[] = [
  ...stair(QUARTERDECK, 1, 4, 0.27, 0.92),
  ...stair(FORECASTLE, -1, 1, 0.3, 0.92),
];

/** Crates lashed on the main deck (their middle, and size). */
export const DECK_CRATES: readonly { x: number; z: number; sx: number; sy: number; sz: number }[] = [
  -4.9, -2.65, 1.65, 4.15,
].flatMap((z) => [
  { x: -1.0, z, sx: 0.48, sy: 0.26, sz: 0.56 },
  { x: 1.0, z: z + 0.18, sx: 0.6, sy: 0.32, sz: 0.46 },
]);
export const DECK_BARRELS: readonly (readonly [x: number, z: number])[] = [
  [-1.32, -5.9],
  [1.42, -6.15],
  [-1.1, 2.05],
  [1.08, 3.85],
];

/** Deck guns a side, stern to bow (the battle's batteries use the same stations; see battle/gunnery.ts). */
export function deckGunStations(tier: Tier): readonly number[] {
  if (tier === 'lite') return [];
  return tier === 'low' ? [-5.8, -1.3, 3.25] : [-5.8, -3.55, -1.3, 1.0, 3.25, 5.55];
}
/** A deck gun's middle, out from the centre line. */
export const gunX = (z: number) => halfBeamAt(z, deckHeightAt(z)) * 0.56;

/** The planking's half width. */
export const plankHalfWidth = (z: number) => halfBeamAt(z, deckHeightAt(z)) * 0.76;

export interface DeckPlan {
  /** How far aft and forward you can walk. */
  minZ: number;
  maxZ: number;
  /** How far from the centre line you can walk at `z`. */
  halfWidthAt(z: number): number;
  /** The walkable top at (x, z). */
  heightAt(x: number, z: number): number;
  /** The deck's level at `z` eased over its breaks, clear of the steps and hatches (the camera's floor). */
  levelAt(z: number): number;
  circles: readonly { x: number; z: number; r: number }[];
  /** Half sizes. */
  boxes: readonly { x: number; z: number; hx: number; hz: number }[];
}

const under = (b: DeckBlock, x: number, z: number) =>
  Math.abs(x - b.x) <= b.sx / 2 && Math.abs(z - b.z) <= b.sz / 2;

/** Where the captain can walk on deck, and what's in the way. */
export function deckPlan(tier: Tier): DeckPlan {
  const tops = [...DECK_PLATFORMS, ...DECK_STEPS];
  const onQuarterdeck = (z: number) => z < QUARTERDECK.z + QUARTERDECK.sz / 2;
  return {
    minZ: -10.1,
    maxZ: 9.9,
    halfWidthAt: (z) => Math.min(plankHalfWidth(z), onQuarterdeck(z) ? QUARTERDECK.sx / 2 : Infinity),
    heightAt(x, z) {
      let y = deckHeightAt(z);
      for (const b of tops) if (b.top > y && under(b, x, z)) y = b.top;
      return y;
    },
    levelAt(z) {
      const main = deckHeightAt(0) + 0.3;
      const aft = smoothstep(-4.2, -5.6, z);
      return lerp(lerp(main, FORECASTLE.top, smoothstep(6, 7.2, z)), QUARTERDECK.top, aft);
    },
    circles: [
      ...Object.values(BRIGANTINE_MASTS).map((m) => ({ x: 0, z: m.z, r: m.radius })),
      // A little inside the bars' tips, or there's no way between them and the guns.
      { x: 0, z: CAPSTAN.z, r: CAPSTAN.bars - 0.12 },
      { x: 0, z: BELL_Z, r: 0.34 },
      ...DECK_BARRELS.filter(([, z]) => !onQuarterdeck(z)).map(([x, z]) => ({ x, z, r: 0.24 })),
    ],
    boxes: [
      { x: 0, z: WHEEL.z, hx: 0.95, hz: 0.08 },
      { x: 0, z: BINNACLE.z, hx: BINNACLE.sx / 2, hz: BINNACLE.sz / 2 },
      ...DECK_CRATES.map((c) => ({ x: c.x, z: c.z, hx: c.sx / 2, hz: c.sz / 2 })),
      // Each gun from its cascabel out past the planking's edge (the aftmost pair is under the quarterdeck).
      ...deckGunStations(tier)
        .filter((z) => !onQuarterdeck(z))
        .flatMap((z) => [1, -1].map((side) => ({ x: side * (gunX(z) + 0.09), z, hx: 0.91, hz: 0.31 }))),
    ],
  };
}
