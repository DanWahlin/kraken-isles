import { createMeridianWaterMesh } from '../meridian-water-mesh';
import { SQUARE, toWorld, WATER } from './layout';
import { SQUARE_PROPS } from './town';
import { sunspireHeight, sunspireWater } from './height';

/**
 * Sunspire's fresh water as one static mesh in the shared flowing-water material (no new program):
 * the cistern, the run to the lip, the oasis pool and the falaj as natural water over the drawn
 * ground (`ground`: the tier's own height field), the Weeping Wall in the falling-water look.
 */
export function createSunspireWaterMesh(ground: (x: number, z: number) => number = sunspireHeight) {
  const foot = toWorld(WATER.pool.u + 6, WATER.pool.v + 3);
  let start = 0;
  const water = createMeridianWaterMesh(sunspireWater(), {
    name: 'sunspire fresh water',
    maxQuads: 2000,
    // Append the basin jets to the stream draw. The Seal uncovers the tail of the index buffer.
    extra(strips) {
      start = strips.count;
      const f = SQUARE_PROPS.fountain;
      const centre = toWorld(f.u, f.v);
      const floor = SQUARE.y + 0.03;
      const level = floor + 0.7;
      const middle = [centre.x, level, centre.z];
      const rim = (a: number) => [centre.x + Math.cos(a) * 1.31, level, centre.z + Math.sin(a) * 1.31];
      for (let i = 0; i < 8; i++) {
        const dx = Math.cos((i * Math.PI) / 4);
        const dz = Math.sin((i * Math.PI) / 4);
        strips.quad(
          middle,
          middle,
          rim((i * Math.PI) / 4),
          rim(((i + 1) * Math.PI) / 4),
          0,
          1.31,
          { fill: 1, speed: 0.35, kind: 1 },
          0.5,
          0.5,
        );
        const edge = (t: number, side: number) => {
          const radius = 0.5 + 0.51 * t;
          const across = side * (0.11 - t * 0.04);
          return [
            centre.x + dx * radius - dz * across,
            floor + 1.58 - 0.93 * t * t,
            centre.z + dz * radius + dx * across,
          ];
        };
        for (let j = 0; j < 4; j++) {
          const a = j / 4,
            b = (j + 1) / 4;
          strips.quad(
            edge(a, -1),
            edge(a, 1),
            edge(b, -1),
            edge(b, 1),
            a,
            b,
            { fill: 1, speed: 1.25, foam: 0.12, kind: 0 },
            0.22,
            0.78,
          );
        }
      }
    },
    natural: {
      ground,
      // Where the Weeping Wall lands in the pool.
      plunges: [{ x: foot.x, z: foot.z, r: 6 }],
    },
  });
  const fountain = (on: boolean) => water.mesh.geometry.setDrawRange(0, (on ? water.count : start) * 6);
  fountain(false);
  return { water, fountain };
}
