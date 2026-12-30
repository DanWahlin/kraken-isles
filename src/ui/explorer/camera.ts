import type { OrthographicCamera } from 'three/webgpu';
import type { CameraShot, StoryStep } from '../../learn/explorer';
import { lerp, smoothstep } from '../../util/math';

export interface View {
  yaw: number;
  pitch: number;
  zoom: number;
}

export const shots: Record<CameraShot, View> = {
  front: { yaw: 0, pitch: 0, zoom: 1 },
  scenic: { yaw: 0.34, pitch: 0.26, zoom: 1 },
  left: { yaw: -0.56, pitch: 0.22, zoom: 1.08 },
  right: { yaw: 0.56, pitch: 0.22, zoom: 1.08 },
};

function endView(step: StoryStep) {
  return shots[step.camera ?? (step.focus === 'swap' ? 'right' : 'front')];
}

/** Sample the narration clock directly so pausing, seeking and replay use the same path. */
export function storyView(
  steps: StoryStep[],
  index: number,
  time: number,
  reveal: number,
  motion: boolean,
  preview = false,
): View {
  const step = steps[index];
  const to = endView(step);
  if (!motion) return step.camera ? to : shots.front;
  if (preview) return to;
  const from = index === 0 ? shots.front : endView(steps[index - 1]);
  if (from === to) return to;
  const amount = step.camera || step.focus === 'swap' ? smoothstep(0, 1, reveal) : smoothstep(0, 1.5, time);
  if (amount === 0) return from;
  if (amount === 1) return to;
  return {
    yaw: lerp(from.yaw, to.yaw, amount),
    pitch: lerp(from.pitch, to.pitch, amount),
    zoom: lerp(from.zoom, to.zoom, amount),
  };
}

// Keep the diagram and the renderer on the same orthographic projection (800 × 450).
const units = 50;
export const halfWidth = 400 / units;
export const halfHeight = 225 / units;
const centreY = (zoom: number) => Math.max(0, zoom - 1);

export function aim(camera: OrthographicCamera, { pitch, yaw, zoom }: View) {
  camera.rotation.set(-pitch, yaw, 0, 'YXZ');
  camera.position.set(0, 0, 21).applyQuaternion(camera.quaternion);
  camera.position.y += centreY(zoom);
  if (camera.zoom !== zoom) {
    camera.zoom = zoom;
    camera.updateProjectionMatrix();
  }
}

/** Project a point on the teaching plane (z = 0) onto the camera's right and up axes. */
export function project({ pitch, yaw, zoom }: View, x: number, y: number) {
  const up = (y - centreY(zoom)) * Math.cos(pitch) - x * Math.sin(yaw) * Math.sin(pitch);
  return { x: 400 + units * zoom * x * Math.cos(yaw), y: 225 - units * zoom * up };
}
