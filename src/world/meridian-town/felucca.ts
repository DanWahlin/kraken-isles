import { localToWorld } from '../village/kit';
import { addTube, FaceBuilder, type Buckets } from './plaza-kit';

/** Moored fishing craft, built into the quay's chunks. The little tenders have no rig. */
export function addFelucca(b: Buckets, x: number, z: number, yaw: number, scale: number): void {
  const at = (u: number, y: number, v: number) => ({
    ...localToWorld(x, z, yaw, u * scale, v * scale),
    y: y * scale,
  });
  const stripe = x % 3 < 1 ? 0xd66537 : 0x278b95;
  const planks = new FaceBuilder();
  const trim = new FaceBuilder();
  // Stations along the keel: distance, half-beam and height of the gunwale.
  const frames = [
    [-3.4, 0.56, 0.94],
    [-2, 1.03, 0.78],
    [0, 1.2, 0.72],
    [1.8, 0.96, 0.8],
    [2.9, 0.51, 1.02],
    [3.6, 0.05, 1.3],
  ] as const;
  const sections = frames.map(([v, w, h]) => {
    const edge = (side: number) =>
      [
        at(side * w * 0.58, -0.48, v * 0.9),
        at(side * w * 0.95, h - 0.23, v * 0.98),
        at(side * w, h, v),
      ] as const;
    return { left: edge(-1), right: edge(1) };
  });
  type Edge = (typeof sections)[number]['left'];
  const panel = (a: Edge, c: Edge) => {
    planks.quad(a[0], a[1], c[1], c[0], [0, 0], [0, 0.4], [1, 0.4], [1, 0]);
    trim.quad(a[1], a[2], c[2], c[1], [0, 0], [0, 1], [1, 1], [1, 0]);
  };
  for (let i = 1; i < sections.length; i++) {
    const a = sections[i - 1]!;
    const c = sections[i]!;
    panel(a.right, c.right);
    panel(c.left, a.left);
    planks.quad(a.left[2], c.left[2], c.right[2], a.right[2], [0, 0], [0, 1], [1, 1], [1, 0]);
  }
  panel(sections[0]!.left, sections[0]!.right);
  const bow = sections[sections.length - 1]!;
  panel(bow.right, bow.left);
  b.wood.push(planks.build(0xc89054));
  b.cloth.push(trim.build(stripe));
  if (scale < 0.6) return;

  // The diagonal yard crosses the mast. A reefed sail leaves the quay visible behind it.
  const tack = at(0, 1.35, -2.5);
  const peak = at(0, 6.15, 2.5);
  const clew = at(0.2, scale > 0.8 ? 1.35 : 2.9, 2.15);
  addTube(b, 'wood', 0.075 * scale, at(0, 0.66, 0), at(0, 4.5, 0), 0x926136);
  addTube(b, 'wood', 0.055 * scale, tack, peak, 0x926136);
  const seam = at(0, 2.55, -1.25);
  b.cloth.push(new FaceBuilder().tri(tack, seam, clew, [0, 0], [0, 1], [1, 0]).build(stripe));
  b.cloth.push(new FaceBuilder().tri(seam, peak, clew, [0, 0], [0, 1], [1, 0]).build(0xffebbc));
}
