import { toWorld } from './layout';

/** A flyover key in the island frame: the camera at (u, y, v), looking at (tu, ty, tv). */
function key(u: number, y: number, v: number, tu: number, ty: number, tv: number, pace: number) {
  const p = toWorld(u, v);
  const t = toWorld(tu, tv);
  return { x: p.x, y, z: p.z, tx: t.x, ty, tz: t.z, pace };
}

/** On a tall screen the way in heads for the Lighthouse: the town beside it doesn't fit. */
const court = toWorld(-46, -14);
const LIGHTHOUSE_VIEW = { tx: court.x, ty: 52, tz: court.z };

/**
 * Tidewheel's arrival flyover keys (spec T3, T5): in low toward the breach with the ring's wall across the view
 * and the Lighthouse in the gap (the card holds here), through the breach and up over the bay, a slow arc
 * round the Lighthouse's clock, then down to the quay with it held in view. Plain data: the registry entry's
 * `TIDEWHEEL_ARRIVAL` takes these with its card.
 */
export const TIDEWHEEL_ARRIVAL_KEYS = [
  key(-790, 20, -44, -34, 56, -31, 0.5),
  key(-548, 17, -34, -60, 40, 0, 1),
  { ...key(-400, 26, -50, -110, 26, 50, 1), tall: LIGHTHOUSE_VIEW },
  { ...key(-240, 46, -62, -90, 30, 60, 0.85), tall: LIGHTHOUSE_VIEW },
  key(-140, 68, -50, -34, 64, -31, 0.65),
  key(-112, 76, 4, -34, 64, -31, 0.55),
  key(-140, 62, 52, -34, 62, -31, 0.65),
  key(-186, 32, 60, -34, 56, -26, 0.7),
  key(-207, 16, 36, -34, 46, -14, 0.6),
] as const;
