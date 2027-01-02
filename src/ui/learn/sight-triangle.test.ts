import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { SightTriangle, sightRange, sightScale } from './SightTriangle';

it('sights the same beacon from both stations without giving away quiz calculations', () => {
  const figure = { alt: 'Two stations sight a beacon.', distance: 30, angle: 45, station: 60, reference: 2 };
  const quiz = renderToStaticMarkup(createElement(SightTriangle, { figure }));
  expect(quiz).toContain('aria-label="Two stations sight a beacon."');
  expect(quiz).toContain('Run from A: 30 m · Angle at A: 45°');
  expect(quiz).toContain('Run from B: 60 m');
  expect(quiz).toContain('Eye height above the ground: 2 m');
  expect(quiz).not.toMatch(/26\.57°|30\.00 m|32\.00 m/);
  const page = renderToStaticMarkup(createElement(SightTriangle, { figure, practice: true }));
  expect(page).toContain('Run from B: 60 m · Angle at B: 26.57°');
  expect(page).toContain('Rise: 30.00 m · Height: 30.00 + 2 = 32.00 m');
});

it('keeps one drawing scale and a readable angle range while the learner changes the angle', () => {
  expect(sightRange(30)).toEqual({ lo: 15, hi: 45 });
  expect(sightRange(70)).toEqual({ lo: 55, hi: 75 });
  expect(sightRange(80)).toEqual({ lo: 65, hi: 80 });
  expect(sightRange(3)).toEqual({ lo: 3, hi: 18 });
  const figure = { alt: 'A light on a tower.', distance: 10, angle: 30 };
  const scale = sightScale(figure);
  expect(10 * Math.tan((45 * Math.PI) / 180) * scale).toBeLessThanOrEqual(136 + 1e-9);
  expect(renderToStaticMarkup(createElement(SightTriangle, { figure, practice: true }))).toContain(
    'Sloping side: 11.55 m',
  );
});
