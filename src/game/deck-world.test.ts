import { describe, expect, it } from 'vitest';
import { createDeckGeometry, createDeckGunGeometry } from '../world/ship/brigantine-hull';
import { deckPlan, plankHalfWidth, WHEEL } from '../world/ship/deck-plan';
import { DECK_RADIUS as RADIUS, DeckWorld } from './deck-world';
import { PlayerController } from './player-controller';

const TIERS = ['lite', 'low', 'high'] as const;
const CELL = 0.1;

/** Every spot a captain can walk to from the wheel, by the walker's own step rules. */
function reach(world: DeckWorld): (x: number, z: number) => boolean {
  const seen = new Set<string>();
  const key = (i: number, j: number) => `${i},${j}`;
  const free = (x: number, z: number) => {
    const p = { x, z };
    world.pushOut(p, RADIUS, world.groundAt(x, z));
    return Math.hypot(p.x - x, p.z - z) < 0.02;
  };
  const start = [0, Math.round((WHEEL.z - 0.6) / CELL)] as const;
  const todo: (readonly [number, number])[] = [start];
  seen.add(key(...start));
  for (let c = todo.pop(); c; c = todo.pop()) {
    const y = world.groundAt(c[0] * CELL, c[1] * CELL);
    for (const [di, dj] of [
      [1, 0],
      [-1, 0],
      [0, 1],
      [0, -1],
    ] as const) {
      const n = [c[0] + di, c[1] + dj] as const;
      const [x, z] = [n[0] * CELL, n[1] * CELL];
      if (seen.has(key(...n)) || !free(x, z) || world.groundAt(x, z) - y > 0.45) continue;
      seen.add(key(...n));
      todo.push(n);
    }
  }
  return (x, z) => {
    for (const k of seen) {
      const [i, j] = k.split(',').map(Number) as [number, number];
      if (Math.hypot(i * CELL - x, j * CELL - z) < 0.25) return true;
    }
    return false;
  };
}

describe('the deck underfoot', () => {
  it.each(TIERS)('takes you from the wheel to the bow, both sides and the stern (%s)', (tier) => {
    const at = reach(new DeckWorld(deckPlan(tier)));
    for (const [x, z] of [
      [0, 9.4],
      [0, -9.8],
      [1.4, 0.2],
      [-1.4, 0.2],
      [1.6, -9.6],
      [-1.6, -9.6],
      [0, 4.4],
    ] as const)
      expect(at(x, z), `(${x}, ${z})`).toBe(true);
  });

  it.each(TIERS)('keeps you out of everything drawn at your height (%s)', (tier) => {
    const plan = deckPlan(tier);
    const world = new DeckWorld(plan);
    const p = { x: 0, z: 0 };
    const through: string[] = [];
    for (const g of [createDeckGeometry(tier), createDeckGunGeometry(tier)]) {
      const pos = g?.getAttribute('position');
      for (let i = 0; pos && i < pos.count; i++) {
        const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
        if (z < plan.minZ || z > plan.maxZ || Math.abs(x) > plan.halfWidthAt(z)) continue;
        // (A step's or a platform's own edge counts as its top.)
        const top = Math.max(
          ...[-0.02, 0.02].flatMap((d) => [plan.heightAt(x + d, z + d), plan.heightAt(x + d, z - d)]),
        );
        const up = y - top;
        // Over his boots (a coil of rope, a grating's bars) and under his hat.
        if (up < 0.2 || up > 1.15) continue;
        p.x = x;
        p.z = z;
        if (!world.pushOut(p, RADIUS, plan.heightAt(x, z)))
          through.push(`${x.toFixed(2)}, ${up.toFixed(2)} up, ${z.toFixed(2)}`);
      }
    }
    expect(through).toEqual([]);
  });

  it('slides him along her bulwarks to the bow, never over the side', () => {
    const plan = deckPlan('high');
    const world = new DeckWorld(plan);
    const w = new PlayerController({ radius: RADIUS });
    w.teleport(world, 1.2, 7.3, 0);
    for (let i = 0; i < 240; i++) {
      w.step(1 / 60, { moveX: -0.6, moveY: 1, run: true, jump: i % 40 === 0 }, 0, world, 0);
      expect(Math.abs(w.x)).toBeLessThanOrEqual(plankHalfWidth(w.z) - RADIUS + 1e-6);
    }
    expect(w.z).toBeGreaterThan(9);
  });
});
