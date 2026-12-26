import { describe, expect, it } from 'vitest';
import { ISLAND_LIST, type IslandId } from '../islands/registry';
import { coveHeight } from '../world/terrain/cove-height';
import { guildcrestHeight } from '../world/islands/guildcrest/height';
import { inkwellHeight } from '../world/islands/inkwell/height';
import { keelhavenHeight } from '../world/islands/keelhaven/height';
import { meridianHeight } from '../world/islands/meridian';
import { sunspireHeight } from '../world/islands/sunspire/height';
import { thousandBoughHeight } from '../world/islands/thousand-bough/height';
import { tidewheelHeight } from '../world/islands/tidewheel/height';
import { arrivalFlight, landingShotFor } from './arrivals';
import { FLIGHT_HZ, flightShots } from './flight-test-support';
import { filmFov, type CameraShot } from './follow-camera';

const GROUND: Record<IslandId, (x: number, z: number) => number> = {
  anchorage: coveHeight,
  meridian: meridianHeight,
  'thousand-bough': thousandBoughHeight,
  keelhaven: keelhavenHeight,
  guildcrest: guildcrestHeight,
  sunspire: sunspireHeight,
  inkwell: inkwellHeight,
  tidewheel: tidewheelHeight,
};

type V = readonly number[];
const DEG = 180 / Math.PI;
/** Differences are taken over this many frames either side (0.1 s). */
const SPAN = 3;

/** The rate of change of a track of vectors, per second. */
function rate(a: readonly V[]): V[] {
  const n = a.length - 1;
  return a.map((_, i) => {
    const lo = a[Math.max(0, i - SPAN)]!;
    return a[Math.min(n, i + SPAN)]!.map((v, k) => ((v - lo[k]!) * FLIGHT_HZ) / (2 * SPAN));
  });
}

const cross = (a: V, b: V): V => [
  a[1]! * b[2]! - a[2]! * b[1]!,
  a[2]! * b[0]! - a[0]! * b[2]!,
  a[0]! * b[1]! - a[1]! * b[0]!,
];
const most = (a: readonly V[]) => Math.max(...a.map((v) => Math.hypot(...v)));

/** The worst a flight does to the eye (m/s², m/s³) and to the view (deg/s, deg/s², pitch in degrees). */
function motion(shots: readonly CameraShot[]) {
  const accel = rate(rate(shots.map((s) => [s.x, s.y, s.z])));
  const view = shots.map((s): V => {
    const d = [s.tx - s.x, s.ty - s.y, s.tz - s.z];
    const l = Math.hypot(...d);
    return d.map((v) => v / l);
  });
  const turn = rate(view).map((r, i) => cross(view[i]!, r).map((v) => v * DEG));
  const pitch = view.map((v) => Math.asin(v[1]!) * DEG);
  return {
    accel: most(accel),
    jerk: most(rate(accel)),
    turn: most(turn),
    turnAccel: most(rate(turn)),
    down: Math.min(...pitch),
    up: Math.max(...pitch),
  };
}

const SCREENS = { 'on a wide screen': 16 / 9, 'on a phone': 390 / 844 };

const FLIGHTS = ISLAND_LIST.flatMap((e) => {
  const ends = e.arrival.landingShot ? [true, false] : [false];
  const flights = e.arrival.fromChart ? [false, true] : [false];
  return flights.flatMap((chart) =>
    ends.flatMap((holds) =>
      Object.entries(SCREENS).map(([screen, aspect]) => ({
        name: `${e.id}${chart ? ' from the chart' : ''}${holds ? ' to its landing shot' : ''}, ${screen}`,
        id: e.id,
        shots: flightShots(arrivalFlight(e.arrival, chart), e.quay, holds, aspect),
      })),
    ),
  );
});

describe.each(FLIGHTS)('the arrival flight: $name', ({ id, shots }) => {
  it('moves and turns like a film camera, with no jerk, whip or steep look down', () => {
    const m = motion(shots);
    expect(m.turn, 'view turn, deg/s').toBeLessThan(32);
    expect(m.turnAccel, 'turn acceleration, deg/s²').toBeLessThan(25);
    expect(m.accel, 'acceleration, m/s²').toBeLessThan(42);
    expect(m.jerk, 'jerk, m/s³').toBeLessThan(60);
    expect(m.down, 'pitch').toBeGreaterThan(-35);
    expect(m.up, 'pitch').toBeLessThan(15);
  });

  it('keeps clear of the ground and the sea', () => {
    // The last four seconds come down to the captain on the quay.
    for (const [i, s] of shots.slice(0, -4 * FLIGHT_HZ).entries())
      expect(s.y - Math.max(0, GROUND[id](s.x, s.z)), `${(i / FLIGHT_HZ).toFixed(1)} s`).toBeGreaterThan(3.5);
  });
});

describe.each(ISLAND_LIST.filter((e) => e.arrival.landingShot))('the landing shot on a phone: $id', (e) => {
  it('has the captain and the landmark in the picture', () => {
    const aspect = 390 / 844;
    const l = landingShotFor(e.arrival, e.quay, aspect)!;
    const across = Math.atan(Math.tan((filmFov(55, aspect) * Math.PI) / 360) * aspect) * DEG;
    const look = Math.atan2(l.tx - l.x, l.tz - l.z);
    const captain = Math.atan2(e.quay.x - l.x, e.quay.z - l.z);
    const off = Math.abs(Math.atan2(Math.sin(captain - look), Math.cos(captain - look))) * DEG;
    // His hat's half-width is about 3 degrees here.
    expect(off).toBeLessThan(across - 3);
  });

  it('is the wide shot unchanged on a wide screen', () => {
    expect(landingShotFor(e.arrival, e.quay, 16 / 9)).toBe(e.arrival.landingShot);
  });
});
