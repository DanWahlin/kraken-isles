import { Vector3 } from 'three/webgpu';
import { linearHex, MeshBuilder, worldUv } from '../../sites/geo';
import { HOUSE_STOREY_HEIGHT, type HouseSpec } from '../../village/house-builder';
import { localToWorld } from '../../village/kit';
import { box, type Buckets } from '../../village/pieces';
import { tintFor } from '../../village/veranda-house';
import type { FacadeFace } from '../../village/facade-colours';
import { mixHex } from '../silhouette';
import type { BuildingSpec } from './buildings';

type RoofFace = FacadeFace & { surface: 'tile' | 'straw' | 'wall' };

const EAVE = 0.45;
const FASCIA = 0xffe6c6;
const RIDGE_HEIGHT = 0.13;
const STRAW_LIP = 0.043;

/** Anchorage's broad gables, hipped roofs and thatch caps, also used in the mirror. */
export function townRoof(spec: BuildingSpec, house: HouseSpec, baseY: number) {
  const { w, d } = house.footprint;
  const hip = spec.roof !== 'gable';
  const turn = hip && d > w ? Math.PI / 2 : 0;
  const length = turn ? d : w;
  const span = turn ? w : d;
  const a = length / 2 + EAVE;
  const b = span / 2 + EAVE;
  const y = baseY + house.storeys * HOUSE_STOREY_HEIGHT + 0.08;
  const rise = b * (spec.roof === 'thatch' ? 0.48 : hip ? 0.6 : 0.54);
  const ridge = y + rise;
  const tip = hip ? Math.max(0, a - b * 0.85) : a;
  const yaw = spec.rot + turn;
  const p = (x: number, yy: number, z: number): [number, number, number] => {
    const world = localToWorld(spec.x, spec.z, yaw, x, z);
    return [world.x, yy, world.z];
  };
  const west = p(-tip, ridge, 0);
  const east = p(tip, ridge, 0);
  const eaves = [p(-a, y, -b), p(a, y, -b), p(a, y, b), p(-a, y, b)] as const;
  const [nw, ne, se, sw] = eaves;
  const inside = p(0, y - 0.2, 0);
  const faces: RoofFace[] = [];
  const surface = spec.roof === 'thatch' ? 'straw' : 'tile';
  const slope = (pts: RoofFace['pts'], color: number) => faces.push({ pts, color, surface, inside });
  slope([ne, nw, west, east], spec.roofColour);
  slope([sw, se, east, west], mixHex(spec.roofColour, 0x4c3b2e, 0.07));
  if (hip) {
    slope([nw, sw, west], mixHex(spec.roofColour, 0xd7b08a, 0.09));
    slope([se, ne, east], spec.roofColour);
  } else {
    const wall = (pts: RoofFace['pts']) => faces.push({ pts, color: spec.colour, surface: 'wall', inside });
    const foot = y - 0.15;
    const half = length / 2 + 0.055;
    const wallSpan = span / 2 + 0.09;
    const shoulder = ridge - (rise * wallSpan) / b;
    const end = (x: number, z: number) => {
      wall([p(x, foot, z), p(x, foot, -z), p(x, shoulder, -z), p(x, shoulder, z)]);
      wall([p(x, shoulder, z), p(x, shoulder, -z), p(x, ridge, 0)]);
    };
    end(-half, -wallSpan);
    end(half, wallSpan);
  }
  return {
    faces,
    y,
    ridge,
    yaw,
    a,
    b,
    ridgeLength: tip * 2,
    perches: [p(-tip * 0.56, ridge + RIDGE_HEIGHT * 0.5, 0), p(tip * 0.56, ridge + RIDGE_HEIGHT * 0.5, 0)],
  };
}

