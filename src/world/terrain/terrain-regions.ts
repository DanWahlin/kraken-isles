import { float, positionWorld, saturate, smoothstep, vec2 } from 'three/tsl';

// TSL's fluent typings don't cover every mixed scalar/vector graph used by the terrain shader.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyNode = any;

/** What an island's terrain masks can read: the ground's world position and height, and its bake. */
export interface TerrainRegionContext {
  /** The ground's world position (vec3 node). */
  readonly P: AnyNode;
  /** Its height (`P.y`). */
  readonly y: AnyNode;
  /** The baked grass mask (0-1). */
  readonly grassMask: AnyNode;
  /** The ground normal's up component (1 flat, 0 sheer). */
  readonly up: AnyNode;
  /** A broad 0-1 noise (features tens of metres across) that doesn't stretch on steep faces. */
  readonly noise: AnyNode;
  /** Drawn small on the opening's chart (masks may reach farther there). */
  readonly miniature: boolean;
}

/**
 * The places an island paints its ground differently, each a 0-1 TSL mask in world space. The shared
 * terrain material owns the looks; an island only says where they go. Leave out what it doesn't have.
 */
export interface TerrainRegionMasks {
  /** Lived-in village ground: lawns with fine turf, worn earth where the sand is trodden. */
  villageGround?: AnyNode;
  /** Footpaths drawn in the shader over the baked sand (worn earth, not beach). */
  paths?: AnyNode;
  /** One big smooth grassy hill: no height bands or strata, scrub on top, cliff colour only when sheer. */
  grassHill?: AnyNode;
  /** Other grassy slopes that keep cliff colouring off all but the near-sheer faces. */
  grassySlopes?: AnyNode;
  /** A sea cave's dark mouth in the cliff. */
  cave?: AnyNode;
  /** A pale patch of bare sand inland (a camp). */
  campSand?: AnyNode;
  /** Summer-dry golden grass instead of lush green. */
  dryGrass?: AnyNode;
  /** A town's ground: bare ground there is trodden earth, not pale sand. */
  town?: AnyNode;
  /** Sunlit bluffs with their own warm cliff colouring, scrub and light. */
  bluff?: AnyNode;
  /** A pale limestone ridge with soft bedding and dark-green maquis on its ledges. */
  limestoneRidge?: AnyNode;
  /** Wet, mossy basalt: dark columned faces with moss on every ledge (Thousand-Bough's cliffs). */
  basalt?: AnyNode;
  /** A forest floor under trees: a moss carpet (with the island's forest flowers) instead of meadow. */
  forestFloor?: AnyNode;
  /**
   * Fluted green walls (Keelhaven): steep faces keep their plant cover; rock shows only in streaks,
   * gullies, overhangs and the sea-cliff band.
   */
  paliWall?: AnyNode;
  /**
   * Red desert sandstone (Sunspire's tables and sea cliffs): warm banded stone with pale beds, in
   * place of the grey-brown rock and cliff colours, wherever the bake has cliff or rock.
   */
  redRock?: AnyNode;
  /**
   * A desert's open floor (Sunspire): golden sand in broad drifts of tone with wind ripples, in place
   * of pale beach sand, wherever the bake has neither grass, rock nor cliff.
   */
  desertSand?: AnyNode;
  /**
   * White chalk (Inkwell's sea cliffs, bluff walls and terrace risers): pale stone with soft grey
   * beds, in place of the grey-brown rock and cliff colours, wherever the bake has cliff or rock.
   */
  chalk?: AnyNode;
  /**
   * Young volcanic rock (Tidewheel's ring wall, ledges and risers): near-black stone with rust and
   * sulphur streaks, in place of the grey-brown rock and cliff colours, wherever the bake has cliff or
   * rock.
   */
  lavaRock?: AnyNode;
  /**
   * Black volcanic sand and cinder ground (Tidewheel's beach and crater floor), in place of pale beach
   * sand and most of the turf's green, wherever the bake has neither rock nor cliff.
   */
  blackSand?: AnyNode;
}

export type TerrainRegionKey = keyof TerrainRegionMasks;

/** An island's terrain regions, built once per material from the context. */
export type TerrainRegions = (ctx: TerrainRegionContext) => TerrainRegionMasks;

const REGION_KEYS: readonly TerrainRegionKey[] = [
  'villageGround',
  'paths',
  'grassHill',
  'grassySlopes',
  'cave',
  'campSand',
  'dryGrass',
  'town',
  'bluff',
  'limestoneRidge',
  'basalt',
  'forestFloor',
  'paliWall',
  'redRock',
  'desertSand',
  'chalk',
  'lavaRock',
  'blackSand',
];

/** The merged masks, and which of them any island has: a look nobody has stays out of the shader. */
export interface CombinedTerrainRegions extends Required<TerrainRegionMasks> {
  has(...keys: readonly TerrainRegionKey[]): boolean;
}

/**
 * The islands' masks merged into one set: each region is the max of the islands that have it (the
 * islands lie apart, so they don't overlap), a lone island's own node as is, or 0 where none has it
 * (`has` is false there).
 */
export function combineTerrainRegions(
  regions: readonly TerrainRegions[],
  ctx: TerrainRegionContext,
): CombinedTerrainRegions {
  const built = regions.map((region) => region(ctx));
  const out = {} as Record<TerrainRegionKey, AnyNode>;
  const present = new Set<TerrainRegionKey>();
  for (const key of REGION_KEYS) {
    const nodes = built.map((masks) => masks[key]).filter((node) => node !== undefined);
    if (nodes.length > 0) present.add(key);
    out[key] = nodes.length === 0 ? float(0) : nodes.reduce((a, b) => a.max(b));
  }
  return { ...out, has: (...keys) => keys.some((key) => present.has(key)) };
}

/** 1 within `inner` metres of the segment a → b (in XZ), easing to 0 by `outer`. */
export function segmentMaskNode(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  inner: number,
  outer: number,
  world: AnyNode = positionWorld,
): AnyNode {
  const p = vec2(world.x, world.z);
  const a = vec2(ax, az);
  const ba = vec2(bx - ax, bz - az);
  const pa = p.sub(a);
  const t = saturate(pa.dot(ba).div((bx - ax) * (bx - ax) + (bz - az) * (bz - az)));
  return float(1).sub(smoothstep(inner, outer, pa.sub(ba.mul(t)).length()));
}
