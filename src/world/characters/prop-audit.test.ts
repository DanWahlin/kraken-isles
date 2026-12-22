import { readFileSync } from 'node:fs';
import {
  CylinderGeometry,
  Frustum,
  Group,
  Matrix4,
  Mesh,
  PerspectiveCamera,
  SkinnedMesh,
  Vector3,
} from 'three/webgpu';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { dressNpcCharacter } from './npc-accessories';
import { describe, expect, it } from 'vitest';
import { BODY_CONFIG } from './index';
import {
  AUDIT_MODES,
  BodySurface,
  auditMode,
  buildAuditNpc,
  npcModes,
  parseCharacterGlb,
  type RigSource,
} from './prop-audit';
import type { NpcId, SourceKey } from './types';

/**
 * The held-prop audit on the real Pirate Kit rigs: every prop in a hand sits in its fist, and props
 * in a hand, on the belt or on the back stay out of the body (and a held one out of the clothes) in
 * the clips and talk the NPC really plays. Captain Rhea's spyglass once stuck out through her arm
 * while her spyglass hand went to her hip.
 */

const FILES: Record<SourceKey, string> = {
  captain: 'captain.glb',
  anne: 'anne.glb',
  henry: 'henry.glb',
  captain_npc: 'captain-npc.glb',
  anne_npc: 'anne-npc.glb',
  henry_npc: 'henry-npc.glb',
};
const loaded = new Map<SourceKey, Promise<RigSource>>();
function source(key: SourceKey): Promise<RigSource> {
  let rig = loaded.get(key);
  if (!rig) {
    const url = new URL(`../../../public/packs/testcove/characters/${FILES[key]}`, import.meta.url);
    rig = parseCharacterGlb(new Uint8Array(readFileSync(url)), key);
    loaded.set(key, rig);
  }
  return rig;
}

/** The part of each held prop that the fist closes on. */
const GRIPS = new Set([
  'ledger',
  'market basket handle',
  'vendor tray handle',
  'fishing rod',
  'pinwheel stick',
  'toy hoop',
  'merchant scales',
  'rolled map in hand',
  'shipwright mallet handle',
  'handheld spyglass',
  'astrolabe hand grip',
]);

/** Deeper than this (m) into the body or a held prop's way through the clothes is a fault. */
const TOLERANCE = 0.01;

const NPCS = Object.keys(BODY_CONFIG).filter((b) => b !== 'man' && b !== 'woman') as NpcId[];
const mode = (name: string) => AUDIT_MODES.find((m) => m.name === name)!;

