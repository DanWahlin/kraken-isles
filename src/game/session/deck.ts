import { Vector3 } from 'three/webgpu';
import type { InputState } from '../../engine/input';
import type { IslesAudio } from '../../audio';
import { wrapAngle } from '../../util/math';
import type { Character } from '../../world/characters';
import type { Brigantine } from '../../world/ship';
import type { Tier } from '../../world/contracts';
import { BRIGANTINE_MASTS, GAFF_SAIL } from '../../world/ship/brigantine-rig';
import { deckPlan } from '../../world/ship/deck-plan';
import type { CollisionWorld } from '../collision';
import { DECK_RADIUS, DeckWorld } from '../deck-world';
import type { CameraRig, CameraWorld, FollowCamera } from '../follow-camera';
import type { Helm } from '../helm';
import type { Hud } from '../hud';
import { PlayerController } from '../player-controller';

const DECK_RIG: CameraRig = {
  minDist: 1.8,
  maxDist: 9,
  dist: 4.4,
  pivotY: 1.35,
  pitchMin: -0.35,
  pitchMax: 1.25,
  pitch: 0.2,
  recenterDelay: 1.6,
  recenterRate: 1.4,
  fov: 55,
  ringRadius: 0,
  ringClear: 0,
};
const DECK_HELP =
  '<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> walk the deck · <kbd>Shift</kbd> run<br>' +
  'drag <kbd>mouse</kbd> look · wheel zoom · <kbd>E</kbd> at the wheel to steer';

/** How near the wheel's stand (m) you take the wheel from. */
const WHEEL_REACH = 1.7;
/** Where you stand when you've lashed it, to starboard (m). */
const STAND_OFF = 1.45;
/** The look ahead for land with nobody steering: this far off the bow (m), and how shallow counts. */
const LOOKOUT = [40, 80, 120] as const;
/** Seconds between looks. */
const LOOK_EVERY = 0.5;
const SHOAL = -4;
const STEP = 0.72;
/** How far aft and forward the camera goes (ship-local z). */
const CAMERA_AFT = -11.6;
const CAMERA_FORE = 10.7;
/** A mast this near (m) the line from you back to the camera turns the view off it, this fast (rad/s). */
const MAST_CLEAR = 0.4;
const MAST_TURN = 2.6;

export interface DeckHost {
  hud: Hud;
  hero: Character;
  cam: FollowCamera;
  helm: Helm;
  ship: Pick<Brigantine, 'group' | 'anchors' | 'dynamics'>;
  tier: Tier;
  audio: IslesAudio | null;
  /** The sea and the islands round her, for the camera and the lookout. */
  world: Pick<CollisionWorld, 'groundAt' | 'groundUnder' | 'waterAt' | 'ground'>;
  /** A harbour's close: the crew won't let her run on in. */
  nearHarbour(): boolean;
  /** Puts the captain back at the helm, with its camera and its help. */
  atWheel(snap: boolean): void;
}

/**
 * Walking the deck under way (issue 18). You lash the wheel and she holds her course; you walk in her
 * own coordinates (`DeckWorld`), a child of her group, so her roll and her turns carry you. The crew
 * takes in sail if land or a harbour comes up while nobody's steering.
 */
export type Deck = ReturnType<typeof createDeck>;

