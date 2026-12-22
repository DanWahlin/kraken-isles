import { afterEach, describe, expect, it, vi } from 'vitest';
import { Texture, TextureLoader } from 'three/webgpu';
import { createTerrainMaterial } from './terrain-material';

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
