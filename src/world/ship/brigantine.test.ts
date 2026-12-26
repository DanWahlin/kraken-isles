import { describe, expect, it } from 'vitest';
import { Group, Vector3, type BufferAttribute, type Mesh, type Object3D } from 'three/webgpu';
import { addLiteShipLods, createBrigantine, fitShipNameFontSize } from './brigantine';
import { TIERS } from '../../engine/quality';
import { STERNPOST_HALF, createHullGeometry, createTrimGeometry } from './brigantine-hull';
import { QUARTERDECK_Z, WHEEL } from './deck-plan';
import { SCORCH_SLOTS, shipScorch } from './brigantine-materials';
import { CUTTER_FLAG, createCutterSailGeometry, createRiggingGeometry } from './brigantine-rig';
import { COVE } from '../layout';
import { BRIGANTINE_HALF_LENGTH, deckHeightAt, halfBeamAt, waterlineHalfBeamAt } from './lines';

interface MeshSignature {
  name: string;
  vertices: number;
  indices: number;
  position: string;
  uv: string;
  color: string;
}

const HIGH_TIER_MESH_SIGNATURES: MeshSignature[] = [
  {
    name: 'rounded planked hull',
    vertices: 10505,
    indices: 61887,
    position: '646cde7f',
    uv: 'fb751034',
    color: '147597e7',
  },
  {
    name: 'deck planking rails and fittings',
    vertices: 14114,
    indices: 73488,
    position: 'ad0f4ba5',
    uv: '975f47e3',
    color: '89cc1be1',
  },
  {
    name: 'wales strakes gunports galleries anchors',
    vertices: 12193,
    indices: 41919,
    position: '5aebd4f6',
    uv: '340786dc',
    color: '648e7968',
  },
  // The deck guns were split out of the deck mesh (same vertices) so each can recoil.
  {
    name: 'deck guns',
    vertices: 5448,
    indices: 25632,
    position: '6b14a189',
    uv: 'db41ee55',
    color: '8cc441f5',
  },
  {
    name: 'stern gallery windows and name board backing',
    vertices: 384,
    indices: 576,
    position: '8c0c37d1',
    uv: '414a55c5',
    color: '6cd57a25',
  },
  {
    name: 'stern gallery trim and lantern bracket',
    vertices: 1346,
    indices: 2784,
    position: 'ca5e3583',
    uv: 'd0b34fc5',
    color: 'bcc6a239',
  },
  {
    name: 'christening ship name boards',
    vertices: 68,
    indices: 102,
    position: 'ea1be3f1',
    uv: '85cdb10d',
    color: '5b4c32a5',
  },
  {
    name: 'masts yards boom bowsprit jibboom',
    vertices: 3343,
    indices: 18078,
    position: '031f5e06',
    uv: 'f7de7d45',
    color: '016fcd69',
  },
  {
    name: 'furled canvas bundles',
    vertices: 494,
    indices: 2808,
    position: '8f86aed8',
    uv: 'f7318079',
    color: '71ad0869',
  },
  {
    name: 'billowed procedural sails',
    vertices: 11949,
    indices: 67035,
    position: 'dc3ec13a',
    uv: '00000000',
    color: '00000000',
  },
  {
    name: 'animated jolly roger and pennants',
    vertices: 489,
    indices: 2448,
    position: 'c4975a1e',
    uv: '2a5ae3de',
    color: '37408793',
  },
  {
    name: 'first words prompt and terminal pipes',
    vertices: 730,
    indices: 1920,
    position: '5af3c35e',
    uv: 'a4869269',
    color: '9935413e',
  },
  {
    name: 'pipe hint and response sparkles',
    vertices: 297,
    indices: 936,
    position: '45e7a6b5',
    uv: '00000000',
    color: '14ff7c35',
  },
  {
    name: 'christening coconut shells and droplets',
    vertices: 786,
    indices: 1944,
    position: '5606c7a9',
    uv: '96c46216',
    color: 'f15e9541',
  },
  {
    name: 'christening crack sparkle',
    vertices: 18,
    indices: 48,
    position: '635edb61',
    uv: '00000000',
    color: '531f62c5',
  },
  {
    name: 'gangplank',
    vertices: 408,
    indices: 612,
    position: '1bcd840d',
    uv: '06091345',
    color: '374baac5',
  },
  {
    name: 'lantern hanger',
    vertices: 138,
    indices: 360,
    position: '16538043',
    uv: '565c57a5',
    color: '6e986a69',
  },
  {
    name: 'stern lantern',
    vertices: 216,
    indices: 324,
    position: 'bee7f94d',
    uv: 'f66e3745',
    color: '3041cae5',
  },
  {
    name: 'hanging line and block',
    vertices: 38,
    indices: 108,
    position: 'b5dc86d4',
    uv: '16ac0665',
    color: '9ccdf591',
  },
];

