import { MERIDIAN } from '../world/islands/meridian-layout';
import { MERIDIAN_FLORA_PALETTE } from '../world/islands/meridian-flora-palette';
import { MERIDIAN_STARFISH } from '../world/islands/meridian-starfish';
import { meridianTerrainRegions } from '../world/islands/meridian-terrain-regions';
import { arrivalCard, type IslandArrival } from './arrival';
import type { IslandEntry } from './types';

/**
 * Port Meridian: in from the south-west over open water with the town and the citadel ahead, up past the
 * lighthouse and over the walled harbour, a slow arc before the citadel, then down over the bay to the
 * captain on the east arm, the town held in view.
 */
export const MERIDIAN_ARRIVAL: IslandArrival = {
  id: 'meridian',
  card: arrivalCard('meridian', 'Port Meridian'),
  label: 'arrival:meridian',
  keys: [
    // A slow glide in over the wide view while the title card's up, then up outside the lighthouse.
    { x: 550, y: 9, z: -500, tx: 735, ty: 26, tz: -800, pace: 0.5 },
    { x: 638, y: 24, z: -585, tx: 735, ty: 26, tz: -810, pace: 1.1 },
    { x: 668, y: 40, z: -668, tx: 740, ty: 28, tz: -830, pace: 0.8 },
    // Over the harbour, a slow arc before the citadel, and down to the berth.
    { x: 700, y: 58, z: -738, tx: 806, ty: 42, tz: -792, pace: 0.75 },
    { x: 748, y: 72, z: -742, tx: 816, ty: 44, tz: -790, pace: 0.55 },
    { x: 784, y: 66, z: -706, tx: 792, ty: 38, tz: -800, pace: 0.55 },
    { x: 790, y: 40, z: -668, tx: 740, ty: 20, tz: -800, pace: 0.75 },
    { x: 772, y: 17, z: -668, tx: 735, ty: 14, tz: -800, pace: 0.6 },
    { x: 760.5, y: 7.4, z: -691, tx: 728, ty: 10, tz: -800, pace: 0.3 },
  ],
  seconds: 22,
  // The chart label comes up over the wide opening (the whole harbour, the town and the citadel
  // behind) and, in its corner, stays to be read while the camera drops past the lighthouse.
  cardAt: 0.6,
  cardFor: 6.4,
};

/**
 * Port Meridian (Chapter 01), streamed in when something needs it and freed once you've left
 * (world/islands/meridian-stream.ts). Its north-east cliffs are ~700 m off Thousand-Bough's mooring
 * (1 005 by `footprintDistance`): `unload` stays under that, so it's freed while you're there.
 */
export const MERIDIAN_ISLAND: IslandEntry = {
  id: 'meridian',
  name: 'Port Meridian',
  sealPath: 'M5 34V14h7v6h3V9h10v11h3v-6h7v20H5ZM20 9V3l7 2-7 2M16 34v-5a4 4 0 0 1 8 0v5M20 15v3',
  flag: 'meridian',
  berthLabel: 'Port Meridian',
  dockLabel: 'Dock at Port Meridian',
  mooring: MERIDIAN.harbor.berth,
  // Up the harbour toward the plaza: the terraces, the clock tower and the citadel in one frame.
  landingHeading: -2.81,
  quay: MERIDIAN.harbor.landing,
  music: 'meridian',
  // Golden hour, the sun low in the south-west: it lights the town's face across the harbour.
  sky: { hours: 17.35, azimuth: -45 },
  arrival: MERIDIAN_ARRIVAL,
  contains: (x, z) =>
    x >= MERIDIAN.bounds.minX &&
    x <= MERIDIAN.bounds.maxX &&
    z >= MERIDIAN.bounds.minZ &&
    z <= MERIDIAN.bounds.maxZ,
  center: MERIDIAN.center,
  skyReach: { reach: 900, full: 400 },
  // Open in a course that teaches a chapter there: in the dev build and with `?meridian` while
  // it's being built.
  open: {},
  ranges: { load: 880, show: 760, unload: 950, detail: 620 },
  // `measureFootprint(meridianHeight, …)`, 32 bearings; a test keeps it in step. The swap is as far
  // off its north-east cliffs as off its town.
  footprint: {
    x: MERIDIAN.center.x,
    z: MERIDIAN.center.z,
    radii: [
      340, 328, 300, 280, 248, 236, 224, 212, 200, 192, 212, 288, 292, 304, 292, 320, 336, 332, 316, 280, 252,
      232, 236, 232, 268, 312, 328, 380, 440, 496, 496, 352,
    ],
  },
  starfish: MERIDIAN_STARFISH,
  courseBoard: {
    where:
      'Against the harbour wall at the back of the quay, between two palms, facing the water. You pass it walking from the east arm to the stair street, well clear of the plaza.',
    x: 723,
    y: 2.4,
    z: -768.6,
    rot: 0,
  },
  chartLabelDy: 98,
  chart: {
    cx: 915,
    cz: -893,
    scale: 1 / 3400,
    minX: 480,
    maxX: 1350,
    minZ: -1200,
    maxZ: -585,
    cell: 8,
    pack: 'meridian/terrain',
    terrain: () => import('../world/islands/meridian-chart').then((m) => m.MERIDIAN_CHART_TERRAIN),
  },
  // "Sunset Plains" by Yoiyami (OpenGameArt, CC0).
  theme: { title: 'Sunset Plains', by: 'Yoiyami', file: 'music_sunset_plains', lufs: -16.1 },
  terrainRegions: meridianTerrainRegions,
  floraPalette: MERIDIAN_FLORA_PALETTE,
  // The market's content is the core's (its stalls are on every island, SHARED_PUZZLES); its file
  // is needed in a course that uses Port Meridian.
  puzzles: {
    'crate-yard': 'classify',
    'three-helms': 'choose-tool',
    'lost-letters': 'classify',
    market: 'budget',
  },
  // Gilda's stall on the plaza runs the pack's `market` puzzle, with her own lines.
  market: { puzzle: 'market', keeper: { npc: 'gilda', name: 'Gilda' }, lines: 'gilda' },
  stream: {
    // A course that doesn't use it leaves its silhouette: coming near doesn't stream it in.
    nearLoads: 'in-course',
    reflected: true,
    courseData: 'chapter-part',
    // Its shallows are on the home ocean tile.
    depthTile: false,
  },
  code: () => import('../game/meridian-island').then((m) => m.MERIDIAN_CODE),
};
