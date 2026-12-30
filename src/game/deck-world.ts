import type { DeckPlan } from '../world/ship/deck-plan';
import { sheerHeightAt } from '../world/ship/lines';
import { smoothstep } from '../util/math';
import { CollisionWorld } from './collision';

/** The captain's radius aboard: slimmer than ashore, for the ways between the guns and the masts. */
export const DECK_RADIUS = 0.2;
/** Over the sheer, the rails: the camera keeps over them. */
const RAIL = 0.3;
/** Past the walk's edge the bulwarks stand to here (m out), and the camera's floor is the sea's from here. */
const BULWARK = 0.8;
const OFFBOARD = 2.6;
/** Inboard of the rails the floor starts to rise this far off (m). */
const RAMP = 0.8;

/**
 * The ship's deck as a walker's world, in the ship's own coordinates (+x port, +z the bow, y over her
 * waterline), so the captain walks her the way he walks an island while her matrix carries him.
 */
export class DeckWorld extends CollisionWorld {
  constructor(private readonly plan: DeckPlan) {
    super({
      ground: {
        heightAt: plan.heightAt,
        normalAt: (_x, _z, out) => {
          out[0] = 0;
          out[1] = 1;
          out[2] = 0;
          return out;
        },
        masksAt: () => ({ sand: 0, grass: 0, rock: 0, cliff: 0 }),
      },
      circles: plan.circles,
      boxes: plan.boxes.map((b) => ({ ...b, rot: 0 })),
    });
  }

  /** Also keeps him inside her bulwarks: he slides along them as she narrows. */
  override pushOut(p: { x: number; z: number }, r: number, y?: number): boolean {
    const hit = super.pushOut(p, r, y);
    const x = p.x;
    const z = p.z;
    p.z = Math.min(this.plan.maxZ - r, Math.max(this.plan.minZ + r, p.z));
    const w = Math.max(0, this.plan.halfWidthAt(p.z) - r);
    p.x = Math.min(w, Math.max(-w, p.x));
    return hit || x !== p.x || z !== p.z;
  }

  /**
   * How high the follow camera keeps at (x, z): over the deck, eased up over her rails and down to the
   * sea outside them, so it rides over a rail behind you. Null off the ship.
   */
  floorAt(x: number, z: number): number | null {
    const { minZ, maxZ, halfWidthAt, levelAt } = this.plan;
    const along = Math.min(maxZ, Math.max(minZ, z));
    // How far past the walk's edge, inboard negative.
    const out = Math.max(Math.abs(x) - halfWidthAt(along), minZ - z, z - maxZ);
    if (out > OFFBOARD) return null;
    const rail = sheerHeightAt(along) + RAIL;
    if (out > BULWARK) return rail * (1 - smoothstep(BULWARK, OFFBOARD, out));
    const deck = levelAt(z);
    return deck + Math.max(0, rail - deck) * smoothstep(-RAMP, 0.2, out);
  }
}