function checksumAttribute(mesh: Mesh, name: string): string {
  const attr = mesh.geometry.getAttribute(name) as BufferAttribute | undefined;
  if (!attr) return '00000000';
  const array = attr.array;
  const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
  let hash = 0x811c9dc5;
  for (const byte of bytes) {
    hash ^= byte;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

function captureMeshSignatures(root: Object3D): MeshSignature[] {
  const signatures: MeshSignature[] = [];
  root.traverse((object) => {
    const mesh = object as Mesh;
    if (!mesh.isMesh) return;
    const position = mesh.geometry.getAttribute('position') as BufferAttribute | undefined;
    signatures.push({
      name: mesh.name,
      vertices: position?.count ?? 0,
      indices: mesh.geometry.getIndex()?.count ?? 0,
      position: checksumAttribute(mesh, 'position'),
      uv: checksumAttribute(mesh, 'uv'),
      color: checksumAttribute(mesh, 'color'),
    });
  });
  return signatures;
}

/** Meshes (draws) under a root. */
function meshCount(root: Object3D): number {
  let n = 0;
  root.traverse((o) => {
    if ((o as Mesh).isMesh) n++;
  });
  return n;
}

describe('createBrigantine', () => {
  it("draws the brigantine's spars with her hull on Lite, with levels of detail", async () => {
    const ship = createBrigantine({ tier: 'lite' });
    const before = meshCount(ship.group);
    const drawCalls = ship.drawCallCount;
    const tris = (name: string) => {
      const g = (ship.group.getObjectByName(name) as Mesh).geometry;
      return g.index!.count / 3;
    };
    const merged = tris('hull deck trim and stern (merged)') + tris('spars and furled canvas (merged)');
    await addLiteShipLods(ship, TIERS.lite);
    expect(meshCount(ship.group)).toBe(before - 1);
    expect(ship.drawCallCount).toBe(drawCalls - 1);
    expect(ship.group.getObjectByName('spars and furled canvas (merged)')).toBeUndefined();
    const hull = ship.group.getObjectByName('hull deck trim and stern (merged)') as Mesh;
    // The full list still holds every triangle (the coarser levels follow it in the index).
    const ranges = hull.geometry.userData.lodRanges as number[];
    expect(ranges[1]! / 3).toBe(merged);
    expect(ranges[3]!).toBeLessThan(ranges[1]!);
    ship.dispose();
    // Other tiers are left as they are.
    const low = createBrigantine({ tier: 'low' });
    const lowDraws = meshCount(low.group);
    await addLiteShipLods(low, TIERS.low);
    expect(meshCount(low.group)).toBe(lowDraws);
    low.dispose();
  });

  it('keeps the hero asset inside the draw-call and high-tier triangle budget', () => {
    const ship = createBrigantine({ tier: 'high' });
    expect(ship.drawCallCount).toBeLessThanOrEqual(20);
    expect(ship.triangleCount).toBeGreaterThanOrEqual(45_000);
    expect(ship.triangleCount).toBeLessThanOrEqual(110_000);
    ship.dispose();
  });

  it('draws the static hull parts and spars as one mesh each on Lite and Low, same triangles', () => {
    const high = createBrigantine({ tier: 'high' });
    expect(high.group.getObjectByName('hull deck trim and stern (merged)')).toBeUndefined();
    high.dispose();
    for (const tier of ['lite', 'low'] as const) {
      const ship = createBrigantine({ tier });
      const meshes = (root: Object3D) => {
        let n = 0;
        let triangles = 0;
        root.traverse((o) => {
          const m = o as Mesh;
          if (!m.isMesh) return;
          n++;
          triangles += (m.geometry.index?.count ?? m.geometry.getAttribute('position').count) / 3;
        });
        return { n, triangles };
      };
      const merged = ship.group.getObjectByName('hull deck trim and stern (merged)') as Mesh;
      const spars = ship.group.getObjectByName('spars and furled canvas (merged)') as Mesh;
      expect(merged).toBeDefined();
      expect(spars).toBeDefined();
      expect(ship.group.getObjectByName('rounded planked hull')).toBeUndefined();
      expect(ship.group.getObjectByName('furled canvas bundles')).toBeUndefined();
      expect(meshes(ship.group).triangles).toBe(ship.triangleCount);
      ship.dispose();
    }
  });

  it('keeps generated brigantine and pipe mesh geometry byte-identical', () => {
    const ship = createBrigantine({ tier: 'high' });
    expect(captureMeshSignatures(ship.group)).toEqual(HIGH_TIER_MESH_SIGNATURES);
    ship.dispose();
  });

  it('hangs the swaying block from a real rigging line', () => {
    const ship = createBrigantine({ tier: 'high' });
    const pivot = ship.group.getObjectByName('hanging block spring')!;
    const p = pivot.position;
    const rig = createRiggingGeometry('high').getAttribute('position') as BufferAttribute;
    let nearest = Infinity;
    for (let i = 0; i < rig.count; i += 2) {
      const ax = rig.getX(i),
        ay = rig.getY(i),
        az = rig.getZ(i);
      const dx = rig.getX(i + 1) - ax,
        dy = rig.getY(i + 1) - ay,
        dz = rig.getZ(i + 1) - az;
      const len2 = dx * dx + dy * dy + dz * dz;
      const t = Math.min(1, Math.max(0, ((p.x - ax) * dx + (p.y - ay) * dy + (p.z - az) * dz) / len2));
      nearest = Math.min(nearest, Math.hypot(ax + dx * t - p.x, ay + dy * t - p.y, az + dz * t - p.z));
    }
    expect(nearest).toBeLessThan(0.02);
    ship.dispose();
  });

  it('exposes local helm and pier-side boarding anchors', () => {
    const ship = createBrigantine({ tier: 'low' });
    // Aft of the wheel, facing it, standing on the quarterdeck's flat top.
    expect(ship.anchors.helm.z).toBeLessThan(WHEEL.z - 0.2);
    expect(ship.anchors.helm.z).toBeGreaterThan(WHEEL.z - 0.5);
    expect(ship.anchors.helm.y).toBeCloseTo(deckHeightAt(QUARTERDECK_Z) + 0.18, 6);
    expect(ship.anchors.helm.heading).toBe(0);
    expect(ship.anchors.boarding.x).toBeGreaterThan(0);
    expect(ship.anchors.boarding.y).toBeCloseTo(deckHeightAt(ship.anchors.boarding.z), 6);
    expect(ship.pipes.tube.x).toBeGreaterThan(0);
    expect(ship.pipes.hatch.x).toBeGreaterThan(0);

    ship.dynamics.reset(COVE.mooring.x, COVE.mooring.z, COVE.mooring.heading);
    const pose = ship.dynamics.pose;
    const worldX =
      pose.x +
      Math.cos(pose.heading) * ship.anchors.boarding.x +
      Math.sin(pose.heading) * ship.anchors.boarding.z;
    const worldZ =
      pose.z -
      Math.sin(pose.heading) * ship.anchors.boarding.x +
      Math.cos(pose.heading) * ship.anchors.boarding.z;
    expect(worldX).toBeLessThan(COVE.mooring.x);
    expect(worldZ).toBeCloseTo(COVE.mooring.z - ship.anchors.boarding.z, 6);
    expect(COVE.mooring.z - ship.pipes.tube.z).toBeGreaterThan(-106.6);
    expect(COVE.mooring.z - ship.pipes.tube.z).toBeLessThan(-103.8);
    expect(COVE.mooring.z - ship.pipes.hatch.z).toBeGreaterThan(-106.6);
    expect(COVE.mooring.z - ship.pipes.hatch.z).toBeLessThan(-103.8);
    ship.dispose();
  });

  it('tracks the rail and pier between renders without updating unrelated ship parts', () => {
    const ship = createBrigantine({ tier: 'low' });
    const other = new Group();
    ship.group.add(other);
    other.position.x = 1;
    const rail = ship.gangwayTopWorld(new Vector3());
    ship.group.position.set(6, 1, -8);
    ship.group.rotation.y = Math.PI / 2;
    const foot = new Vector3(12, 2, -10);
    ship.setGangway(foot);
    const top = ship.gangwayTopWorld(new Vector3());
    expect(top.distanceTo(rail.applyQuaternion(ship.group.quaternion).add(ship.group.position))).toBeLessThan(
      1e-6,
    );
    const plank = ship.group.getObjectByName('gangway')!;
    const axis = new Vector3(1, 0, 0)
      .applyQuaternion(plank.quaternion)
      .applyQuaternion(ship.group.quaternion);
    expect(axis.distanceTo(foot.sub(top).normalize())).toBeLessThan(1e-6);
    expect(other.matrixWorld.elements[12]).toBe(0);
    ship.dispose();
  });

  it('exposes current world-space waterline, bow, and stern points', () => {
    const ship = createBrigantine({ tier: 'low' });
    ship.dynamics.reset(10, -20, Math.PI / 2);
    const poly = new Float32Array(64);
    const bow = new Float32Array(2);
    const bowStem = new Float32Array(3);
    const stern = new Float32Array(2);
    ship.waterlinePolygon(poly);
    ship.bowWorld(bow);
    ship.bowStemWorld(bowStem);
    ship.sternWorld(stern);
    for (const v of poly) expect(Number.isFinite(v)).toBe(true);
    for (const v of bowStem) expect(Number.isFinite(v)).toBe(true);
    expect(poly.length).toBe(64);
    expect(bow[0]).toBeGreaterThan(stern[0]);
    expect(Math.abs(bow[1] - stern[1])).toBeLessThan(0.001);
    expect(bowStem[1]).toBeGreaterThan(1);
    ship.dispose();
  });

  it('fits christening names down to the board width', () => {
    const measure = (size: number, text: string) => size * text.length * 0.58;
    const long = 'Anne’s Brigantine';
    const wide = fitShipNameFontSize(long, 320, measure, 86, 20);
    expect(measure(wide, long)).toBeLessThanOrEqual(320);
    expect(wide).toBeGreaterThanOrEqual(20);
  });

  it('builds a raider that sails as a brigantine or a one-mast cutter', () => {
    const ship = createBrigantine({ tier: 'high', raider: true });
    const brig = ship.group.getObjectByName('brigantine rig')!;
    const cutter = ship.group.getObjectByName('cutter rig')!;
    expect(brig.visible).toBe(true);
    expect(cutter.visible).toBe(false);
    const brigDraws = ship.drawCallCount;
    ship.setRig('cutter');
    expect(brig.visible).toBe(false);
    expect(cutter.visible).toBe(true);
    expect(ship.drawCallCount).toBeLessThanOrEqual(brigDraws);
    expect(ship.uniforms.sailPatch.value).toBe(1);
    expect(ship.uniforms.livery.value).toBe(1);
    ship.setRig('brigantine');
    expect(brig.visible).toBe(true);
    ship.dispose();
  });

  it("keeps your own ship's paint and rig", () => {
    const ship = createBrigantine({ tier: 'low' });
    expect(ship.group.getObjectByName('cutter rig')).toBeUndefined();
    expect(ship.uniforms.sailPatch.value).toBe(0);
    expect(ship.uniforms.livery.value).toBe(0);
    ship.setRig('cutter');
    expect(ship.group.getObjectByName('brigantine rig')!.visible).toBe(true);
    ship.dispose();
  });

  it("keeps the cutter's canvas above the deck and over the hull and bowsprit", () => {
    const pos = createCutterSailGeometry('medium').getAttribute('position') as BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i);
      expect(z).toBeGreaterThan(-BRIGANTINE_HALF_LENGTH - 0.5);
      expect(z).toBeLessThan(22.5);
      expect(pos.getY(i)).toBeGreaterThan(deckHeightAt(Math.max(-12, Math.min(12, z))) + 0.8);
      expect(pos.getY(i)).toBeLessThan(CUTTER_FLAG.y0);
    }
  });

  it("keeps each ship's shot marks in its own block of the shared array", () => {
    const a = createBrigantine({ tier: 'low' });
    const b = createBrigantine({ tier: 'low', raider: true });
    const marks = shipScorch.array as { y: number; w: number }[];
    const markedBlocks = () => {
      const out: number[] = [];
      for (let i = 0; i < marks.length; i++) if (marks[i]!.w > 0) out.push(Math.floor(i / SCORCH_SLOTS));
      return out;
    };
    a.addScorch(3, 1, 0);
    b.addScorch(-3, 1, 2);
    b.addScorch(-3, 1.4, -2);
    const blocks = markedBlocks();
    expect(new Set(blocks).size).toBe(2);
    b.clearScorch();
    expect(new Set(markedBlocks()).size).toBe(1);
    a.dispose();
    b.dispose();
    expect(markedBlocks()).toHaveLength(0);
  });

  it('runs only the recoiling gun in, on its own side, and back out on clearScorch', () => {
    const ship = createBrigantine({ tier: 'medium' });
    const guns = ship.group.getObjectByName('deck guns') as Mesh;
    expect(guns.material).toBe((ship.group.getObjectByName('rounded planked hull') as Mesh).material);
    const pos = guns.geometry.getAttribute('position') as BufferAttribute;
    const before = (pos.array as Float32Array).slice();
    const moved = () => {
      const out: number[] = [];
      for (let v = 0; v < pos.count; v++)
        if (pos.getX(v) !== before[v * 3]) out.push(pos.getX(v) - before[v * 3]!);
      return out;
    };
    ship.setGunRecoil(2, 0.5);
    const port = moved();
    expect(port.length).toBeGreaterThan(0);
    expect(port.every((dx) => Math.abs(dx + 0.5) < 1e-5)).toBe(true);
    ship.setGunRecoil(2, 0);
    ship.setGunRecoil(8, 0.25);
    const starboard = moved();
    expect(starboard.length).toBe(port.length);
    expect(starboard.every((dx) => Math.abs(dx - 0.25) < 1e-5)).toBe(true);
    ship.clearScorch();
    expect(moved()).toHaveLength(0);
    ship.dispose();
  });
});

