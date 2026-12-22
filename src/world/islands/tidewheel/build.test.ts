import { Vector3 } from 'three/webgpu';
import { expect, it } from 'vitest';
import { CollisionWorld } from '../../../game/collision';
import { makeBuckets } from '../../village/pieces';
import { forgeHouseBuilder, makeOut } from './build';
import { toWorld } from './layout';
import { HOUSES } from './town';
import { buildTown } from './town-build';
import { TIDEWHEEL_HEIGHT_FIELD } from './vegetation';

it('blocks the exposed paving beside the Lamp Stair but leaves the stairwell open', () => {
  const b = makeBuckets();
  const out = makeOut();
  const steps = buildTown(b, out, false);
  for (let r = steps.next(); !r.done; r = steps.next());
  const world = new CollisionWorld({ ground: TIDEWHEEL_HEIGHT_FIELD });
  for (const box of out.cameraBoxes) world.addCameraBox(box);
  const slab = toWorld(-129.28, 51.91);
  const stair = toWorld(-125, 52.5);
  expect(world.cameraBlockedAt(slab.x, 9.69, slab.z, 0.1)).toBe(true);
  expect(world.cameraBlockedAt(slab.x, 12.5, slab.z, 0.1)).toBe(false);
  expect(world.cameraBlockedAt(stair.x, 9.69, stair.z, 0.1)).toBe(false);
  for (const parts of Object.values(b)) for (const g of parts) g.dispose();
});

it('seats the gull on the ridge and the smoke on a higher chimney cap', () => {
  for (const lite of [false, true]) {
    const build = forgeHouseBuilder(lite);
    for (const h of HOUSES) {
      if (!h.chimney || (lite && !h.lite)) continue;
      const b = makeBuckets();
      const out = makeOut();
      build(b, out, h);
      const perch = out.perches[0]!;
      expect(out.chimneys).toHaveLength(1);
      const smoke = out.chimneys[0]!;
      const tops = b.metal.map((g) => {
        g.computeBoundingBox();
        const bounds = g.boundingBox!;
        const p = bounds.getCenter(new Vector3());
        p.y = bounds.max.y;
        return p;
      });
      const ridge = new Vector3(perch.x, perch.y - 0.05, perch.z);
      expect(tops.some((p) => p.distanceTo(ridge) < 0.01)).toBe(true);
      const flue = new Vector3(smoke.x, smoke.y, smoke.z);
      expect(tops.some((p) => p.distanceTo(flue) < 0.01)).toBe(true);
      expect(smoke.y).toBeGreaterThan(perch.y);
      for (const parts of Object.values(b)) for (const g of parts) g.dispose();
    }
  }
});
