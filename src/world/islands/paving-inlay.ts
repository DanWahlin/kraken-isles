import { paint } from '../village/kit';
import { stoneUv, type Buckets } from '../village/pieces';
import { flatTriangles } from './plate-geometry';

/** A stone inlay set into an existing paved court. All facets share one plane and only meet at edges. */
export function pavingInlay(
  b: Buckets,
  centre: { x: number; y: number; z: number },
  radius: number,
  points: number,
  colours: readonly [number, number, number],
  yaw = 0,
): void {
  const [light, dark, border] = [flatTriangles(), flatTriangles(), flatTriangles()] as const;
  const angle = (Math.PI * 2) / points;
  const at = (i: number, r: number) =>
    [
      centre.x + Math.cos(i * angle + yaw) * radius * r,
      centre.y + 0.018,
      centre.z - Math.sin(i * angle + yaw) * radius * r,
    ] as const;
  const middle = at(0, 0);
  for (let i = 0; i < points; i++) {
    const tip = at(i, i % 2 ? 0.61 : 0.88);
    light.tri(middle, at(i - 0.5, 0.27), tip, 0, 1, 0);
    dark.tri(middle, tip, at(i + 0.5, 0.27), 0, 1, 0);
    for (const k of [i, i + 0.5])
      border.quad(at(k, 0.93), at(k, 1), at(k + 0.5, 1), at(k + 0.5, 0.93), 0, 1, 0);
  }
  for (const [i, f] of [light, dark, border].entries()) {
    const g = f.geometry();
    stoneUv(g, 2.2);
    paint(g, colours[i]!);
    b.paving.push(g);
  }
}
