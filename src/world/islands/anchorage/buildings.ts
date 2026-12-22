/**
 * Anchorage Cay's village buildings (pure data, so the opening's chart miniature can stand them where
 * they really are without loading the village module).
 */
export type RoofType = 'gable' | 'hip' | 'thatch';

export interface BuildingSpec {
  id: string;
  x: number;
  z: number;
  w: number;
  d: number;
  rot: number;
  floors: 1 | 2 | 3;
  colour: number;
  shutterColour?: number;
  roof: RoofType;
  roofColour: number;
  stoneColour?: number;
  quay?: boolean;
  balcony?: boolean;
  awning?: number;
  sign?: number;
  anchor?: string;
}

const DEG = Math.PI / 180;

export const BUILDINGS: readonly BuildingSpec[] = [
  {
    id: 'harbourmaster',
    x: -94,
    z: -63.6,
    w: 9.2,
    d: 8.3,
    rot: -8 * DEG,
    floors: 2,
    // Whitewashed, with the lighthouse's red trim, so the harbour's own office reads as one family with it.
    colour: 0xfff7e8,
    roof: 'hip',
    roofColour: 0xa86648,
    stoneColour: 0xc3a37a,
    quay: true,
    balcony: true,
    sign: 0xd6b259,
    anchor: 'harbourmasterDoor',
  },
  {
    id: 'tavern',
    x: -124.8,
    z: -54.2,
    w: 10.8,
    d: 9.4,
    rot: 28 * DEG,
    floors: 3,
    colour: 0xef946e,
    shutterColour: 0x346458,
    roof: 'gable',
    roofColour: 0xaa5238,
    balcony: true,
    awning: 0xe4bd64,
    sign: 0xf2d17c,
    anchor: 'tavernDoor',
  },
  {
    id: 'chandlery',
    x: -139.5,
    z: -64.6,
    w: 9.4,
    d: 8.1,
    rot: 8 * DEG,
    floors: 2,
    colour: 0xf2cf84,
    shutterColour: 0x347b7a,
    roof: 'hip',
    roofColour: 0xae6144,
    quay: true,
    awning: 0x4f9c8a,
    sign: 0xe6c67b,
    anchor: 'chandleryDoor',
  },
  {
    id: 'fish-market',
    x: -147.2,
    z: -51.6,
    w: 10.0,
    d: 7.4,
    rot: -19 * DEG,
    floors: 1,
    colour: 0xf4e4c6,
    shutterColour: 0x417c96,
    roof: 'thatch',
    roofColour: 0xb59662,
    stoneColour: 0xa09c8a,
    awning: 0x77aabd,
    sign: 0xd2c05e,
    anchor: 'fishMarketDoor',
  },
  {
    id: 'storehouse',
    x: -82.2,
    z: -50.4,
    w: 9.8,
    d: 10.6,
    rot: -31 * DEG,
    floors: 2,
    colour: 0xd4c0a3,
    shutterColour: 0x5c635e,
    roof: 'gable',
    roofColour: 0x955940,
    stoneColour: 0x9a9888,
    anchor: 'storehouseDoor',
  },
  {
    id: 'sky-blue-house',
    x: -106.8,
    z: -32.8,
    w: 8.2,
    d: 8.8,
    rot: -44 * DEG,
    floors: 2,
    colour: 0x9acde5,
    shutterColour: 0x316576,
    roof: 'hip',
    roofColour: 0xb27b56,
    balcony: false,
  },
  {
    id: 'lime-cottage',
    x: -133.8,
    z: -32.6,
    w: 7.6,
    d: 7.2,
    rot: 42 * DEG,
    floors: 2,
    colour: 0xbbd38c,
    shutterColour: 0x4c7555,
    roof: 'thatch',
    roofColour: 0xb09765,
    stoneColour: 0x999786,
    awning: 0xd1c48c,
  },
  {
    id: 'chartmaker',
    x: -117.4,
    z: -18.4,
    w: 8.5,
    d: 7.8,
    rot: -3 * DEG,
    floors: 2,
    colour: 0x8ecdbb,
    shutterColour: 0x366c80,
    roof: 'gable',
    roofColour: 0xab6a49,
    balcony: true,
    sign: 0xf0d990,
    anchor: 'chartmakerDoor',
  },
  {
    id: 'cream-rowhouse',
    x: -150.5,
    z: -40.5,
    w: 7.4,
    d: 9.2,
    rot: 79 * DEG,
    floors: 2,
    colour: 0xffe6bc,
    shutterColour: 0x9a5d48,
    roof: 'hip',
    roofColour: 0xa96547,
    balcony: false,
  },
  {
    id: 'green-leaning-house',
    x: -95.5,
    z: -24.1,
    w: 7.2,
    d: 7.7,
    rot: 25 * DEG,
    floors: 2,
    colour: 0xa9d2b3,
    shutterColour: 0x406d64,
    roof: 'thatch',
    roofColour: 0xa58a5b,
    stoneColour: 0x969181,
  },
];
