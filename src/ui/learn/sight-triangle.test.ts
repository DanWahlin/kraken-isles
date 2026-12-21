import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { SightTriangle } from './SightTriangle';

it('sights the same beacon from both stations without giving away quiz calculations', () => {
  const figure = { alt: 'Two stations sight a beacon.', distance: 30, angle: 45, station: 60, reference: 2 };
  const quiz = renderToStaticMarkup(createElement(SightTriangle, { figure }));
  expect(quiz).toContain('aria-label="Two stations sight a beacon."');
  expect(quiz).toContain('A: 30 m · 45°');
  expect(quiz).toContain('B: 60 m');
  expect(quiz).toContain('Eye level: 2 m');
  expect(quiz).not.toMatch(/26\.57°|30\.00 m|32\.00 m/);
  const page = renderToStaticMarkup(createElement(SightTriangle, { figure, practice: true }));
  expect(page).toContain('B: 60 m · 26.57°');
  expect(page).toContain('Rise: 30.00 m · Height: 32.00 m');
});