describe('the stern', () => {
  const STERN = -BRIGANTINE_HALF_LENGTH;

  it('closes on the sternpost at the waterline and keeps a broad transom above the tuck', () => {
    // The run narrows all the way aft: no waist, and no slab at the water.
    for (let z = -7.5; z > STERN; z -= 0.25)
      expect(waterlineHalfBeamAt(z - 0.25)).toBeLessThanOrEqual(waterlineHalfBeamAt(z));
    expect(waterlineHalfBeamAt(STERN)).toBeLessThan(0.15);
    // Above the tuck the topsides carry their breadth to the gallery.
    for (let z = STERN; z <= -8; z += 0.5) expect(halfBeamAt(z, 2)).toBeGreaterThan(2.4);
    // The end section opens out from the post, widening all the way up the tuck.
    for (let y = 0; y < 1.25; y += 0.125)
      expect(halfBeamAt(STERN, y + 0.125)).toBeGreaterThan(halfBeamAt(STERN, y));
  });

  it("joins the counter, sternpost and rudder to the hull's end, whatever detail each is built at", () => {
    const tiers = ['lite', 'low', 'medium', 'high'] as const;
    const same = (a: number, b: number) => Math.abs(a - b) < 1e-6;
    for (const hullTier of tiers) {
      // The hull's end section as built: half breadth against height.
      const hull = createHullGeometry(hullTier).getAttribute('position') as BufferAttribute;
      const end: [number, number][] = [];
      for (let i = 0; i < hull.count; i++)
        if (same(hull.getZ(i), STERN) && hull.getX(i) > 0) end.push([hull.getY(i), hull.getX(i)]);
      end.sort((a, b) => a[0] - b[0]);
      const halfAt = (y: number) => {
        const i = Math.max(
          1,
          end.findIndex(([ey]) => ey >= y),
        );
        const [y0, x0] = end[i - 1]!;
        const [y1, x1] = end[i]!;
        return x0 + ((x1 - x0) * (y - y0)) / (y1 - y0);
      };
      for (const trimTier of tiers) {
        const trim = createTrimGeometry(trimTier);
        const pos = trim.getAttribute('position') as BufferAttribute;
        const color = trim.getAttribute('color') as BufferAttribute;
        let roots = 0;
        const post = { fore: -Infinity, aft: Infinity };
        const rudder = { fore: -Infinity, aft: Infinity, top: -Infinity };
        for (let i = 0; i < pos.count; i++) {
          const x = pos.getX(i);
          const y = pos.getY(i);
          const z = pos.getZ(i);
          // The counter's sides start a hand inside the planking (its root is 0.2 forward of the end).
          if (same(z, STERN + 0.2) && y > 0.3 && y < 3) {
            expect(Math.abs(x)).toBeLessThan(halfAt(y) - 0.01);
            roots++;
          }
          if (same(color.getX(i), 0x4a / 255) && same(color.getY(i), 0x2a / 255)) {
            rudder.fore = Math.max(rudder.fore, z);
            rudder.aft = Math.min(rudder.aft, z);
            rudder.top = Math.max(rudder.top, y);
          } else if (same(Math.abs(x), STERNPOST_HALF) && y < 0.6 && z < STERN + 0.5) {
            post.fore = Math.max(post.fore, z);
            post.aft = Math.min(post.aft, z);
          }
        }
        expect(roots).toBeGreaterThan(0);
        // The post stands in the hull's end, the rudder's leading edge inside the post: no water between.
        expect(post.fore).toBeGreaterThan(STERN);
        expect(post.aft).toBeLessThan(STERN);
        expect(rudder.fore).toBeGreaterThan(post.aft);
        // A blade, not a slab, and its head reaches the counter.
        expect(rudder.fore - rudder.aft).toBeGreaterThan(0.7);
        expect(rudder.top).toBeGreaterThan(0.6);
        trim.dispose();
      }
    }
  });
});
