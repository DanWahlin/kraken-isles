import { CatmullRomCurve3, Vector3 } from 'three/webgpu';
import type { CameraShot } from './follow-camera';

/**
 * A flyover key: where the camera is and what it looks at (world space). `pace` scales the cruise
 * speed through the key (default 1), so a flight can hurry over open water and linger over the ship.
 */
export interface FlyKey extends CameraShot {
  pace?: number;
  /** What it looks at on a tall screen, where two landmarks side by side don't both fit. */
  tall?: { tx: number; ty: number; tz: number };
}

/** Steps of the spline used to measure it, and the baked flight's samples per second. */
const STEPS = 720;
const HZ = 60;
/** Seconds either side the baked motion is smoothed over: where the camera is, and where it looks. */
const EYE_SMOOTH = 1.5;
const GAZE_SMOOTH = 2.4;
/** A lift over the ground is held this long (s) either side, so the smoothing can't sink it back in. */
const LIFT_HOLD = 1.5;

/** The distance covered by a speed that eases from 0 to 1 (a smoothstep) over `r` 0..1. */
const ramp = (r: number) => r * r * r - (r * r * r * r) / 2;

/**
 * Progress along the flight (0..1) at normalized time `x` (0..1): eases up to a cruise, holds it, then
 * glides to a stop over the last stretch so the flight settles behind the captain instead of braking.
 * Speed and acceleration are continuous throughout.
 */
export function glide(x: number, accel = 0.14, decel = 0.34): number {
  const t = Math.min(1, Math.max(0, x));
  const v = 1 / (1 - accel / 2 - decel / 2);
  if (t < accel) return v * accel * ramp(t / accel);
  if (t > 1 - decel) return 1 - v * decel * ramp((1 - t) / decel);
  return v * (accel / 2 + t - accel);
}

/**
 * A low-pass over `half` seconds either side with no lag. It narrows smoothly to nothing at both
 * ends, so the first and last samples stay exact.
 */
function lowPass(a: Float64Array, half: number): Float64Array {
  const n = a.length - 1;
  const out = new Float64Array(n + 1);
  const full = half * HZ;
  for (let i = 0; i <= n; i++) {
    const e = Math.min(1, i / (full * 1.5), (n - i) / (full * 1.5));
    const r = full * e * e * (3 - 2 * e);
    let sum = a[i]!;
    let weight = 1;
    for (let j = 1; j < r; j++) {
      const q = 1 - (j / r) ** 2;
      const w = q * q * q;
      sum += w * (a[i - j]! + a[i + j]!);
      weight += 2 * w;
    }
    out[i] = sum / weight;
  }
  return out;
}

const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));

/**
 * A camera flight through keys (an island arrival), baked once when it's made. The eye follows a
 * centripetal Catmull-Rom spline at a speed set by each key's pace (eased at both ends). The gaze
 * turns from one key's subject to the next as a direction, never through a point, so it can't whip
 * round when the line between two subjects passes near the camera; keys that share a subject hold it.
 * Both are then low-passed, so speed, turns and stops have no corners. `floorAt` (the lowest the
 * camera may be at (x, z)) lifts the flight smoothly over anything too close. Sampling doesn't allocate.
 */
export class FlyoverPath {
  private readonly n: number;
  private readonly x: Float64Array;
  private readonly y: Float64Array;
  private readonly z: Float64Array;
  private readonly yaw: Float64Array;
  private readonly pitch: Float64Array;
  /** How far off the look-at point is (it reaches the last key's own, which the follow camera shares). */
  private readonly reach: Float64Array;
  readonly length: number;