export function createDeck(host: DeckHost) {
  const { hud, hero, cam, helm, ship, world } = host;
  const dyn = ship.dynamics;
  const deck = new DeckWorld(deckPlan(host.tier));
  const walker = new PlayerController({ radius: DECK_RADIUS, runSpeed: 3.4 });
  const step = {} as InputState;
  const feet = new Vector3();
  let on = false;
  let hoveTo = false;
  let lookIn = 0;
  let lastHeading = 0;
  let stride = 0;

  /** (x, z) in the world, in the ship's coordinates (her roll left out: it's a camera's question). */
  const local = { x: 0, z: 0 };
  const toLocal = (x: number, z: number) => {
    const dx = x - ship.group.position.x;
    const dz = z - ship.group.position.z;
    const s = Math.sin(dyn.pose.heading);
    const c = Math.cos(dyn.pose.heading);
    local.x = c * dx - s * dz;
    local.z = s * dx + c * dz;
    return local;
  };
  const floorAt = (x: number, z: number): number | null => {
    const l = toLocal(x, z);
    const y = deck.floorAt(l.x, l.z);
    return y === null ? null : y + ship.group.position.y;
  };
  /** The follow camera aboard: lifted over the deck and the rails, out of the masts and the gaff sail. */
  const cameraWorld: CameraWorld = {
    cameraCeilingAt: (_x, y) => y,
    // It rides over what's under it (`groundUnder`) rather than stopping short of it.
    groundAt: (x, z, y) => (floorAt(x, z) === null ? world.groundAt(x, z, y) : -Infinity),
    groundUnder: (x, z, y) => floorAt(x, z) ?? world.groundUnder(x, z, y),
    // The hull keeps the sea off the deck.
    waterAt: (x, z, t) => (floorAt(x, z) === null ? world.waterAt(x, z, t) : -Infinity),
    cameraBlockedAt(x, y, z) {
      const l = toLocal(x, z);
      // Not past her taffrail or her stem, whose high bulwarks would hide you.
      if (l.z < CAMERA_AFT || l.z > CAMERA_FORE) return true;
      for (const m of MASTS) if (Math.hypot(l.x, l.z - m.z) < m.radius + 0.15) return true;
      return (
        helm.trim > 0.05 &&
        y - ship.group.position.y > GAFF_SAIL.foot - 0.2 &&
        l.z > GAFF_SAIL.z0 - 0.2 &&
        l.z < GAFF_SAIL.z1 &&
        l.x > -0.3 &&
        l.x < 0.7
      );
    },
    sightBlockedAt: () => false,
  };

  const landAhead = (): boolean => {
    const { x, z, heading } = dyn.pose;
    const s = Math.sin(heading);
    const c = Math.cos(heading);
    for (const d of LOOKOUT) if (world.ground.heightAt(x + s * d, z + c * d) > SHOAL) return true;
    return false;
  };

  /** Turns the view until no mast stands between you and the camera. */
  function clearMasts(dt: number): void {
    const yaw = cam.yaw - dyn.pose.heading;
    const bx = -Math.sin(yaw);
    const bz = -Math.cos(yaw);
    for (const m of MASTS) {
      const mz = m.z - walker.z;
      const back = -walker.x * bx + mz * bz;
      if (back < 0.1 || back > DECK_RIG.dist) continue;
      // How far the mast stands to one side of the line, and which.
      const side = -walker.x * bz - mz * bx;
      const near = 1 - Math.abs(side) / (m.radius + MAST_CLEAR);
      if (near > 0) cam.yaw = wrapAngle(cam.yaw - (side < 0 ? -1 : 1) * MAST_TURN * near * dt);
    }
  }

  /** Lashes the wheel and steps back from it (the caller has checked that you may). */
  function leaveWheel(): void {
    on = true;
    hoveTo = false;
    stride = 0;
    lastHeading = dyn.pose.heading;
    // To starboard of it: the gaff sail bellies to port.
    const a = ship.anchors.helm;
    walker.teleport(deck, a.x - STAND_OFF, a.z + 0.5, a.heading, a.y);
    hero.setGrip(null);
    hero.play('idle');
    cam.setRig(DECK_RIG);
    cam.yaw = lastHeading;
    hud.setHelp(DECK_HELP);
    hud.toast('You lash the wheel. She’ll hold her course while you walk the deck.', 4);
  }

  /** Back at the helm, from wherever you are on deck: E at the wheel, or at once (`snap`) for a battle. */
  function takeWheel(snap = false): void {
    if (!on) return;
    on = false;
    host.atWheel(snap);
  }

  const atWheel = () => {
    const a = ship.anchors.helm;
    return Math.hypot(walker.x - a.x, walker.z - a.z) < WHEEL_REACH;
  };

  /** One frame on deck, before the follow camera. */
  function update(dt: number, s: InputState): void {
    if (!hoveTo && helm.trim > 0 && (lookIn -= dt) <= 0) {
      lookIn = LOOK_EVERY;
      if (host.nearHarbour() || landAhead()) {
        hoveTo = true;
        hud.toast('Land ahead, Captain! The crew’s taking in sail.', 5);
      }
    }
    helm.update(dt, 0, hoveTo ? -1 : 0, dyn);

    // The view turns with her, so a turn doesn't swing the deck round under you.
    const heading = dyn.pose.heading;
    cam.yaw = wrapAngle(cam.yaw + wrapAngle(heading - lastHeading));
    lastHeading = heading;

    clearMasts(dt);
    const n = Math.max(1, Math.ceil(dt * 60));
    Object.assign(step, s);
    for (let i = 0; i < n; i++) {
      step.jump = s.jump && i === 0;
      walker.step(dt / n, step, cam.yaw - heading, deck, 0);
      if (walker.landed) stride = STEP;
    }
    hero.group.position.set(walker.x, walker.y, walker.z);
    hero.group.rotation.set(0, walker.heading, 0);
    // No foot planting: a foot planted in the world would drag behind a ship under way.
    grounding.mode = walker.mode;
    grounding.verticalSpeed = walker.vy;
    grounding.landed = walker.landed;
    hero.setGrounding(grounding);
    hero.setSpeed(walker.speed);
    feet.set(walker.x, walker.y, walker.z).applyQuaternion(ship.group.quaternion).add(ship.group.position);
    if (walker.mode === 'ground' && (stride += walker.speed * dt) > STEP) {
      stride -= STEP;
      host.audio?.sfx.footstep('wood', feet);
    }
  }
  const grounding = { mode: walker.mode, verticalSpeed: 0, landed: false };

  return {
    leaveWheel,
    takeWheel,
    update,
    /** Off the ship: nothing's put back (the caller places the captain). */
    end(): void {
      on = false;
    },
    get on(): boolean {
      return on;
    },
    /** What E does here, or null. */
    get prompt(): string | null {
      return on && atWheel() ? 'Take the wheel' : null;
    },
    /** For the follow camera: your feet and the way you face in the world, and what it keeps out of. */
    feet,
    get heading(): number {
      return walker.heading + dyn.pose.heading;
    },
    get walking(): boolean {
      return walker.speed > 0.3;
    },
    cameraWorld,
    /** Where you are on deck, in her coordinates (tests). */
    walker,
  };
}

const MASTS = Object.values(BRIGANTINE_MASTS);
