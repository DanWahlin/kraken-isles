import { CanvasTexture, ClampToEdgeWrapping, Material, NearestFilter, Texture } from 'three/webgpu';
import { MACAW_PAINT } from './parrot';
import type { CharacterBody, NpcId, SourceKey } from './types';

type Hex = number;
type Swatch = readonly [x: number, y: number];

interface PaletteSlots {
  readonly skin: Hex;
  readonly eyes: Hex;
  readonly hair: Hex;
  readonly shirt: Hex;
  readonly vest: Hex;
  readonly trousers: Hex;
  readonly sash: Hex;
  readonly bandana?: Hex;
  readonly bandanaStripe?: Hex;
  readonly hat?: Hex;
}

type AtlasFamily = 'captain' | 'anne' | 'henry';

interface AtlasSwatches {
  readonly skin: readonly Swatch[];
  readonly eyes: readonly Swatch[];
  readonly hair: readonly Swatch[];
  readonly shirt: readonly Swatch[];
  readonly vest: readonly Swatch[];
  readonly trousers: readonly Swatch[];
  readonly sash: readonly Swatch[];
  readonly bandana: readonly Swatch[];
  readonly bandanaStripe: readonly Swatch[];
  readonly hat: readonly Swatch[];
}

export type CharacterPaletteCache = Map<string, Texture>;

const SOURCE_FAMILY: Record<SourceKey, AtlasFamily> = {
  captain: 'captain',
  anne: 'anne',
  henry: 'henry',
  captain_npc: 'captain',
  anne_npc: 'anne',
  henry_npc: 'henry',
};

/**
 * UV audit of the Quaternius Pirate Kit chibi atlas (1024²; 32 px swatches).
 * Coordinates are `(column,row)` in image space, verified from primitive UV clusters:
 * - Captain body row 7: skin 0, beard/hair 5, tricorn 1, shirt 4, coat 7/11, trousers and hat edge 3, eyes 6.
 * - Anne body row 9: hair 5, skin 4, top 0, sleeve/vest 3/7, trousers/boots 2, belt/accent 1,
 *   eyes 8, lids 6.
 * - Henry body row 11: skin 4, hair 5, head cloth 2/9, shirt 3, vest 6, trousers 8, eyes 7.
 * The eye cells hold only the two eyeballs and are painted through the dedicated eyes slot, never
 * by the clothing, hair or skin slots (issue #142).
 */
/** Swatches across (and down) the atlas. */
const ATLAS_GRID = 32;
export const ATLAS_EYES: Record<AtlasFamily, Swatch> = { captain: [6, 7], anne: [8, 9], henry: [7, 11] };
const ANNE_LIDS: Swatch = [6, 9];

export const ATLAS_SWATCHES: Record<AtlasFamily, AtlasSwatches> = {
  captain: {
    skin: [[0, 7]],
    eyes: [ATLAS_EYES.captain],
    hair: [[5, 7]],
    shirt: [[4, 7]],
    vest: [
      [7, 7],
      [11, 7],
    ],
    trousers: [[3, 7]],
    sash: [[2, 7]],
    bandana: [],
    bandanaStripe: [],
    hat: [
      [1, 7],
      [8, 7],
    ],
  },
  anne: {
    skin: [[4, 9]],
    eyes: [ATLAS_EYES.anne],
    hair: [[5, 9]],
    shirt: [[0, 9]],
    vest: [
      [3, 9],
      [7, 9],
    ],
    trousers: [[2, 9]],
    sash: [[1, 9]],
    bandana: [],
    bandanaStripe: [],
    hat: [],
  },
  henry: {
    skin: [[4, 11]],
    eyes: [ATLAS_EYES.henry],
    hair: [[5, 11]],
    shirt: [[3, 11]],
    vest: [[6, 11]],
    trousers: [[8, 11]],
    sash: [
      [1, 11],
      [10, 11],
    ],
    bandana: [[2, 11]],
    bandanaStripe: [[9, 11]],
    hat: [],
  },
};

const SKIN = {
  fair: 0xd6a078,
  lightMedium: 0xc18a5c,
  olive: 0xb17852,
  weatheredMedium: 0xa66f48,
  medium: 0x9c623f,
  deep: 0x604027,
} as const;

const HAIR = {
  black: 0x17120e,
  darkBrown: 0x3a2418,
  chestnut: 0x7a3d21,
  auburn: 0x9d4729,
  blonde: 0xcaa35c,
  grey: 0xb7b3a3,
  white: 0xe5dfcf,
} as const;

const EYES = {
  warmBrown: 0x2f2115,
  deepBrown: 0x17100c,
  hazel: 0x2f3924,
  olive: 0x26362a,
  blue: 0x1f3f5f,
  grey: 0x3f5154,
  amber: 0x4d3517,
} as const;

const OUTFIT = {
  cream: 0xd4c1a0,
  sailcloth: 0xb7a281,
  navy: 0x202a3a,
  blue: 0x315f76,
  teal: 0x2f7777,
  green: 0x2f6e48,
  red: 0x963225,
  oxblood: 0x6e2525,
  ochre: 0xb78332,
  brown: 0x644028,
  charcoal: 0x282923,
  plum: 0x5f426f,
  bottle: 0x1f4a34,
  terracotta: 0xb24a2e,
  sky: 0x2f6fa1,
  brass: 0xc4932d,
  indigo: 0x17396a,
  saffron: 0xd28a22,
  coral: 0xc64e3f,
  aqua: 0x1f8790,
  burgundy: 0x7a1f2d,
} as const;

