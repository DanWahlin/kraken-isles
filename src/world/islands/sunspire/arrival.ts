import { toWorld } from './layout';

/** A flyover key in the island frame: the camera at (u, y, v), looking at (tu, ty, tv). */
function key(u: number, y: number, v: number, tu: number, ty: number, tv: number, pace: number) {
  const p = toWorld(u, v);
  const t = toWorld(tu, tv);
  return { x: p.x, y, z: p.z, tx: t.x, ty, tz: t.z, pace };
}

/**
 * Sunspire's arrival flyover keys (spec §2.1, H1): in low toward the cove's mouth with the town, both tables,
 * the Sunspire and Red Butte ahead (the card holds here), past the ship and up over the bazaar, a slow arc
 * before the Sunspire, then back down to the quay with it held in view. Plain data: the registry entry's
 * `SUNSPIRE_ARRIVAL` takes these with its card.
 */
export const SUNSPIRE_ARRIVAL_KEYS = [
  key(-720, 24, -70, 60, 50, 60, 0.55),
  key(-400, 26, -70, -20, 30, 30, 1),
  key(-215, 40, -66, 0, 26, 0, 0.95),
  key(-60, 60, -50, 90, 50, 40, 0.8),
  key(60, 90, 6, 198, 84, 96, 0.65),
  key(50, 96, 70, 198, 88, 96, 0.55),
  key(-50, 70, 96, 198, 84, 96, 0.8),
  key(-140, 38, 76, 120, 56, 80, 0.8),
  key(-206, 19, 33, 60, 42, 70, 0.6),
] as const;