export function addTownRoof(
  buckets: Buckets,
  spec: BuildingSpec,
  roof: ReturnType<typeof townRoof>,
  tile: 'roofTile' | 'plaster',
): Vector3[] {
  for (const { pts, color, surface } of roof.faces) {
    const mesh = new MeshBuilder('xz', 0.75);
    mesh.color(linearHex(color));
    const [a, b, c, d] = pts;
    if (!a || !b || !c) continue;
    const point = ([x, y, z]: [number, number, number]) => ({ x, y, z });
    if (surface === 'straw') {
      const end = d ?? c;
      const step = (u: number, v: number, inset: number) => {
        const x0 = a[0] + (b[0] - a[0]) * u;
        const z0 = a[2] + (b[2] - a[2]) * u;
        const x1 = end[0] + (c[0] - end[0]) * u;
        const z1 = end[2] + (c[2] - end[2]) * u;
        return { x: x0 + (x1 - x0) * v, y: a[1] + (c[1] - a[1]) * v - inset, z: z0 + (z1 - z0) * v };
      };
      // Each course runs up to the next, with a small step at the exposed straw ends.
      const courses = Math.round(Math.hypot(c[1] - a[1], roof.b) / 0.39);
      for (let i = 0; i < courses; i++) {
        const t = i / courses;
        const next = (i + 1) / courses;
        mesh.color(linearHex(mixHex(color, 0xe7c58c, i % 2 === 0 ? 0.53 : 0.4)));
        if (d || i < courses - 1)
          mesh.quad(step(0, t, 0), step(1, t, 0), step(1, next, STRAW_LIP), step(0, next, STRAW_LIP));
        else mesh.tri(step(0, t, 0), step(1, t, 0), step(1, next, STRAW_LIP));
        mesh.color(linearHex(mixHex(color, 0x6b502d, 0.28)));
        if (i > 0) mesh.quad(step(0, t, STRAW_LIP), step(1, t, STRAW_LIP), step(1, t, 0), step(0, t, 0));
      }
    } else if (d) mesh.quad(point(a), point(b), point(c), point(d));
    else mesh.tri(point(a), point(b), point(c));
    const geometry = mesh.geometry();
    if (surface === 'wall') {
      worldUv(geometry, 0.65);
      const colours = geometry.getAttribute('color');
      const [r, g, b] = tintFor('plaster', color);
      for (let i = 0; i < colours.count; i++) colours.setXYZ(i, r, g, b);
    } else if (surface === 'tile') {
      const dx = b[0] - a[0];
      const dz = b[2] - a[2];
      const length = Math.hypot(dx, dz);
      const uc = dx / length;
      const us = dz / length;
      const rise = c[1] - a[1];
      const run = Math.abs((c[0] - a[0]) * us - (c[2] - a[2]) * uc);
      const slope = Math.hypot(run, rise);
      const uv = geometry.getAttribute('uv');
      for (let i = 0; i < pts.length; i++) {
        const [x, y, z] = pts[i]!;
        uv.setXY(i, ((x - a[0]) * uc + (z - a[2]) * us) * 0.8, ((y - a[1]) / rise) * slope * 0.75);
      }
    }
    buckets[surface === 'tile' ? tile : surface === 'straw' ? 'rope' : 'plaster'].push(geometry);
  }
  // The boxed soffit closes the eaves and leaves a warm, bright edge under the roof.
  const soffit = box(
    buckets,
    'plaster',
    spec.x,
    roof.y - 0.067,
    spec.z,
    roof.a * 2,
    0.16,
    roof.b * 2,
    roof.yaw,
    FASCIA,
  );
  worldUv(soffit, 0.65);
  const colors = soffit.getAttribute('color');
  const [r, g, b] = tintFor('plaster', FASCIA);
  for (let i = 0; i < colors.count; i++) colors.setXYZ(i, r, g, b);
  const straw = spec.roof === 'thatch';
  const ridge = box(
    buckets,
    straw ? 'rope' : tile,
    spec.x,
    roof.ridge,
    spec.z,
    roof.ridgeLength,
    RIDGE_HEIGHT,
    straw ? 0.24 : 0.18,
    roof.yaw,
    mixHex(spec.roofColour, straw ? 0xd7b67c : 0x744431, 0.35),
  );
  worldUv(ridge, 0.8);
  return roof.perches.map(([x, y, z]) => new Vector3(x, y, z));
}