export const NPC_PALETTES: Record<NpcId, PaletteSlots> = {
  // The harbourmaster in the lighthouse's colours: black hair under a pale hat, so she never reads as
  // the red-haired captain in a navy tricorn.
  nell: {
    skin: SKIN.fair,
    eyes: EYES.hazel,
    hair: HAIR.black,
    shirt: OUTFIT.cream,
    vest: OUTFIT.aqua,
    trousers: OUTFIT.navy,
    sash: OUTFIT.red,
  },
  merchant: {
    skin: SKIN.fair,
    eyes: EYES.blue,
    hair: HAIR.chestnut,
    shirt: OUTFIT.cream,
    vest: OUTFIT.blue,
    trousers: OUTFIT.brown,
    sash: OUTFIT.ochre,
    bandana: HAIR.chestnut,
    bandanaStripe: HAIR.chestnut,
  },
  dockhand_a: {
    skin: SKIN.deep,
    eyes: EYES.amber,
    hair: HAIR.black,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.teal,
    trousers: OUTFIT.blue,
    sash: OUTFIT.ochre,
    bandana: OUTFIT.red,
    bandanaStripe: OUTFIT.cream,
  },
  dockhand_b: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.olive,
    hair: HAIR.darkBrown,
    shirt: OUTFIT.cream,
    vest: OUTFIT.oxblood,
    trousers: OUTFIT.teal,
    sash: OUTFIT.ochre,
    bandana: HAIR.darkBrown,
    bandanaStripe: HAIR.darkBrown,
  },
  fisherman: {
    skin: SKIN.olive,
    eyes: EYES.grey,
    hair: HAIR.grey,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.brown,
    trousers: OUTFIT.teal,
    sash: OUTFIT.ochre,
    bandana: HAIR.grey,
    bandanaStripe: HAIR.grey,
  },
  old_sailor: {
    skin: SKIN.fair,
    eyes: EYES.blue,
    hair: HAIR.white,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.charcoal,
    trousers: OUTFIT.blue,
    sash: OUTFIT.oxblood,
    hat: OUTFIT.navy,
  },
  child: {
    skin: SKIN.lightMedium,
    eyes: EYES.warmBrown,
    hair: HAIR.darkBrown,
    shirt: OUTFIT.cream,
    vest: OUTFIT.teal,
    trousers: OUTFIT.brown,
    sash: OUTFIT.ochre,
    bandana: HAIR.darkBrown,
    bandanaStripe: HAIR.darkBrown,
  },
  suri: {
    skin: SKIN.deep,
    eyes: EYES.hazel,
    hair: HAIR.black,
    shirt: OUTFIT.cream,
    vest: OUTFIT.green,
    trousers: OUTFIT.brown,
    sash: OUTFIT.ochre,
  },
  pim: {
    skin: SKIN.lightMedium,
    eyes: EYES.amber,
    hair: HAIR.chestnut,
    shirt: OUTFIT.cream,
    vest: OUTFIT.red,
    trousers: OUTFIT.teal,
    sash: OUTFIT.green,
    bandana: OUTFIT.green,
    bandanaStripe: OUTFIT.cream,
  },
  pol: {
    skin: SKIN.lightMedium,
    eyes: EYES.olive,
    hair: HAIR.chestnut,
    shirt: OUTFIT.cream,
    vest: OUTFIT.green,
    trousers: OUTFIT.teal,
    sash: OUTFIT.red,
  },
  juno: {
    skin: SKIN.medium,
    eyes: EYES.grey,
    hair: HAIR.black,
    shirt: OUTFIT.cream,
    vest: OUTFIT.navy,
    trousers: OUTFIT.brown,
    sash: OUTFIT.red,
  },
  lyra: {
    skin: SKIN.fair,
    eyes: EYES.blue,
    hair: HAIR.blonde,
    shirt: OUTFIT.cream,
    vest: OUTFIT.plum,
    trousers: OUTFIT.brown,
    sash: OUTFIT.ochre,
  },
  lookout: {
    skin: SKIN.olive,
    eyes: EYES.warmBrown,
    hair: HAIR.darkBrown,
    shirt: OUTFIT.cream,
    vest: OUTFIT.blue,
    trousers: OUTFIT.teal,
    sash: OUTFIT.ochre,
  },
  tobias: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.hazel,
    hair: HAIR.grey,
    shirt: OUTFIT.cream,
    vest: OUTFIT.teal,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.brass,
    bandana: HAIR.grey,
    bandanaStripe: HAIR.grey,
  },
  mina: {
    skin: SKIN.olive,
    eyes: EYES.deepBrown,
    hair: HAIR.black,
    shirt: OUTFIT.cream,
    vest: OUTFIT.sky,
    trousers: OUTFIT.terracotta,
    sash: OUTFIT.brass,
  },
  anders: {
    skin: SKIN.lightMedium,
    eyes: EYES.grey,
    hair: HAIR.auburn,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.brown,
    trousers: OUTFIT.navy,
    sash: OUTFIT.oxblood,
    bandana: HAIR.auburn,
    bandanaStripe: HAIR.auburn,
  },
  rhea: {
    skin: SKIN.fair,
    eyes: EYES.blue,
    hair: HAIR.black,
    shirt: OUTFIT.cream,
    vest: OUTFIT.oxblood,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.brass,
  },
  oren: {
    skin: SKIN.lightMedium,
    eyes: EYES.grey,
    hair: HAIR.white,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.plum,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.brass,
    bandana: OUTFIT.plum,
    bandanaStripe: OUTFIT.brass,
  },
  pell: {
    skin: SKIN.fair,
    eyes: EYES.olive,
    hair: HAIR.white,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.bottle,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.blue,
    bandana: HAIR.white,
    bandanaStripe: HAIR.white,
  },
  admiral: {
    skin: SKIN.medium,
    eyes: EYES.hazel,
    hair: HAIR.grey,
    shirt: OUTFIT.cream,
    vest: OUTFIT.navy,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.red,
  },
  mer_fisher: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.grey,
    hair: HAIR.white,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.aqua,
    trousers: OUTFIT.brown,
    sash: OUTFIT.brass,
    bandana: HAIR.white,
    bandanaStripe: HAIR.white,
  },
  mer_matron: {
    skin: SKIN.olive,
    eyes: EYES.warmBrown,
    hair: HAIR.darkBrown,
    shirt: OUTFIT.terracotta,
    vest: OUTFIT.saffron,
    trousers: OUTFIT.green,
    sash: OUTFIT.brass,
  },
  mer_vendor: {
    skin: SKIN.lightMedium,
    eyes: EYES.amber,
    hair: HAIR.chestnut,
    shirt: OUTFIT.cream,
    vest: OUTFIT.blue,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.coral,
    bandana: HAIR.chestnut,
    bandanaStripe: HAIR.chestnut,
  },
  mer_market: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.warmBrown,
    hair: HAIR.grey,
    shirt: OUTFIT.cream,
    vest: OUTFIT.indigo,
    trousers: OUTFIT.brown,
    sash: OUTFIT.burgundy,
    bandana: OUTFIT.plum,
    bandanaStripe: OUTFIT.cream,
  },
  // Desmond (Anchorage's Model Market): teal and cream like his awning, a coral sash.
  an_market: {
    skin: SKIN.deep,
    eyes: EYES.deepBrown,
    hair: HAIR.black,
    shirt: OUTFIT.cream,
    vest: OUTFIT.teal,
    trousers: OUTFIT.navy,
    sash: OUTFIT.coral,
    bandana: HAIR.black,
    bandanaStripe: HAIR.black,
  },
  // Lani (Thousand-Bough's Model Market): the tree village's greens with a coral top.
  tb_market: {
    skin: SKIN.medium,
    eyes: EYES.warmBrown,
    hair: HAIR.black,
    shirt: OUTFIT.coral,
    vest: OUTFIT.green,
    trousers: OUTFIT.brown,
    sash: OUTFIT.saffron,
  },
  mer_kid_a: {
    skin: SKIN.fair,
    eyes: EYES.blue,
    hair: HAIR.blonde,
    shirt: OUTFIT.sky,
    vest: OUTFIT.saffron,
    trousers: OUTFIT.terracotta,
    sash: OUTFIT.aqua,
    bandana: HAIR.blonde,
    bandanaStripe: HAIR.blonde,
  },
  mer_kid_b: {
    skin: SKIN.medium,
    eyes: EYES.hazel,
    hair: HAIR.black,
    shirt: OUTFIT.cream,
    vest: OUTFIT.coral,
    trousers: OUTFIT.aqua,
    sash: OUTFIT.saffron,
  },
  mer_guard: {
    skin: SKIN.olive,
    eyes: EYES.deepBrown,
    hair: HAIR.darkBrown,
    shirt: OUTFIT.cream,
    vest: OUTFIT.burgundy,
    trousers: OUTFIT.navy,
    sash: OUTFIT.brass,
    bandana: HAIR.darkBrown,
    bandanaStripe: HAIR.darkBrown,
  },
  // Thousand-Bough Isle: jungle greens, bark and teak, with each crew's colour where it means something.
  tamsin: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.hazel,
    hair: HAIR.chestnut,
    shirt: OUTFIT.teal,
    vest: OUTFIT.ochre,
    trousers: OUTFIT.brown,
    sash: OUTFIT.green,
  },
  saffi: {
    skin: SKIN.olive,
    eyes: EYES.warmBrown,
    hair: HAIR.grey,
    shirt: OUTFIT.brown,
    vest: OUTFIT.bottle,
    trousers: OUTFIT.brown,
    sash: OUTFIT.ochre,
  },
  oak: {
    skin: SKIN.deep,
    eyes: EYES.deepBrown,
    hair: HAIR.black,
    shirt: OUTFIT.cream,
    vest: OUTFIT.brown,
    trousers: OUTFIT.navy,
    sash: OUTFIT.coral,
    bandana: OUTFIT.saffron,
    bandanaStripe: OUTFIT.coral,
  },
  fen: {
    skin: SKIN.fair,
    eyes: EYES.blue,
    hair: HAIR.grey,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.brown,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.aqua,
    bandana: HAIR.grey,
    bandanaStripe: HAIR.grey,
  },
  ines: {
    skin: SKIN.medium,
    eyes: EYES.amber,
    hair: HAIR.black,
    shirt: OUTFIT.cream,
    vest: OUTFIT.coral,
    trousers: OUTFIT.indigo,
    sash: OUTFIT.saffron,
  },
  rook: {
    skin: SKIN.lightMedium,
    eyes: EYES.grey,
    hair: HAIR.blonde,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.teal,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.sky,
    bandana: HAIR.blonde,
    bandanaStripe: HAIR.blonde,
  },
  pip: {
    skin: SKIN.fair,
    eyes: EYES.olive,
    hair: HAIR.white,
    shirt: OUTFIT.cream,
    vest: OUTFIT.plum,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.brass,
    bandana: HAIR.white,
    bandanaStripe: HAIR.white,
  },
  elder: {
    skin: SKIN.deep,
    eyes: EYES.warmBrown,
    hair: HAIR.white,
    shirt: OUTFIT.cream,
    vest: OUTFIT.bottle,
    trousers: OUTFIT.green,
    sash: OUTFIT.brass,
  },
  tb_kid_a: {
    skin: SKIN.medium,
    eyes: EYES.deepBrown,
    hair: HAIR.black,
    shirt: OUTFIT.sky,
    vest: OUTFIT.green,
    trousers: OUTFIT.brown,
    sash: OUTFIT.saffron,
    bandana: HAIR.black,
    bandanaStripe: HAIR.black,
  },
  tb_kid_b: {
    skin: SKIN.lightMedium,
    eyes: EYES.blue,
    hair: HAIR.auburn,
    shirt: OUTFIT.cream,
    vest: OUTFIT.aqua,
    trousers: OUTFIT.green,
    sash: OUTFIT.coral,
  },
  tb_weaver: {
    skin: SKIN.olive,
    eyes: EYES.hazel,
    hair: HAIR.darkBrown,
    shirt: OUTFIT.ochre,
    vest: OUTFIT.green,
    trousers: OUTFIT.brown,
    sash: OUTFIT.terracotta,
  },
  tb_operator: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.grey,
    hair: HAIR.darkBrown,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.bottle,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.ochre,
    bandana: OUTFIT.green,
    bandanaStripe: OUTFIT.ochre,
  },
  tb_fisher: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.amber,
    hair: HAIR.white,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.teal,
    trousers: OUTFIT.brown,
    sash: OUTFIT.brass,
    bandana: HAIR.white,
    bandanaStripe: HAIR.white,
  },
  tb_lookout: {
    skin: SKIN.medium,
    eyes: EYES.hazel,
    hair: HAIR.chestnut,
    shirt: OUTFIT.cream,
    vest: OUTFIT.blue,
    trousers: OUTFIT.navy,
    sash: OUTFIT.teal,
    bandana: HAIR.chestnut,
    bandanaStripe: HAIR.chestnut,
  },
  // Keelhaven: the shipyard's red ochre, tar and sailcloth, the harbour's navy and brass.
  hester: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.grey,
    hair: HAIR.grey,
    shirt: OUTFIT.terracotta,
    vest: OUTFIT.brown,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.ochre,
  },
  dory: {
    skin: SKIN.fair,
    eyes: EYES.blue,
    hair: HAIR.auburn,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.teal,
    trousers: OUTFIT.brown,
    sash: OUTFIT.saffron,
  },
  cass: {
    skin: SKIN.deep,
    eyes: EYES.deepBrown,
    hair: HAIR.black,
    shirt: OUTFIT.cream,
    vest: OUTFIT.ochre,
    trousers: OUTFIT.navy,
    sash: OUTFIT.red,
  },
  barty: {
    skin: SKIN.fair,
    eyes: EYES.blue,
    hair: HAIR.white,
    shirt: OUTFIT.cream,
    vest: OUTFIT.bottle,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.brass,
  },
  stroud: {
    skin: SKIN.lightMedium,
    eyes: EYES.grey,
    hair: HAIR.grey,
    shirt: OUTFIT.cream,
    vest: OUTFIT.navy,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.brass,
  },
  arlo: {
    skin: SKIN.olive,
    eyes: EYES.hazel,
    hair: HAIR.darkBrown,
    shirt: OUTFIT.saffron,
    vest: OUTFIT.charcoal,
    trousers: OUTFIT.navy,
    sash: OUTFIT.teal,
    bandana: OUTFIT.saffron,
    bandanaStripe: OUTFIT.charcoal,
  },
  ottoline: {
    skin: SKIN.lightMedium,
    eyes: EYES.amber,
    hair: HAIR.grey,
    shirt: OUTFIT.cream,
    vest: OUTFIT.indigo,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.brass,
  },
  kh_market: {
    skin: SKIN.medium,
    eyes: EYES.warmBrown,
    hair: HAIR.darkBrown,
    shirt: OUTFIT.navy,
    vest: OUTFIT.sailcloth,
    trousers: OUTFIT.brown,
    sash: OUTFIT.terracotta,
  },
  kh_nip: {
    skin: SKIN.medium,
    eyes: EYES.deepBrown,
    hair: HAIR.black,
    shirt: OUTFIT.coral,
    vest: OUTFIT.sky,
    trousers: OUTFIT.brown,
    sash: OUTFIT.saffron,
    bandana: HAIR.black,
    bandanaStripe: HAIR.black,
  },
  kh_tuck: {
    skin: SKIN.lightMedium,
    eyes: EYES.olive,
    hair: HAIR.blonde,
    shirt: OUTFIT.cream,
    vest: OUTFIT.aqua,
    trousers: OUTFIT.indigo,
    sash: OUTFIT.coral,
  },
  kh_moll: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.amber,
    hair: HAIR.chestnut,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.terracotta,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.green,
  },
  kh_salter: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.grey,
    hair: HAIR.white,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.navy,
    trousers: OUTFIT.brown,
    sash: OUTFIT.red,
    bandana: HAIR.white,
    bandanaStripe: HAIR.white,
  },
  kh_kit: {
    skin: SKIN.deep,
    eyes: EYES.warmBrown,
    hair: HAIR.black,
    shirt: OUTFIT.cream,
    vest: OUTFIT.oxblood,
    trousers: OUTFIT.navy,
    sash: OUTFIT.brass,
  },
  kh_skipper: {
    skin: SKIN.lightMedium,
    eyes: EYES.blue,
    hair: HAIR.auburn,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.charcoal,
    trousers: OUTFIT.navy,
    sash: OUTFIT.ochre,
    bandana: HAIR.auburn,
    bandanaStripe: HAIR.auburn,
  },
  // Guildcrest: heather, moss and granite, the abbey's habits, the guild's leather and brass.
  elspeth: {
    skin: SKIN.lightMedium,
    eyes: EYES.grey,
    hair: HAIR.grey,
    shirt: OUTFIT.cream,
    vest: OUTFIT.bottle,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.brass,
  },
  aidan: {
    skin: SKIN.fair,
    eyes: EYES.blue,
    hair: HAIR.auburn,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.charcoal,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.brown,
  },
  brigid: {
    skin: SKIN.fair,
    eyes: EYES.hazel,
    hair: HAIR.chestnut,
    shirt: OUTFIT.cream,
    vest: OUTFIT.charcoal,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.indigo,
  },
  ewan: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.grey,
    hair: HAIR.white,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.brown,
    trousers: OUTFIT.brown,
    sash: OUTFIT.ochre,
  },
  fergus: {
    skin: SKIN.lightMedium,
    eyes: EYES.blue,
    hair: HAIR.grey,
    shirt: OUTFIT.cream,
    vest: OUTFIT.brown,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.brass,
  },
  rory: {
    skin: SKIN.fair,
    eyes: EYES.blue,
    hair: HAIR.auburn,
    shirt: OUTFIT.cream,
    vest: OUTFIT.green,
    trousers: OUTFIT.brown,
    sash: OUTFIT.ochre,
  },
  seren: {
    skin: SKIN.lightMedium,
    eyes: EYES.amber,
    hair: HAIR.white,
    shirt: OUTFIT.cream,
    vest: OUTFIT.charcoal,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.plum,
  },
  gc_market: {
    skin: SKIN.fair,
    eyes: EYES.blue,
    hair: HAIR.blonde,
    shirt: OUTFIT.plum,
    vest: OUTFIT.sky,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.cream,
  },
  gc_fiddler: {
    skin: SKIN.fair,
    eyes: EYES.hazel,
    hair: HAIR.darkBrown,
    shirt: OUTFIT.cream,
    vest: OUTFIT.green,
    trousers: OUTFIT.brown,
    sash: OUTFIT.red,
  },
  gc_whistler: {
    skin: SKIN.lightMedium,
    eyes: EYES.blue,
    hair: HAIR.auburn,
    shirt: OUTFIT.cream,
    vest: OUTFIT.plum,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.saffron,
  },
  gc_kid: {
    skin: SKIN.fair,
    eyes: EYES.blue,
    hair: HAIR.auburn,
    shirt: OUTFIT.coral,
    vest: OUTFIT.sky,
    trousers: OUTFIT.brown,
    sash: OUTFIT.saffron,
  },
  gc_copyist: {
    skin: SKIN.lightMedium,
    eyes: EYES.warmBrown,
    hair: HAIR.grey,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.brown,
    trousers: OUTFIT.brown,
    sash: OUTFIT.ochre,
  },
  gc_miller: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.hazel,
    hair: HAIR.chestnut,
    shirt: OUTFIT.cream,
    vest: OUTFIT.sailcloth,
    trousers: OUTFIT.brown,
    sash: OUTFIT.terracotta,
  },
  gc_shepherd: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.grey,
    hair: HAIR.grey,
    shirt: OUTFIT.cream,
    vest: OUTFIT.green,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.burgundy,
  },
  // Sunspire Sands: sand, saffron, madder and indigo; the Signal Guild's brass; white against the sun.
  zahra: {
    skin: SKIN.olive,
    eyes: EYES.deepBrown,
    hair: HAIR.black,
    shirt: OUTFIT.cream,
    vest: OUTFIT.saffron,
    trousers: OUTFIT.indigo,
    sash: OUTFIT.terracotta,
  },
  idris: {
    skin: SKIN.medium,
    eyes: EYES.warmBrown,
    hair: HAIR.darkBrown,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.brown,
    trousers: OUTFIT.sailcloth,
    sash: OUTFIT.indigo,
  },
  noor: {
    skin: SKIN.olive,
    eyes: EYES.amber,
    hair: HAIR.black,
    shirt: OUTFIT.cream,
    vest: OUTFIT.indigo,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.brass,
  },
  samir: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.hazel,
    hair: HAIR.grey,
    shirt: OUTFIT.cream,
    vest: OUTFIT.oxblood,
    trousers: OUTFIT.brown,
    sash: OUTFIT.ochre,
  },
  paloma: {
    skin: SKIN.lightMedium,
    eyes: EYES.warmBrown,
    hair: HAIR.white,
    shirt: OUTFIT.cream,
    vest: OUTFIT.sailcloth,
    trousers: OUTFIT.sailcloth,
    sash: OUTFIT.brass,
  },
  ss_market: {
    skin: SKIN.medium,
    eyes: EYES.deepBrown,
    hair: HAIR.black,
    shirt: OUTFIT.cream,
    vest: OUTFIT.teal,
    trousers: OUTFIT.brown,
    sash: OUTFIT.saffron,
  },
  ss_player_a: {
    skin: SKIN.olive,
    eyes: EYES.warmBrown,
    hair: HAIR.darkBrown,
    shirt: OUTFIT.cream,
    vest: OUTFIT.terracotta,
    trousers: OUTFIT.brown,
    sash: OUTFIT.indigo,
  },
  ss_player_b: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.hazel,
    hair: HAIR.grey,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.indigo,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.saffron,
  },
  ss_trader: {
    skin: SKIN.medium,
    eyes: EYES.deepBrown,
    hair: HAIR.black,
    shirt: OUTFIT.cream,
    vest: OUTFIT.coral,
    trousers: OUTFIT.brown,
    sash: OUTFIT.ochre,
  },
  ss_weaver: {
    skin: SKIN.olive,
    eyes: EYES.amber,
    hair: HAIR.chestnut,
    shirt: OUTFIT.cream,
    vest: OUTFIT.plum,
    trousers: OUTFIT.indigo,
    sash: OUTFIT.saffron,
  },
  ss_carrier: {
    skin: SKIN.deep,
    eyes: EYES.deepBrown,
    hair: HAIR.black,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.sailcloth,
    trousers: OUTFIT.brown,
    sash: OUTFIT.sky,
  },
  ss_camper: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.grey,
    hair: HAIR.grey,
    shirt: OUTFIT.cream,
    vest: OUTFIT.green,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.terracotta,
  },
  ss_signaller: {
    skin: SKIN.lightMedium,
    eyes: EYES.blue,
    hair: HAIR.auburn,
    shirt: OUTFIT.cream,
    vest: OUTFIT.indigo,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.brass,
  },
  ss_porter: {
    skin: SKIN.medium,
    eyes: EYES.warmBrown,
    hair: HAIR.darkBrown,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.brown,
    trousers: OUTFIT.brown,
    sash: OUTFIT.red,
  },
  ss_child: {
    skin: SKIN.olive,
    eyes: EYES.warmBrown,
    hair: HAIR.black,
    shirt: OUTFIT.saffron,
    vest: OUTFIT.sky,
    trousers: OUTFIT.brown,
    sash: OUTFIT.coral,
  },
  ss_fisher: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.olive,
    hair: HAIR.white,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.blue,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.ochre,
  }, // Inkwell Bluffs: whitewash, cobalt and sky blue; coral and saffron for the flowers; the surveyors' brass.
  thea: {
    skin: SKIN.olive,
    eyes: EYES.deepBrown,
    hair: HAIR.grey,
    shirt: OUTFIT.cream,
    vest: OUTFIT.sky,
    trousers: OUTFIT.navy,
    sash: OUTFIT.coral,
  },
  nikos: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.hazel,
    hair: HAIR.darkBrown,
    shirt: OUTFIT.cream,
    vest: OUTFIT.navy,
    trousers: OUTFIT.sailcloth,
    sash: OUTFIT.brass,
  },
  calla: {
    skin: SKIN.lightMedium,
    eyes: EYES.amber,
    hair: HAIR.auburn,
    shirt: OUTFIT.cream,
    vest: OUTFIT.plum,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.coral,
  },
  petra: {
    skin: SKIN.olive,
    eyes: EYES.warmBrown,
    hair: HAIR.black,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.teal,
    trousers: OUTFIT.navy,
    sash: OUTFIT.ochre,
  },
  doran: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.grey,
    hair: HAIR.white,
    shirt: OUTFIT.cream,
    vest: OUTFIT.blue,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.brass,
  },
  iris: {
    skin: SKIN.fair,
    eyes: EYES.blue,
    hair: HAIR.white,
    shirt: OUTFIT.cream,
    vest: OUTFIT.sailcloth,
    trousers: OUTFIT.sailcloth,
    sash: OUTFIT.sky,
  },
  iw_market: {
    skin: SKIN.medium,
    eyes: EYES.deepBrown,
    hair: HAIR.black,
    shirt: OUTFIT.cream,
    vest: OUTFIT.blue,
    trousers: OUTFIT.sailcloth,
    sash: OUTFIT.saffron,
  },
  iw_player_a: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.hazel,
    hair: HAIR.grey,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.navy,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.red,
  },
  iw_player_b: {
    skin: SKIN.olive,
    eyes: EYES.warmBrown,
    hair: HAIR.chestnut,
    shirt: OUTFIT.cream,
    vest: OUTFIT.sky,
    trousers: OUTFIT.navy,
    sash: OUTFIT.saffron,
  },
  iw_washer: {
    skin: SKIN.olive,
    eyes: EYES.deepBrown,
    hair: HAIR.darkBrown,
    shirt: OUTFIT.cream,
    vest: OUTFIT.coral,
    trousers: OUTFIT.navy,
    sash: OUTFIT.sky,
  },
  iw_fisher: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.olive,
    hair: HAIR.white,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.blue,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.ochre,
  },
  iw_porter: {
    skin: SKIN.medium,
    eyes: EYES.warmBrown,
    hair: HAIR.black,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.brown,
    trousers: OUTFIT.brown,
    sash: OUTFIT.blue,
  },
  iw_child: {
    skin: SKIN.olive,
    eyes: EYES.warmBrown,
    hair: HAIR.darkBrown,
    shirt: OUTFIT.sky,
    vest: OUTFIT.cream,
    trousers: OUTFIT.navy,
    sash: OUTFIT.coral,
  },
  iw_painter: {
    skin: SKIN.lightMedium,
    eyes: EYES.hazel,
    hair: HAIR.chestnut,
    shirt: OUTFIT.cream,
    vest: OUTFIT.aqua,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.coral,
  },
  iw_flyer_a: {
    skin: SKIN.medium,
    eyes: EYES.deepBrown,
    hair: HAIR.black,
    shirt: OUTFIT.cream,
    vest: OUTFIT.red,
    trousers: OUTFIT.sailcloth,
    sash: OUTFIT.sky,
  },
  iw_flyer_b: {
    skin: SKIN.fair,
    eyes: EYES.blue,
    hair: HAIR.blonde,
    shirt: OUTFIT.cream,
    vest: OUTFIT.saffron,
    trousers: OUTFIT.navy,
    sash: OUTFIT.teal,
  },
  iw_surveyor: {
    skin: SKIN.deep,
    eyes: EYES.deepBrown,
    hair: HAIR.black,
    shirt: OUTFIT.cream,
    vest: OUTFIT.teal,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.brass,
  },
  // Tidewheel Caldera: soot, brass and copper green; ochre and rust for the doors' colours.
  agnes: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.grey,
    hair: HAIR.grey,
    shirt: OUTFIT.cream,
    vest: OUTFIT.charcoal,
    trousers: OUTFIT.navy,
    sash: OUTFIT.brass,
  },
  tobin: {
    skin: SKIN.lightMedium,
    eyes: EYES.hazel,
    hair: HAIR.chestnut,
    shirt: OUTFIT.cream,
    vest: OUTFIT.ochre,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.red,
  },
  ansel: {
    skin: SKIN.medium,
    eyes: EYES.warmBrown,
    hair: HAIR.black,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.brown,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.brass,
  },
  greta: {
    skin: SKIN.fair,
    eyes: EYES.blue,
    hair: HAIR.auburn,
    shirt: OUTFIT.cream,
    vest: OUTFIT.bottle,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.ochre,
  },
  nerys: {
    skin: SKIN.olive,
    eyes: EYES.amber,
    hair: HAIR.darkBrown,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.plum,
    trousers: OUTFIT.navy,
    sash: OUTFIT.coral,
  },
  silas: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.grey,
    hair: HAIR.white,
    shirt: OUTFIT.cream,
    vest: OUTFIT.navy,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.brass,
  },
  tw_market: {
    skin: SKIN.lightMedium,
    eyes: EYES.hazel,
    hair: HAIR.blonde,
    shirt: OUTFIT.cream,
    vest: OUTFIT.terracotta,
    trousers: OUTFIT.brown,
    sash: OUTFIT.ochre,
  },
  tw_player_a: {
    skin: SKIN.olive,
    eyes: EYES.deepBrown,
    hair: HAIR.grey,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.charcoal,
    trousers: OUTFIT.brown,
    sash: OUTFIT.ochre,
  },
  tw_player_b: {
    skin: SKIN.medium,
    eyes: EYES.warmBrown,
    hair: HAIR.black,
    shirt: OUTFIT.cream,
    vest: OUTFIT.teal,
    trousers: OUTFIT.navy,
    sash: OUTFIT.saffron,
  },
  tw_mender: {
    skin: SKIN.weatheredMedium,
    eyes: EYES.olive,
    hair: HAIR.white,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.blue,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.ochre,
  },
  tw_lamplighter: {
    skin: SKIN.lightMedium,
    eyes: EYES.blue,
    hair: HAIR.chestnut,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.charcoal,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.brass,
  },
  tw_child: {
    skin: SKIN.fair,
    eyes: EYES.hazel,
    hair: HAIR.blonde,
    shirt: OUTFIT.cream,
    vest: OUTFIT.ochre,
    trousers: OUTFIT.navy,
    sash: OUTFIT.red,
  },
  tw_oiler: {
    skin: SKIN.deep,
    eyes: EYES.deepBrown,
    hair: HAIR.black,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.brown,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.teal,
  },
  tw_ringer: {
    skin: SKIN.olive,
    eyes: EYES.amber,
    hair: HAIR.darkBrown,
    shirt: OUTFIT.cream,
    vest: OUTFIT.burgundy,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.brass,
  },
  tw_keeper: {
    skin: SKIN.medium,
    eyes: EYES.warmBrown,
    hair: HAIR.auburn,
    shirt: OUTFIT.cream,
    vest: OUTFIT.aqua,
    trousers: OUTFIT.sailcloth,
    sash: OUTFIT.coral,
  },
  tw_stargazer: {
    skin: SKIN.fair,
    eyes: EYES.grey,
    hair: HAIR.grey,
    shirt: OUTFIT.cream,
    vest: OUTFIT.indigo,
    trousers: OUTFIT.charcoal,
    sash: OUTFIT.brass,
  },
  tw_fisher: {
    skin: SKIN.deep,
    eyes: EYES.deepBrown,
    hair: HAIR.grey,
    shirt: OUTFIT.sailcloth,
    vest: OUTFIT.green,
    trousers: OUTFIT.brown,
    sash: OUTFIT.ochre,
  },
};

