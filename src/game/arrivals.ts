import { ISLAND_LIST, type IslandId } from '../islands/registry';
import type { IslandArrival } from '../islands/arrival';
import type { CameraShot } from './follow-camera';
import type { FlyKey } from './flyover';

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

/**
 * The whole flight: the island's keys, then down to `rest` (where the follow camera sits), so control
 * hands over without a bump. An island with a landing shot goes by it; when the welcome opens on that
 * shot (`holdsLanding`: its landing line), the flight ends there and the welcome holds it.
 */
export function arrivalKeys(arrival: IslandArrival, rest: CameraShot, holdsLanding = false): FlyKey[] {
  const l = arrival.landingShot;
  if (l && holdsLanding) return [...arrival.keys, { ...l, pace: 0.28 }];
  if (l) return [...arrival.keys, { ...l, pace: 0.3 }, { ...rest, pace: 0.28 }];
  return [...arrival.keys, { ...rest, pace: 0.28 }];
}
