import { toWorld } from './layout';

/** A flyover key in the island frame: the camera at (u, y, v), looking at (tu, ty, tv). */
function key(u: number, y: number, v: number, tu: number, ty: number, tv: number, pace: number) {
  const p = toWorld(u, v);
  const t = toWorld(tu, tv);
  return { x: p.x, y, z: p.z, tx: t.x, ty, tz: t.z, pace };
}

/**
 * Inkwell's arrival flyover keys (spec §2.1, H1): in low toward the cove's mouth with the white town and the
 * cliff ahead (the card holds here), past the ship and up over the terraces and the Plaza, a slow arc before
 * the Dome, then back down to the quay with it held in view. Plain data: the registry entry's
 * `INKWELL_ARRIVAL` takes these with its card.
 */
export const INKWELL_ARRIVAL_KEYS = [
  key(-720, 24, -70, 40, 40, 100, 0.55),
  key(-400, 26, -60, -80, 26, 80, 1),
  key(-225, 42, -40, -80, 26, 90, 0.95),
  key(-110, 66, 66, -10, 40, 130, 0.8),
  key(-4, 82, 134, 226, 78, 94, 0.7),
  key(74, 88, 140, 226, 80, 94, 0.5),
  key(98, 88, 88, 226, 80, 94, 0.45),
  key(48, 80, 44, 226, 80, 94, 0.6),
  key(-60, 58, 34, 226, 76, 94, 0.85),
  key(-150, 32, 40, 100, 50, 100, 0.8),
  key(-206, 16, 35, 40, 36, 108, 0.6),
] as const;
