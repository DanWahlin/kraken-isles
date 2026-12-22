import { describe, expect, it } from 'vitest';
import { meridianHeight, meridianWater } from './meridian';
import { meridianPlants } from './meridian-plants';
import { createMeridianWaterMesh } from './meridian-water-mesh';

describe('Port Meridian fresh water', () => {
  const water = meridianWater();

  it('fills the tarn high on the ridge, the plunge pool below it, and the lake on the east slopes', () => {
    const { tarn, pool, lake } = water.basins;
    expect(tarn.level).toBeGreaterThan(120);
    expect(pool.level).toBeLessThan(tarn.level - 80);
    expect(lake.level).toBeLessThan(pool.level);
    for (const b of [tarn, pool, lake]) {
      expect(water.levelAt(b.x, b.z)).toBe(b.level);
      // The bed lies under the water, deepest in the middle.
      expect(meridianHeight(b.x, b.z)).toBeLessThan(b.level - 0.4);
    }
  });

  it('runs every stream downhill, with a tall waterfall off the ridge', () => {
    for (const s of water.streams) {
      for (let i = 1; i < s.count; i++) expect(s.surface[i]!).toBeLessThanOrEqual(s.surface[i - 1]! + 1e-9);
    }
    const cascade = water.streams[0]!;
    expect(cascade.surface[0]! - cascade.surface[cascade.count - 1]!).toBeGreaterThan(80);
    const outflow = water.streams[water.streams.length - 1]!;
    expect(outflow.surface[outflow.count - 1]!).toBeLessThan(0.5);
  });

  it('keeps the stream beds under their water', () => {
    for (const s of water.streams) {
      for (let i = 0; i < s.count; i += 3) {
        expect(meridianHeight(s.x[i]!, s.z[i]!)).toBeLessThan(s.surface[i]! + 0.05);
      }
    }
  });

  it('joins consecutive waterfall strips at the same position and animation phase', () => {
    const strips = createMeridianWaterMesh(water, { natural: { ground: meridianHeight }, maxQuads: 2400 });
    const g = strips.mesh.geometry;
    const pos = g.getAttribute('position');
    const flow = g.getAttribute('flow');
    const uv = g.getAttribute('uv');
    let joins = 0;
    for (let i = 4; i < (g.drawRange.count / 6) * 4; i += 4) {
      if (flow.getW(i) !== -1 || flow.getW(i - 1) !== -1) continue;
      const gap = (read: (i: number) => number) =>
        Math.abs(read(i) + read(i + 1) - read(i - 2) - read(i - 1)) / 2;
      if (gap((k) => pos.getX(k)) > 0.01 || gap((k) => pos.getZ(k)) > 0.01) continue;
      for (const j of [i, i + 1]) {
        const prev = uv.getX(j) === uv.getX(i - 2) ? i - 2 : i - 1;
        expect([pos.getX(j), pos.getY(j), pos.getZ(j)]).toEqual([
          pos.getX(prev),
          pos.getY(prev),
          pos.getZ(prev),
        ]);
        expect(uv.getY(j)).toBe(uv.getY(prev));
        expect(flow.getY(j)).toBe(flow.getY(prev));
      }
      joins++;
    }
    strips.dispose();
    expect(joins).toBeGreaterThan(10);
  });

  it('leaves the town, harbour and sea alone', () => {
    expect(water.levelAt(668, -796)).toBeNull();
    expect(water.levelAt(747, -700)).toBeNull();
    expect(water.shoreDistance(700, -850, 40)).toBe(40);
  });

  it('keeps plants out of the water', () => {
    for (const p of meridianPlants('high')) expect(water.shoreDistance(p.x, p.z, 3)).toBeGreaterThan(2);
  });
});
