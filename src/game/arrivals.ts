import { ISLAND_LIST, type IslandId } from '../islands/registry';
import type { IslandArrival } from '../islands/arrival';
import { tallness, type CameraShot } from './follow-camera';
import type { FlyKey } from './flyover';
import { lerp } from '../util/math';

export type { IslandId };
export type { IslandArrival };

/** The flight to fly: the island's own, or its shorter one after the opening's chart dive. */
export function arrivalFlight(arrival: IslandArrival, fromChart: boolean): IslandArrival {
  return fromChart && arrival.fromChart ? { ...arrival, ...arrival.fromChart } : arrival;
}

/** Every island's first-landfall flyover (each island's entry in src/islands/), by id. */
export const ARRIVALS: Readonly<Record<IslandId, IslandArrival>> = Object.fromEntries(
  ISLAND_LIST.map((e) => [e.id, e.arrival]),
) as Record<IslandId, IslandArrival>;

/** Behind the captain on a tall screen, and off to one side (m): both he and the landmark fit. */
const TALL_BACK = 8.5;
const TALL_SIDE = 1.5;

/**
 * The island's landing shot for a captain at (x, z): on a tall screen the eye moves in behind him, on
 * the side it was, so he isn't off the edge of the picture. Null for an island without one.
 */
export function landingShotFor(
  arrival: IslandArrival,
  captain: { x: number; z: number },
  aspect: number,
): CameraShot | null {
  const l = arrival.landingShot;
  const tall = tallness(aspect);
  if (!l || !tall) return l ?? null;
  const far = Math.hypot(l.tx - captain.x, l.tz - captain.z) || 1;
  const dx = (l.tx - captain.x) / far;
  const dz = (l.tz - captain.z) / far;
  const side = Math.sign((l.x - captain.x) * dz - (l.z - captain.z) * dx) * TALL_SIDE;
  return {
    ...l,
    x: lerp(l.x, captain.x - dx * TALL_BACK + dz * side, tall),
    z: lerp(l.z, captain.z - dz * TALL_BACK - dx * side, tall),
  };
}

/** A key as a screen of this shape sees it (its `tall` subject on a tall one). */
function keyFor(k: FlyKey, tall: number): FlyKey {
  if (!k.tall || !tall) return k;
  return {
    ...k,
    tx: lerp(k.tx, k.tall.tx, tall),
    ty: lerp(k.ty, k.tall.ty, tall),
    tz: lerp(k.tz, k.tall.tz, tall),
  };
}

/**
 * The whole flight: the island's keys, then down to `rest` (where the follow camera sits), so control
 * hands over without a bump. An island with a landing shot (`landing`, from `landingShotFor`) goes by
 * it; when the welcome opens on that shot (`holdsLanding`: its landing line), the flight ends there
 * and the welcome holds it.
 */
export function arrivalKeys(
  arrival: IslandArrival,
  rest: CameraShot,
  o: { landing: CameraShot | null; holdsLanding: boolean; aspect: number },
): FlyKey[] {
  const tall = tallness(o.aspect);
  const keys = arrival.keys.map((k) => keyFor(k, tall));
  if (o.landing && o.holdsLanding) return [...keys, { ...o.landing, pace: 0.28 }];
  if (o.landing) keys.push({ ...o.landing, pace: 0.3 });
  return [...keys, { ...rest, pace: 0.28 }];
}
