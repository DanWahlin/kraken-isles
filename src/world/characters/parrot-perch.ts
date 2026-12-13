import { MathUtils, Quaternion, Euler, Vector3, type BufferGeometry, type Mesh } from 'three/webgpu';

const NECK = new Vector3(0.055, 0.225, 0.16);
const TURN = new Quaternion();
const ANGLES = new Euler();
const V = new Vector3();
const REST = new Vector3();
const POSE_ATTRIBUTES = ['position', 'normal'] as const;

/**
 * The kit bird has no bones. Pose a private copy of the active captain's bird in short bursts.
 * The feet stay on the perch, and the head, eyes and beak all turn around the same neck.
 */
export class ParrotPerch {
  private readonly source: BufferGeometry;
  private readonly weight: Float32Array;
  private delay = 2.5;
  private elapsed = 0;
  private step = 0;
  private direction = 1;
  private active = false;

  constructor(private readonly bird: Mesh) {
    this.source = bird.geometry;
    const pose = this.source.clone();
    bird.geometry = pose;
    const p = pose.getAttribute('position');
    this.weight = new Float32Array(p.count);
    for (let i = 0; i < p.count; i++) {
      // In the baked bird's metres, +z is towards the beak and -z towards the tail.
      const y = p.getY(i);
      const z = p.getZ(i);
      this.weight[i] =
        z < 0 ? -MathUtils.smoothstep(-z, 0.23, 0.42) : MathUtils.smoothstep(y + z * 0.6, 0.23, 0.34);
    }
    pose.computeBoundingSphere();
    pose.boundingSphere!.radius += 0.14;
  }

  notice(side: number): void {
    if (this.active) return;
    this.direction = side < 0 ? -1 : 1;
    this.delay = 0;
  }

  update(dt: number, reduced: boolean): void {
    if (reduced) {
      if (this.active) this.reset();
      return;
    }
    if (!this.active) {
      this.delay -= dt;
      if (this.delay > 0) return;
      this.active = true;
    }
    this.elapsed += dt;
    if (this.elapsed >= 1.9) {
      this.direction *= -1;
      return this.reset();
    }
    this.step += dt;
    if (this.step < 1 / 30) return;
    const t = this.elapsed;
    const held = t >= 0.55 && t <= 0.85 && t - this.step >= 0.55;
    this.step = 0;
    if (held) return;
    const turn = MathUtils.smoothstep(t, 0, 0.35) * (1 - MathUtils.smoothstep(t, 1.05, 1.7));
    const tilt = MathUtils.smoothstep(t, 0.25, 0.55) * (1 - MathUtils.smoothstep(t, 0.85, 1.25));
    const flick = Math.sin(MathUtils.clamp((t - 1.25) / 0.65, 0, 1) * Math.PI);
    TURN.setFromEuler(
      ANGLES.set(tilt * 0.12, this.direction * turn * 0.46, -this.direction * tilt * 0.25, 'YXZ'),
    );
    this.pose(flick * flick);
  }

  reset(): void {
    this.delay = 5 + Math.random() * 5;
    if (!this.active) return;
    this.active = false;
    this.elapsed = this.step = 0;
    for (const name of POSE_ATTRIBUTES) {
      const attr = this.bird.geometry.getAttribute(name);
      if (!attr) continue;
      attr.array.set(this.source.getAttribute(name).array);
      attr.needsUpdate = true;
    }
  }

  private pose(flick: number): void {
    const g = this.bird.geometry;
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const rest = this.source.getAttribute('position');
    const normal = this.source.getAttribute('normal');
    for (let i = 0; i < this.weight.length; i++) {
      const w = this.weight[i]!;
      if (!w) continue;
      REST.fromBufferAttribute(rest, i);
      if (w < 0) {
        p.setY(i, REST.y - w * flick * 0.052);
        continue;
      }
      V.copy(REST)
        .sub(NECK)
        .applyQuaternion(TURN)
        .add(NECK)
        .lerp(REST, 1 - w);
      p.setXYZ(i, V.x, V.y, V.z);
      if (normal && n) {
        REST.fromBufferAttribute(normal, i);
        V.copy(REST)
          .applyQuaternion(TURN)
          .lerp(REST, 1 - w);
        n.setXYZ(i, V.x, V.y, V.z);
      }
    }
    p.needsUpdate = true;
    if (n) n.needsUpdate = true;
  }

  dispose(): void {
    this.bird.geometry.dispose();
    this.bird.geometry = this.source;
  }
}
