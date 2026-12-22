import { gridSurface, type Buckets } from './pieces';

/** A two-colour forked flag, cut and folded in the town's existing cloth batch. */
export function signalFlag(
  b: Buckets,
  hoist: { x: number; y: number; z: number },
  yaw: number,
  length: number,
  colours: readonly [number, number],
): void {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const row = (v: number) => {
    const points = [];
    // Keep the penultimate fold inboard of the notch so the cloth never doubles back.
    for (const t of [0, 0.15, 0.3, 0.45, 0.6, 0.75, 1]) {
      const along = length * (t === 1 && v === 0 ? 0.78 : t);
      const fold = length * 0.09 * Math.sin(t * 7);
      points.push({
        x: hoist.x + c * along + s * fold,
        y: hoist.y + length * (v * 0.27 - t * 0.12 + Math.sin(t * 5) * 0.04),
        z: hoist.z - s * along + c * fold,
      });
    }
    return points;
  };
  const seam = row(0);
  gridSurface(b, 'cloth', [...row(1), ...seam], 2, seam.length, colours[0]);
  gridSurface(b, 'cloth', [...seam, ...row(-1)], 2, seam.length, colours[1]);
}