describe('held-prop audit', () => {
  it.each([
    ['mina', 'sun hat crown'],
    ['tobias', 'merchant hat crown'],
    ['tamsin', 'straw crown'],
    ['greta', 'merchant hat crown'],
  ] as const)('keeps the front of %s’s head inside the hat above the brim', async (id, name) => {
    const rig = clone((await source(BODY_CONFIG[id].source)).scene);
    if (!(rig instanceof Group)) throw new Error('Expected a character group');
    dressNpcCharacter(rig, id);
    rig.updateMatrixWorld(true);
    const crown = rig.getObjectByName(name);
    if (!(crown instanceof Mesh) || !(crown.geometry instanceof CylinderGeometry))
      throw new Error(`Missing ${name}`);
    const { height, radiusTop, radiusBottom, radialSegments } = crown.geometry.parameters;
    const p = new Vector3();
    const inv = crown.matrixWorld.clone().invert();
    let samples = 0;
    let worst = -Infinity;
    rig.traverse((o) => {
      if (!(o instanceof SkinnedMesh)) return;
      const bones = o.geometry.getAttribute('skinIndex');
      for (let i = 0; i < bones.count; i++) {
        if (o.skeleton.bones[bones.getX(i)]?.name !== 'Head') continue;
        o.getVertexPosition(i, p).applyMatrix4(o.matrixWorld).applyMatrix4(inv);
        // Henry's bandana trails behind him. Check the crown above the face, not the ties.
        if (p.z < 0 || p.y < -height / 2 + 0.02) continue;
        samples++;
        const t = p.y / height + 0.5;
        const edge = (radiusBottom + (radiusTop - radiusBottom) * t) * Math.cos(Math.PI / radialSegments);
        worst = Math.max(worst, p.y - height / 2, Math.hypot(p.x, p.z) - edge);
      }
    });
    expect(samples).toBeGreaterThan(10);
    expect(worst).toBeLessThan(0);
  });

  it.each(['idle', 'sit'] as const)(
    'keeps the fretting hand on the neck as Lyra strums (%s)',
    async (clip) => {
      const lyra = buildAuditNpc(await source('anne_npc'), 'lyra');
      const frame = lyra.group.getObjectByName('lute frame')!;
      const finger = (name: string) =>
        frame.worldToLocal(lyra.group.getObjectByName(name)!.getWorldPosition(new Vector3()));
      lyra.play(clip, 0);
      lyra.update(1 / 60);
      const before = finger('Index3R');
      lyra.strum();
      for (let i = 0; i < 6; i++) lyra.update(1 / 60);
      const after = finger('Index3R');
      expect(before.y).toBeGreaterThan(0);
      expect(after.y).toBeLessThan(0);
      expect(Math.abs(after.x)).toBeLessThan(0.09);
      expect(finger('Middle3L').distanceTo(new Vector3(0.45, 0, 0.05))).toBeLessThan(0.07);
      lyra.dispose();
    },
  );

  it.each(['dockhand_b', 'pol'] as const)('keeps %s’s headwear in view with the moving body', async (id) => {
    const npc = buildAuditNpc(await source(BODY_CONFIG[id].source), id);
    const hat = npc.group.getObjectByName('npc accessories');
    if (!(hat instanceof Mesh)) throw new Error(`Missing headwear for ${id}`);
    const camera = new PerspectiveCamera(55, 16 / 9, 0.1, 100);
    camera.position.set(0, 1.46, 2.5);
    camera.lookAt(0, 1.08, 0);
    camera.updateMatrixWorld();
    const view = new Frustum().setFromProjectionMatrix(
      new Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse),
    );
    for (const x of [0, 12, 0]) {
      npc.group.position.x = x;
      npc.update(1 / 60);
      npc.group.updateMatrixWorld(true);
      expect(hat.intersectsFrustum(view)).toBe(x === 0);
    }
    npc.dispose();
  });

  it('measures depth inside the skinned body, and nothing outside it', async () => {
    const npc = buildAuditNpc(await source('anne_npc'), 'rhea');
    npc.update(1 / 60);
    npc.group.updateMatrixWorld(true);
    let body: Mesh | null = null;
    npc.group.traverse((o) => {
      if (o instanceof Mesh && o.name !== 'npc accessories' && 'skeleton' in o) body ??= o;
    });
    const surface = new BodySurface(body!);
    surface.update();
    const elbow = npc.group.getObjectByName('LowerArmL')!.getWorldPosition(new Vector3());
    expect(surface.depth(elbow, null).depth).toBeGreaterThan(0.02);
    const chest = npc.group.getObjectByName('Torso')!.getWorldPosition(new Vector3());
    expect(surface.depth(chest.add(new Vector3(0, 0, -0.45)), null).depth).toBe(0);
    npc.dispose();
  });

  it('closes every NPC’s fist on what it carries', { timeout: 120_000 }, async () => {
    let checked = 0;
    for (const body of NPCS) {
      const rig = await source(BODY_CONFIG[body].source);
      const findings = auditMode(rig, body, mode('idle'), { seconds: 1, step: 0.5, sample: 0.05 });
      for (const f of findings) {
        if (!GRIPS.has(f.prop)) continue;
        expect(f.gap, `${body}: ${f.prop} is ${(f.gap * 100).toFixed(1)} cm from the palm`).toBeLessThan(
          0.045,
        );
        checked++;
      }
    }
    // Forty-four NPCs carry something in a hand (Keelhaven's Hester, Dory, Cass and Stroud,
    // Guildcrest's Elspeth, Sunspire's Zahra, Idris, Noor, Samir and Paloma, Inkwell's Thea, Nikos,
    // Calla, Petra, Doran and Iris, and Tidewheel's Agnes, Tobin, Ansel, Greta, Nerys and Silas, among
    // them).
    expect(checked).toBe(44);
  });

  it(
    'keeps Rhea’s spyglass in her fist and out of her arm and coat while she talks',
    { timeout: 120_000 },
    async () => {
      const rig = await source('anne_npc');
      for (const name of ['talk', 'listen', 'idle', 'wave']) {
        for (const f of auditMode(rig, 'rhea', mode(name), { seconds: 10, step: 0.1, sample: 0.025 })) {
          expect(f.depth, `${name}: ${f.prop} ${(f.depth * 100).toFixed(1)} cm into ${f.bone}`).toBeLessThan(
            TOLERANCE,
          );
          if (GRIPS.has(f.prop)) expect(f.gap).toBeLessThan(0.045);
        }
      }
    },
  );

  it(
    'keeps carried and worn props out of the body in the clips each NPC plays',
    { timeout: 300_000 },
    async () => {
      // One NPC per prop shape: a ledger, a basket while seated, a hanging astrolabe by a robe, scales,
      // a hoop while running, a lute while seated, a net while seated, a rod while seated, a satchel
      // with a chart, a belt mallet.
      const sample: readonly NpcId[] = [
        'nell',
        'merchant',
        'mer_matron',
        'oren',
        'tobias',
        'mer_kid_b',
        'lyra',
        'mer_fisher',
        'fisherman',
        'anders',
        'fen',
        'cass',
        'child',
      ];
      const faults: string[] = [];
      for (const body of sample) {
        const rig = await source(BODY_CONFIG[body].source);
        for (const m of npcModes(body)) {
          const seconds = Math.min(m.seconds, 8);
          for (const f of auditMode(rig, body, m, { seconds, step: 0.125, sample: 0.03 }))
            if (f.depth >= TOLERANCE)
              faults.push(`${body} ${m.name}: ${f.prop} ${(f.depth * 100).toFixed(1)} cm into ${f.bone}`);
        }
      }
      expect(faults).toEqual([]);
    },
  );
});
