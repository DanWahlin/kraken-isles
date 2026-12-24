import { afterEach, describe, expect, it, vi } from 'vitest';
import { BufferAttribute, Mesh, PlaneGeometry, Texture, TextureLoader } from 'three/webgpu';
import { ISLAND_LIST } from '../../islands/registry';
import { buildWgsl, unsetReads } from '../vegetation/wgsl-test-helpers';
import { createTerrainMaterial, type TerrainIsland } from './terrain-material';

afterEach(() => vi.restoreAllMocks());

describe('terrain relief', () => {
  it('keeps detailed terrain on Low unless the island opts in', () => {
    vi.spyOn(TextureLoader.prototype, 'load').mockImplementation(() => new Texture());
    const detailed = createTerrainMaterial({ tier: 'low' });
    const simplified = createTerrainMaterial({ tier: 'low', simplifyOnLow: true });
    const high = createTerrainMaterial({ tier: 'high', simplifyOnLow: true });

    expect(detailed.normalNode).not.toBeNull();
    expect(simplified.normalNode).toBeNull();
    expect(high.normalNode).not.toBeNull();
    detailed.dispose();
    simplified.dispose();
    high.dispose();
  });
});

describe("one island's ground shader", () => {
  const build = (island?: TerrainIsland) => {
    vi.spyOn(TextureLoader.prototype, 'load').mockImplementation(() => new Texture());
    const material = createTerrainMaterial({ tier: 'low', island });
    const geometry = new PlaneGeometry();
    for (const name of ['terrainMask', 'terrainLight'])
      geometry.setAttribute(name, new BufferAttribute(new Float32Array(16), 4));
    const { fragment } = buildWgsl(new Mesh(geometry, material), material);
    material.dispose();
    geometry.dispose();
    return { fragment, reads: fragment.match(/textureSample/g)?.length ?? 0 };
  };

  it('leaves out the looks and texture reads of the islands it is not', () => {
    const every = build();
    for (const island of ISLAND_LIST) {
      const own = build(island);
      expect(own.fragment.length, island.id).toBeLessThan(every.fragment.length * 0.8);
      // Only Keelhaven has the fluted walls, whose crowns take most of the extra reads.
      if (island.id === 'keelhaven') expect(own.reads).toBeGreaterThan(build(ISLAND_LIST[0]).reads);
      else expect(own.reads, island.id).toBeLessThan(every.reads);
      expect(unsetReads(own.fragment), island.id).toEqual([]);
    }
  });
});
