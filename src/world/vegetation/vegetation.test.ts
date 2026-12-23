import {
  BoxGeometry,
  InstancedMesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  WebGPURenderer,
} from 'three/webgpu';
import { expect, it, vi } from 'vitest';
import { ANCHORAGE_VEGETATION } from '../islands/anchorage/vegetation-rules';
import { flatHeight, installCanvasStub } from '../sites/site-test-support';
import { createVegetation } from './vegetation';

vi.mock('./model-loader', () => ({
  loadVegetationGeometries: () => ({
    cactus: [{ geometry: new BoxGeometry(), material: new MeshBasicMaterial() }],
  }),
  palmMaterial: () => null,
}));
vi.mock('./scatter', () => ({
  scatterVegetationAsync: () => ({ plants: { palmTall: [], palmCluster: [], palmYoung: [], cactus: [] } }),
}));

it('keeps static plant data through a fade but replaces it when a different plant takes the slot', async () => {
  installCanvasStub();
  const plants = await createVegetation({
    renderer: new WebGPURenderer({ canvas: document.createElement('canvas') }),
    heightField: flatHeight,
    heightGrid: { heights: new Float32Array(4), nx: 2, nz: 2, cell: 1, minX: 0, minZ: 0 },
    tier: 'low',
    island: { ...ANCHORAGE_VEGETATION, appendExtraPlants: undefined },
    extraPlants: [0, 100].map((x) => ({
      species: 'cactus',
      x,
      y: 0,
      z: 0,
      scale: 1,
      rotation: 0,
      leanX: 0,
      leanZ: 0,
      slopeDeg: 0,
      lodSeed: 0,
      colorSeed: x / 100,
    })),
  });
  const mesh = plants.group.getObjectByName('vegetation-cactus');
  if (!(mesh instanceof InstancedMesh)) throw new Error('Missing cactus batch');
  const camera = new PerspectiveCamera();
  const move = (x: number, z: number) => {
    camera.position.set(x, 0, z);
    plants.update(camera);
  };
  move(0, 30);
  const tint = mesh.geometry.getAttribute('tint');
  const fade = mesh.geometry.getAttribute('fade');
  const versions = () => [mesh.instanceMatrix.version, tint.version];
  const initial = versions();
  const red = tint.getX(0);
  const opacity = fade.getX(0);
  move(0, 40);
  expect(fade.getX(0)).toBeLessThan(opacity);
  expect(versions()).toEqual(initial);
  move(100, 40);
  expect(mesh.count).toBe(1);
  expect(mesh.instanceMatrix.array[12]).toBe(100);
  expect(tint.getX(0)).not.toBe(red);
  expect(versions()).toEqual(initial.map((v) => v + 1));
  move(100, 50);
  expect(mesh.count).toBe(0);
  move(0, 30);
  expect(mesh.count).toBe(1);
  expect(tint.getX(0)).toBe(red);
  plants.dispose();
});
