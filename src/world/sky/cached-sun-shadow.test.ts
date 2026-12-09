import { describe, expect, it } from 'vitest';
import {
  BoxGeometry,
  DirectionalLight,
  Group,
  Mesh,
  MeshStandardNodeMaterial,
  PerspectiveCamera,
  type NodeFrame,
} from 'three/webgpu';
import {
  CachedSunShadowNode,
  keepShadowMaps,
  skipSunShadows,
  skipSunShadowsWhereOff,
} from './cached-sun-shadow';

function mesh(receive: boolean): Mesh {
  const m = new Mesh(new BoxGeometry(), new MeshStandardNodeMaterial());
  m.receiveShadow = receive;
  return m;
}

describe('sun shadow skipping', () => {
  it('keeps receiveShadow on (one shader per look) and marks the meshes to skip the lookup', () => {
    const root = new Group();
    const a = mesh(false);
    const b = mesh(true);
    root.add(a, b);
    skipSunShadows(root);
    for (const m of [a, b]) {
      expect(m.receiveShadow).toBe(true);
      expect(m.userData.sunShadow).toBe(false);
    }
  });

  it('marks only the meshes that had receiveShadow off', () => {
    const root = new Group();
    const off = mesh(false);
    const on = mesh(true);
    root.add(off, on);
    skipSunShadowsWhereOff(root);
    expect(off.receiveShadow).toBe(true);
    expect(off.userData.sunShadow).toBe(false);
    expect(on.receiveShadow).toBe(true);
    expect(on.userData.sunShadow).toBeUndefined();
  });
});

describe('cameras that keep the shadow maps', () => {
  it('leaves the static map to the frame’s own pass when a mirror draws first', () => {
    const sun = new DirectionalLight();
    sun.position.set(10, 20, 5);
    const node = new CachedSunShadowNode(
      sun,
      { size: 256, half: 100, biasMeters: 0.2, normalBias: 0, mask: 4 },
      null,
    );
    node.warming = 1;
    const mirror = new PerspectiveCamera();
    keepShadowMaps(mirror);
    const frame = (frameId: number, camera: PerspectiveCamera) =>
      ({ frameId, camera }) as unknown as NodeFrame;
    node.updateBefore(frame(1, mirror));
    expect(node.refreshes).toBe(0);
    expect(node.shadows[0]!.needsUpdate).toBe(false);
    node.updateBefore(frame(1, new PerspectiveCamera()));
    expect(node.refreshes).toBe(1);
    expect(node.shadows[0]!.needsUpdate).toBe(true);
  });
});
