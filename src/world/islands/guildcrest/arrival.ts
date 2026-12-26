import { toWorld } from './layout';

/** A flyover key in the island frame: the camera at (u, y, v), looking at (tu, ty, tv). */
function key(u: number, y: number, v: number, tu: number, ty: number, tv: number, pace: number) {
  const p = toWorld(u, v);
  const t = toWorld(tu, tv);
  return { x: p.x, y, z: p.z, tx: t.x, ty, tz: t.z, pace };
}

/**
 * Guildcrest's arrival flyover keys (spec §10.5): in low toward the loch's mouth with the town, the tower and
 * the ben ahead (the card holds here), past the ship and up over the quay and the brae, a slow arc round the
 * abbey's bell tower, then back down to the quay with the tower held in view. Plain data: the registry entry's
 * `GUILDCREST_ARRIVAL` takes these with its card.
 */
export const GUILDCREST_ARRIVAL_KEYS = [
  key(-720, 24, -70, 20, 50, 90, 0.55),
  key(-400, 26, -66, -40, 30, 80, 1),
  key(-215, 42, -62, -20, 34, 100, 0.95),
  key(-70, 64, -14, 40, 52, 116, 0.8),
  key(6, 76, 22, 56, 58, 114, 0.55),
  key(-6, 76, 74, 56, 58, 114, 0.45),
  key(-62, 64, 88, 56, 56, 114, 0.65),
  key(-142, 38, 66, 56, 50, 112, 0.8),
  key(-206, 17, 35, -60, 32, 90, 0.6),
] as const;
