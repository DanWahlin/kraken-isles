import { arrivalKeys, landingShotFor, type IslandArrival } from './arrivals';
import { FlyoverPath } from './flyover';
import { FollowCamera, type CameraShot } from './follow-camera';

/** The height (m) of a quay's deck, near enough for every island. */
const QUAY_Y = 2.4;
/** Frames a second an arrival flight is sampled at in the tests. */
export const FLIGHT_HZ = 60;

/**
 * An arrival flight as it plays, frame by frame: the baked curve itself (it rounds the corners between
 * its keys), down to the landing shot, or to the follow camera behind the captain on the quay.
 */
export function flightShots(
  arrival: IslandArrival,
  quay: { x: number; z: number; heading: number },
  holdsLanding = !!arrival.landingShot,
  aspect = 16 / 9,
): CameraShot[] {
  const blank = (): CameraShot => ({ x: 0, y: 0, z: 0, tx: 0, ty: 0, tz: 0 });
  const rest = new FollowCamera().restPose({ ...quay, y: QUAY_Y }, quay.heading, blank());
  const path = new FlyoverPath(
    arrivalKeys(arrival, rest, { landing: landingShotFor(arrival, quay, aspect), holdsLanding, aspect }),
    arrival.seconds,
  );
  return Array.from({ length: arrival.seconds * FLIGHT_HZ + 1 }, (_, i) => {
    const shot = blank();
    path.sample(i / FLIGHT_HZ, shot);
    return shot;
  });
}
