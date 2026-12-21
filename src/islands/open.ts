import {
  COURSE,
  courseIsland,
  onCourseSelected,
  routeVoyage,
  type CourseIslandMeta,
} from '../course/catalog';
import { ISLAND_LIST, ISLAND_REGISTRY, isIslandId, type IslandId } from './registry';

/** Story gates for built-ins and sessions without a save; bundled voyages use the live Seal list. */
const held = new Set<string>();
let voyageSeals: readonly string[] | undefined;
const previous = new Map<string, CourseIslandMeta | null>();

/** Built-in voyages use the registry's gates. A bundled lesson route can reorder or omit any port. */
export let VOYAGE = ISLAND_LIST;
onCourseSelected((course) => {
  held.clear();
  voyageSeals = undefined;
  previous.clear();
  course.islands.forEach((port, i) => previous.set(port.island, course.islands[i - 1] ?? null));
  VOYAGE = routeVoyage(course)
    ? course.islands.flatMap(({ island }) => (isIslandId(island) ? [ISLAND_REGISTRY[island]] : []))
    : ISLAND_LIST;
});

/** The title chart has only the save's Seals; during play the session reports them below. */
export function routeOpen(id: string, seals = voyageSeals): boolean {
  const before = previous.get(id);
  if (!before) return before === null;
  return seals ? !!before.seal && seals.includes(before.seal) : held.has(before.island);
}

/** Follow the latest unlocked lesson, even when sailing again from an earlier port. */
export function routeDestination(): IslandId {
  for (let i = VOYAGE.length - 1; i > 0; i--) {
    const id = VOYAGE[i]!.id;
    if (routeOpen(id)) return id;
  }
  return VOYAGE[0]!.id;
}

/** The sailing instruction is only shown once the next port in this voyage is open. */
export function nextPortOpen(id: IslandId): boolean {
  const index = VOYAGE.findIndex((e) => e.id === id);
  const next = index < 0 ? undefined : VOYAGE[index + 1];
  return !!next && islandOpen(next.id);
}

/**
 * Built-ins always open home and use the registry gates (or dev overrides) elsewhere.
 * A bundled course opens its first port, then each port on the previous Seal, even in dev.
 */
export function islandOpen(id: IslandId): boolean {
  if (routeVoyage()) return routeOpen(id);
  const gate = ISLAND_REGISTRY[id].open;
  if (!gate) return true;
  if (!courseIsland(id, COURSE)) return false;
  if (import.meta.env.DEV) return true;
  if (gate.after && held.has(gate.after.island)) return true;
  return (
    typeof location !== 'undefined' && new URLSearchParams(location.search).has(ISLAND_REGISTRY[id].flag)
  );
}

/**
 * The session reports the story conditions that open islands, on load and after every quest change
 * (`holds` asks the island's story, src/game/story.ts).
 */
export function noteIslandStory(
  holds: (island: IslandId, condition: 'sealed') => boolean,
  seals?: readonly string[],
): void {
  held.clear();
  voyageSeals = seals;
  if (routeVoyage() && seals) return;
  for (const { island } of COURSE.islands) {
    if (isIslandId(island) && holds(island, 'sealed')) held.add(island);
  }
}
