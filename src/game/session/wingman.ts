import { Vector3, type Camera, type Object3D } from 'three/webgpu';
import type { Character } from '../../world/characters';
import { ParrotFlight, type FlightView } from '../../world/characters/parrot-flight';
import { world } from '../../engine/uniforms';
import type { Interactable } from '../interaction';

/** What Wingman flies by: the captain and the camera, and where he's wanted. */
export interface WingmanView {
  captain: Vector3;
  height: number;
  eye: Vector3;
  /** The way the captain faces, when Wingman hovers ahead to talk (his welcome). */
  ahead: { x: number; z: number } | null;
  /** The swimming captain's travel, when Wingman escorts a swim. */
  travel: { x: number; z: number } | null;
}

/** Wingman, the parrot on the captain's shoulder: he leaves it to talk, to celebrate, and for a swim. */
export type Wingman = ReturnType<typeof createWingman>;

export function createWingman(hero: Character, scene: Object3D, camera: Camera) {
  const flight = ParrotFlight.attach(hero.group, scene);
  let noticed: string | undefined;
  const view: WingmanView = {
    captain: new Vector3(),
    height: hero.capsule.height,
    eye: new Vector3(),
    ahead: null,
    travel: null,
  };
  const look = () => {
    hero.group.getWorldPosition(view.captain);
    camera.getWorldPosition(view.eye);
  };
  return {
    /** The parrot's flight, or null when the hero has no parrot. */
    flight,
    view,
    /** Off the shoulder, by where the captain and the camera are now (set `view.ahead` first). */
    takeOff(): void {
      if (!flight) return;
      look();
      flight.takeOff(view as FlightView);
    },
    update(dt: number, focus?: Interactable | null): void {
      if (!flight) return;
      if (flight.phase === 'perched') {
        let side = 0;
        if (focus && focus.id !== noticed) {
          const { position, rotation } = hero.group;
          side =
            (focus.x - position.x) * Math.cos(rotation.y) - (focus.z - position.z) * Math.sin(rotation.y);
          if (side === 0) side = 1;
        }
        noticed = focus?.id;
        flight.updatePerch(dt, world.reducedMotion.value > 0.5, side);
        return;
      }
      look();
      flight.update(dt, view);
    },
  };
}
