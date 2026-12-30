import { expect, it } from 'vitest';
import { OrthographicCamera, Vector3 } from 'three/webgpu';
import type { StoryStep } from '../../learn/explorer';
import { aim, halfHeight, halfWidth, project, shots, storyView } from './camera';

it('keeps the diagram on the actual 3D anchors through an orbit and zoom', () => {
  const camera = new OrthographicCamera(-halfWidth, halfWidth, halfHeight, -halfHeight, 0.1, 80);
  for (const view of [shots.left, { yaw: 0.95, pitch: 0.52, zoom: 1.32 }, shots.front]) {
    aim(camera, view);
    camera.updateMatrixWorld();
    for (const [x, y] of [
      [-2.95, -1.34],
      [2.95, -1.34],
      [2.95, 2.38],
    ]) {
      const point = new Vector3(x, y, 0).project(camera);
      const screen = project(view, x, y);
      expect(screen.x).toBeCloseTo((point.x + 1) * 400);
      expect(screen.y).toBeCloseTo((1 - point.y) * 225);
    }
  }
});

it('follows the story clock and the swap cue, including seeks and still steps', () => {
  const steps: StoryStep[] = [
    { title: 'Start', say: 'Find the gap.', focus: 'problem' },
    { title: 'Switch', say: 'Move to B.', focus: 'swap', cue: 'B' },
    { title: 'Measure', say: 'Compare the sides.', focus: 'sin' },
  ];
  expect(storyView(steps, 0, 0, 1, true, true)).toEqual(shots.front);
  expect(storyView(steps, 0, 0, 0, true)).toEqual(shots.front);
  expect(storyView(steps, 0, 4, 1, true)).toEqual(shots.front);
  expect(storyView(steps, 1, 2, 0, true)).toEqual(shots.front);
  expect(storyView(steps, 1, 3, 0.5, true).yaw).toBeCloseTo(shots.right.yaw / 2);
  expect(storyView(steps, 1, 4, 1, true)).toEqual(shots.right);
  expect(storyView(steps, 2, 0, 0, true)).toEqual(shots.right);
  expect(storyView(steps, 2, 2, 0, true)).toEqual(shots.front);
  expect(storyView(steps, 1, 2, 0, false)).toEqual(shots.front);
  steps[1].camera = 'left';
  expect(storyView(steps, 1, 4, 1, true)).toEqual(shots.left);
  expect(storyView(steps, 1, 2, 0, true)).toEqual(shots.front);
});
