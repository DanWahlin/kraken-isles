import { expect, it } from 'vitest';
import { prediction, seasons } from './seasons';

it('reverses day length and noon height across the two solstices', () => {
  const june = seasons({ phase: 90, tilt: 23.5 }, 40);
  const december = seasons({ phase: 270, tilt: 23.5 }, 40);
  expect(june.north.hours).toBeCloseTo(14.9, 1);
  expect(june.south.hours).toBeCloseTo(9.1, 1);
  expect(june.north.noon).toBeCloseTo(73.5);
  expect(june.south.noon).toBeCloseTo(26.5);
  expect(december.north).toEqual(june.south);
  expect(december.south).toEqual(june.north);
});

it('keeps both ports at twelve hours at equinox and throughout an upright orbit', () => {
  for (const phase of [0, 90, 180, 270, 360]) {
    const { north, south } = seasons({ phase, tilt: phase % 180 === 0 ? 23.5 : 0 }, 40);
    expect(north.hours).toBeCloseTo(12);
    expect(south.hours).toBeCloseTo(12);
    expect(north.noon).toBeCloseTo(50);
    expect(south.noon).toBeCloseTo(50);
  }
});

it('grades the selected comparison from the model, including equal and near-horizon cases', () => {
  const check = {
    phase: 270,
    tilt: 30,
    prompt: 'Which port?',
    hint: 'Check the tilt.',
    explain: 'Compare the two values.',
  };
  expect(prediction({ ...check, target: 'daylight' }, 60)).toBe('south');
  expect(prediction({ ...check, target: 'noon' }, 60)).toBe('south');
  expect(prediction({ ...check, phase: 180, target: 'noon' }, 60)).toBe('equal');
  expect(seasons(check, 60).north.hours).toBeCloseTo(0);
});
