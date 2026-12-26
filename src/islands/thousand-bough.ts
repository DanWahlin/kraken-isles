import { THOUSAND_BOUGH, insideThousandBough } from '../world/islands/thousand-bough/layout';
import { THOUSAND_BOUGH_FLORA_PALETTE } from '../world/islands/thousand-bough/flora-palette';
import { THOUSAND_BOUGH_STARFISH } from '../world/islands/thousand-bough/starfish';
import { thousandBoughTerrainRegions } from '../world/islands/thousand-bough/terrain-regions';
import { arrivalCard, type IslandArrival } from './arrival';
import type { IslandEntry } from './types';

const TB = THOUSAND_BOUGH;

/** On a tall screen the arc holds the tree: Great Falls beside it doesn't fit. */
const TREE = { tx: TB.tree.x, ty: 52, tz: TB.tree.z };

/**
 * Thousand-Bough Isle (spec §9.5): the whole island from the south-west with the banyan in the
 * ridge's saddle, into the cove mouth over the ship, up over the jungle to the great tree, a slow arc
 * outside its crown that brings Great Falls in beside it, and back down over the palms to the captain
 * on the wharf, with the tree held in view.
 */
export const THOUSAND_BOUGH_ARRIVAL: IslandArrival = {
  id: 'thousand-bough',
  card: arrivalCard('thousand-bough', 'Thousand-Bough Isle'),
  label: 'arrival:thousand-bough',
  keys: [
    { x: 1700, y: 12, z: -1020, tx: 2010, ty: 48, tz: -1560, pace: 0.5 },
    { x: 1838, y: 20, z: -1190, tx: 2000, ty: 42, tz: -1560, pace: 1.05 },
    { x: 1890, y: 40, z: -1320, tx: 2010, ty: 50, tz: -1560, pace: 0.9 },
    { x: 1930, y: 62, z: -1440, tx: 2020, ty: 58, tz: -1570, pace: 0.75 },
    { x: 1998, y: 77, z: -1474, tx: 2034, ty: 57, tz: -1588, pace: 0.6, tall: TREE },
    { x: 2064, y: 78, z: -1470, tx: 2072, ty: 52, tz: -1606, pace: 0.5, tall: TREE },
    { x: 2092, y: 72, z: -1432, tx: 2072, ty: 49, tz: -1602, pace: 0.55, tall: TREE },
    { x: 2066, y: 64, z: -1392, tx: 2040, ty: 50, tz: -1590, pace: 0.75, tall: TREE },
    { x: 2006, y: 44, z: -1334, tx: 2012, ty: 48, tz: -1560, pace: 0.8 },
    { x: 1955, y: 17, z: -1338, tx: 1996, ty: 40, tz: -1540, pace: 0.6 },
  ],
  landingShot: TB.harbor.landingShot,
  seconds: 28,
  cardAt: 0.6,
  // The chart label unrolls (1.1 s) and has more to read than a title: long enough to read it twice.
  cardFor: 6.4,
};

/**
 * Thousand-Bough Isle (Chapter 02), streamed in like Port Meridian when something needs it
 * (world/islands/thousand-bough/stream.ts).
 */
export const THOUSAND_BOUGH_ISLAND: IslandEntry = {
  id: 'thousand-bough',
  name: 'Thousand-Bough Isle',
  sealPath:
    'M4 19a7 7 0 0 1 7-10 10 10 0 0 1 18 0 7 7 0 0 1 7 10ZM9 19v7m22-7v7M14 19l4 6-2 7-5 3h18l-5-3-2-7 4-6M20 19v-7',
  flag: 'thousandbough',
  berthLabel: 'Thousand-Bough Isle',
  dockLabel: 'Dock at the Root Wharf',
  mooring: TB.harbor.berth,
  departure: TB.harbor.departure,
  // Up the Fern Walk to the great banyan: the wharf, the little sister tree and the trunk in one frame.
  landingHeading: TB.harbor.landing.heading,
  quay: TB.harbor.landing,
  music: 'thousand-bough',
  // Late golden hour going to dusk: the sun 6° up in the WNW (bearing 290°), side-lighting the decks
  // from the wharf while the valley sits in blue-green shade.
  sky: { hours: 17.77, azimuth: 13.5 },
  // The valley's mist: a thicker, cooler haze over the island.
  mood: TB.mood,
  arrival: THOUSAND_BOUGH_ARRIVAL,
  contains: insideThousandBough,
  center: TB.center,
  // Wider than Meridian's: on the passage from Meridian the light turns toward dusk half way across.
  skyReach: TB.skyReach,
  // Open in a course that teaches a chapter there: in the dev build, with `?thousandbough`, or once
  // the captain holds the Seal of Meridian (Chapter 01 done).
  open: { after: { island: 'meridian', condition: 'sealed' } },
  ranges: { load: 1100, show: 900, unload: 1350, detail: 640 },
  // Its outline (as Meridian's): its ranges go by `footprintDistance`.
  footprint: {
    x: TB.center.x,
    z: TB.center.z,
    radii: [
      320, 324, 336, 324, 320, 268, 260, 260, 256, 256, 252, 148, 308, 328, 332, 328, 336, 348, 352, 384, 400,
      368, 340, 324, 316, 312, 324, 348, 344, 332, 336, 344,
    ],
  },
  starfish: THOUSAND_BOUGH_STARFISH,
  courseBoard: {
    where:
      "Bough Landing's east side, north of Lani's market booth, facing back up the wharf: you see it as you walk ashore, before the Fern Walk.",
    x: 1955.6,
    y: 2.6,
    z: -1436.2,
    rot: -1.0,
  },
  chartLabelDy: -82,
  chart: {
    cx: 2050,
    cz: -1510,
    // A little smaller than true to its neighbours, so its outline stays clear of Port Meridian's.
    scale: 1 / 6000,
    minX: 1690,
    maxX: 2410,
    minZ: -1840,
    maxZ: -1180,
    cell: 8,
    pack: 'thousand-bough/terrain',
    terrain: () =>
      import('../world/islands/thousand-bough/chart').then((m) => m.THOUSAND_BOUGH_CHART_TERRAIN),
  },
  // "Misty Jungle Dusk", made for Thousand-Bough Isle by Dan with Suno.
  theme: {
    title: 'Misty Jungle Dusk',
    by: 'Dan Wahlin, with Suno',
    file: 'music_thousand_boughs',
    lufs: -15.5,
  },
  terrainRegions: thousandBoughTerrainRegions,
  floraPalette: THOUSAND_BOUGH_FLORA_PALETTE,
  puzzles: {
    'channel-routing': 'route',
    workspaces: 'match',
    'flag-hoist': 'classify',
    'practice-session': 'rounds',
  },
  market: { keeper: { npc: 'lani', name: 'Lani' }, lines: 'keepers' },
  stream: {
    nearLoads: 'always',
    courseData: 'chapter-part',
    // Its own ocean floor tile: its turquoise shallows are outside the home tile.
    depthTile: true,
    // The harbour mirror only draws round Anchorage's harbour, a long way from Thousand-Bough.
    reflected: false,
  },
  code: () => import('../game/thousand-bough-island').then((m) => m.THOUSAND_BOUGH_CODE),
};