  constructor(
    keys: readonly FlyKey[],
    readonly seconds: number,
    floorAt?: (x: number, z: number) => number,
  ) {
    if (keys.length < 2) throw new Error('A flyover needs at least two keys');
    const eye = new CatmullRomCurve3(
      keys.map((k) => new Vector3(k.x, k.y, k.z)),
      false,
      'centripetal',
    );
    const last = keys.length - 1;
    const pace = (i: number) => Math.max(0.05, keys[i]!.pace ?? 1);
    /** Normalized flight time at each of STEPS + 1 even steps of the spline parameter. */
    const clock = new Float64Array(STEPS + 1);
    const lengths = eye.getLengths(STEPS);
    this.length = lengths[STEPS]!;
    let time = 0;
    for (let j = 1; j <= STEPS; j++) {
      const k = ((j - 0.5) / STEPS) * last;
      const i = Math.min(last - 1, Math.floor(k));
      time += (lengths[j]! - lengths[j - 1]!) / (pace(i) + (pace(i + 1) - pace(i)) * (k - i));
      clock[j] = time;
    }
    for (let j = 1; j <= STEPS; j++) clock[j]! /= time || 1;

    const n = (this.n = Math.max(1, Math.round(seconds * HZ)));
    const track = () => new Float64Array(n + 1);
    const x = track();
    const y = track();
    const z = track();
    const u = track();
    const lift = track();
    const p = new Vector3();
    for (let i = 0, lo = 0; i <= n; i++) {
      const c = glide(i / n);
      while (lo < STEPS - 1 && clock[lo + 1]! <= c) lo++;
      const span = clock[lo + 1]! - clock[lo]!;
      u[i] = Math.min(1, (lo + (span > 0 ? (c - clock[lo]!) / span : 0)) / STEPS);
      eye.getPoint(u[i]!, p);
      x[i] = p.x;
      y[i] = p.y;
      z[i] = p.z;
      // The two ends are where they're put: the first view, and the follow camera's own rest.
      if (floorAt && i > 0 && i < n) lift[i] = Math.max(0, floorAt(p.x, p.z) - p.y);
    }
    if (floorAt) {
      const hold = Math.round(LIFT_HOLD * HZ);
      for (let i = 0; i <= n; i++) {
        let most = 0;
        for (let j = Math.max(0, i - hold); j <= Math.min(n, i + hold); j++) most = Math.max(most, lift[j]!);
        // Nothing at the very ends, so they stay put.
        y[i]! += most * Math.min(1, i / hold, (n - i) / hold);
      }
    }
    this.x = lowPass(x, EYE_SMOOTH);
    this.y = lowPass(y, EYE_SMOOTH);
    this.z = lowPass(z, EYE_SMOOTH);

    const yaw = track();
    const pitch = track();
    const reach = track();
    for (let i = 0, segment = -1, turn = 0; i <= n; i++) {
      const at = u[i]! * last;
      const k = Math.min(last - 1, Math.floor(at));
      const f = at - k;
      const a = keys[k]!;
      const b = keys[k + 1]!;
      const ax = a.tx - this.x[i]!;
      const ay = a.ty - this.y[i]!;
      const az = a.tz - this.z[i]!;
      const bx = b.tx - this.x[i]!;
      const by = b.ty - this.y[i]!;
      const bz = b.tz - this.z[i]!;
      const from = Math.atan2(ax, az);
      const apart = Math.atan2(bx, bz) - from;
      // The short way round, chosen as the segment starts and kept to its end.
      turn = k === segment ? turn + wrap(apart - turn) : wrap(apart);
      segment = k;
      const heading = from + turn * f;
      yaw[i] = i ? yaw[i - 1]! + wrap(heading - yaw[i - 1]!) : heading;
      const up = Math.atan2(ay, Math.hypot(ax, az));
      pitch[i] = up + (Math.atan2(by, Math.hypot(bx, bz)) - up) * f;
      reach[i] = Math.hypot(ax, ay, az) ** (1 - f) * Math.hypot(bx, by, bz) ** f;
    }
    this.yaw = lowPass(yaw, GAZE_SMOOTH);
    this.pitch = lowPass(pitch, GAZE_SMOOTH);
    this.reach = lowPass(reach, GAZE_SMOOTH);
  }

  /** Writes the shot `time` seconds in to `out`; returns true once the flight has landed. */
  sample(time: number, out: CameraShot): boolean {
    const q = Math.min(this.n, Math.max(0, (time / this.seconds) * this.n));
    const i = Math.min(this.n - 1, Math.floor(q));
    const f = q - i;
    out.x = this.x[i]! + (this.x[i + 1]! - this.x[i]!) * f;
    out.y = this.y[i]! + (this.y[i + 1]! - this.y[i]!) * f;
    out.z = this.z[i]! + (this.z[i + 1]! - this.z[i]!) * f;
    const yaw = this.yaw[i]! + (this.yaw[i + 1]! - this.yaw[i]!) * f;
    const pitch = this.pitch[i]! + (this.pitch[i + 1]! - this.pitch[i]!) * f;
    const reach = this.reach[i]! + (this.reach[i + 1]! - this.reach[i]!) * f;
    const flat = Math.cos(pitch) * reach;
    out.tx = out.x + Math.sin(yaw) * flat;
    out.ty = out.y + Math.sin(pitch) * reach;
    out.tz = out.z + Math.cos(yaw) * flat;
    return time >= this.seconds;
  }
}