export function applyCharacterPalette(
  material: Material,
  body: CharacterBody,
  source: SourceKey,
  cache: CharacterPaletteCache,
): void {
  if (!hasMap(material)) return;
  const base = material.map;
  if (!base) return;
  material.map = isNpc(body)
    ? textureForNpc(body, SOURCE_FAMILY[source], base, cache)
    : textureForSource(source, base, cache);
  material.needsUpdate = true;
}

export function disposeCharacterPaletteCache(cache: CharacterPaletteCache): void {
  for (const texture of cache.values()) texture.dispose();
  cache.clear();
}

function shade(hex: Hex, k: number): Hex {
  const r = Math.round(((hex >> 16) & 255) * k);
  const g = Math.round(((hex >> 8) & 255) * k);
  const b = Math.round((hex & 255) * k);
  return (r << 16) | (g << 8) | b;
}

function textureForNpc(
  body: NpcId,
  family: AtlasFamily,
  base: Texture,
  cache: CharacterPaletteCache,
): Texture {
  const key = `npc:${body}`;
  const existing = cache.get(key);
  if (existing) return existing;
  const built = buildCanvasTexture(base, `npc-palette-${body}`);
  if (!built) return base;
  const { texture, ctx, cell } = built;

  const palette = NPC_PALETTES[body];
  const swatches = ATLAS_SWATCHES[family];
  paint(ctx, swatches.skin, palette.skin, cell);
  // Every NPC wears the painted face (issue #186), so the kit's eyeballs become its eyelids: a
  // shade under the skin, lit as the round lids they are. The palette's eye colour goes to the iris.
  paint(ctx, swatches.eyes, shade(palette.skin, 0.9), cell);
  // The Anne rig's dark lid strip above each eye would read as a second lash line over the painted
  // one; it becomes the crease of the lid.
  if (family === 'anne') paint(ctx, [ANNE_LIDS], shade(palette.skin, 0.8), cell);
  paint(ctx, swatches.hair, palette.hair, cell);
  paint(ctx, swatches.shirt, palette.shirt, cell);
  paint(ctx, swatches.vest, palette.vest, cell);
  paint(ctx, swatches.trousers, palette.trousers, cell);
  paint(ctx, swatches.sash, palette.sash, cell);
  paint(ctx, swatches.bandana, palette.bandana ?? palette.hair, cell);
  paint(ctx, swatches.bandanaStripe, palette.bandanaStripe ?? palette.bandana ?? palette.hair, cell);
  paint(ctx, swatches.hat, palette.hat ?? palette.vest, cell);

  texture.needsUpdate = true;
  cache.set(key, texture);
  return texture;
}

