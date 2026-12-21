import { COURSE, courseIsland, onCourseSelected, routeVoyage, type CourseMeta } from '../../course/catalog';
import type { ChartIsland } from '../bridge';

/** The archipelago chart's drawing size (SVG units). Island x/y are fractions of it. */
export const ARCH_W = 1000;
export const ARCH_H = 700;

const at = (x: number, y: number) => ({ x: x / ARCH_W, y: y / ARCH_H });

/** The game's part of an island on the chart: its name, place, look and starting status. */
type ChartPlace = Omit<ChartIsland, 'chapter' | 'minutes' | 'seal' | 'topics' | 'status'>;

/** The Kraken Isles, in voyage order (each one teaches a chapter of the course). */
export const PLACES: readonly ChartPlace[] = [
  {
    id: 'anchorage',
    name: 'Anchorage Cay',
    ...at(150, 505),
    blurb: 'A tropical crescent with a turquoise lagoon and a little point lighthouse.',
  },
  {
    id: 'meridian',
    name: 'Port Meridian',
    ...at(290, 300),
    blurb: 'Terracotta terraces and harbour walls beneath a hilltop citadel.',
  },
  {
    id: 'thousand-bough',
    name: 'Thousand-Bough Isle',
    ...at(490, 165),
    blurb: 'Misty jungle, waterfalls, and a treehouse village on one great banyan.',
  },
  {
    id: 'keelhaven',
    name: 'Keelhaven',
    ...at(720, 150),
    blurb: 'A weathered old pirate town with a shipyard, drydock, and canal locks.',
  },
  {
    id: 'guildcrest',
    name: 'Guildcrest',
    ...at(870, 330),
    blurb: 'Pine highlands, windmills, stone guildhalls, and a scriptorium abbey.',
  },
  {
    id: 'sunspire',
    name: 'Sunspire Sands',
    ...at(810, 520),
    blurb: 'Desert mesas, saguaro, an oasis bazaar, and heliograph towers.',
  },
  {
    id: 'inkwell',
    name: 'Inkwell Bluffs',
    ...at(590, 555),
    blurb: 'Whitewashed cliffs, bougainvillea, and the cartographers’ great chart table.',
  },
  {
    id: 'tidewheel',
    name: 'Tidewheel Caldera',
    ...at(370, 500),
    blurb: 'Black sand, hot springs, and a clockwork lighthouse beside a tide mill.',
  },
];

/**
 * The chart's islands: the game's places with the course's part (the pack's `course.json` →
 * `islands`): the chapter each one teaches, its topics (the chapter's learning objectives), the
 * course's estimated minutes, and the Seal. Only built-in courses show uncharted islands.
 */
export function archipelagoFor(course: CourseMeta): readonly ChartIsland[] {
  const places = routeVoyage(course)
    ? course.islands.flatMap(({ island }) => PLACES.filter((p) => p.id === island))
    : PLACES;
  return places.map((p, index) => {
    const c = courseIsland(p.id, course);
    return {
      ...p,
      blurb: index === 0 ? `${p.blurb} Your voyage begins here.` : p.blurb,
      status: index === 0 ? 'current' : 'locked',
      chapter: c?.label ?? '',
      minutes: c?.minutes ?? 0,
      ...(c?.seal ? { seal: c.seal } : {}),
      topics: c?.topics ?? [],
    };
  });
}

/** The current course's chart (a live binding: it follows the course picker). */
export let ARCHIPELAGO: readonly ChartIsland[] = archipelagoFor(COURSE);
onCourseSelected((c) => {
  ARCHIPELAGO = archipelagoFor(c);
});

/** "00 · Setup" → { num: '00', title: 'Setup' }. */
export function chapterParts(chapter: string): { num: string; title: string } {
  const [num, ...rest] = chapter.split('·');
  return { num: (num ?? '').trim(), title: rest.join('·').trim() };
}