function textureForSource(source: SourceKey, base: Texture, cache: CharacterPaletteCache): Texture {
  const key = `source:${source}`;
  const existing = cache.get(key);
  if (existing) return existing;
  const built = buildCanvasTexture(base, `character-atlas-${source}`);
  if (!built) return base;
  // Separate the coats from the hair and the hat edges in the walk camera's rear view.
  const { ctx, cell } = built;
  if (source === 'anne') {
    paint(ctx, [[7, 9]], 0x195561, cell);
    paint(ctx, [[3, 9]], 0xe1c69a, cell);
    for (const [spot, color] of MACAW_PAINT) paint(ctx, [spot], color, cell);
  } else if (source === 'captain') {
    paint(ctx, [[7, 7]], 0x223857, cell);
    paint(ctx, [[11, 7]], 0x95623c, cell);
    paint(ctx, [[3, 7]], 0xb33132, cell);
  }
  cache.set(key, built.texture);
  return built.texture;
}

function buildCanvasTexture(
  base: Texture,
  name: string,
): { texture: CanvasTexture; ctx: CanvasRenderingContext2D; cell: number } | null {
  const image = base.image as CanvasImageSource | undefined;
  if (!image) return null;
  // The kit's atlas is a 32 × 32 grid of flat swatches (every cell one colour, measured on all three
  // rigs), so one texel a cell is the same picture: 4 KB a palette instead of 1.3 MB at 512² with mips.
  // Sampled nearest, every uv inside a cell reads its exact colour, near or far.
  const size = ATLAS_GRID;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(image, 0, 0, size, size);
  const texture = new CanvasTexture(canvas);
  texture.name = name;
  texture.colorSpace = base.colorSpace;
  texture.flipY = base.flipY;
  texture.wrapS = ClampToEdgeWrapping;
  texture.wrapT = ClampToEdgeWrapping;
  texture.magFilter = NearestFilter;
  texture.minFilter = NearestFilter;
  texture.generateMipmaps = false;
  texture.userData.isCharacterVariantTexture = true;
  return { texture, ctx, cell: size / ATLAS_GRID };
}

function paint(ctx: CanvasRenderingContext2D, cells: readonly Swatch[], color: Hex, size: number): void {
  ctx.fillStyle = `#${color.toString(16).padStart(6, '0')}`;
  for (const [x, y] of cells) ctx.fillRect(x * size, y * size, size, size);
}

function isNpc(body: CharacterBody): body is NpcId {
  return body !== 'man' && body !== 'woman';
}

function hasMap(material: Material): material is Material & { map: Texture | null } {
  return 'map' in material;
}
