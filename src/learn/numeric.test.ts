import { describe, expect, it } from 'vitest';
import schema from '../../courses/schemas/chapter.schema.json';
import { validate } from '../util/json-schema';
import { grade } from './grade';
import type { NumericQuiz } from './types';

const source = { chapter: '00-example', anchor: 'sighting', hash: '0123456789ab' };
const figure = { alt: 'Two stations sight a beacon.', distance: 30, angle: 45, station: 60, reference: 2 };
const quiz: NumericQuiz = {
  type: 'numeric',
  id: 'N',
  prompt: 'How high?',
  answer: 32,
  decimals: 1,
  tolerance: 0.1,
  unit: 'm',
  explain: { correct: 'Right!', wrong: 'Check the units.' },
  source,
  figure,
};

describe('numeric activities', () => {
  it('accepts the tolerance boundaries with the implicit or exact unit', () => {
    for (const value of ['31.9', '32.0 m', ' 32.1m ', '32,0', '31,9 m'])
      expect(grade(quiz, { type: 'numeric', value })).toEqual({ correct: true, feedback: 'Right!' });
    expect(grade({ ...quiz, answer: -3, decimals: 0 }, { type: 'numeric', value: '-3' }).correct).toBe(true);
  });

  it('rejects malformed decimals, incorrect precision, other units and expressions', () => {
    for (const value of [
      '',
      '32',
      '32.',
      '32.00',
      '32.2',
      '32.0 km',
      '32.0 M',
      '32.0 m/s',
      '32.0e0',
      '3,2',
      '32,00',
      '32,0.0',
      '1,000',
      '32.0 + 0',
      'NaN',
      'Infinity',
      '0x20',
      `${'9'.repeat(350)}.0`,
    ])
      expect(grade(quiz, { type: 'numeric', value }), value).toEqual({
        correct: false,
        feedback: quiz.explain.wrong,
      });
  });

  it('validates both page and quiz figures and rejects non-finite or unsound fields', () => {
    const page = { id: 'P', title: 'Sighting', caption: 'Look up.', source, figure };
    const chapter = {
      chapter: source.chapter,
      images: [],
      quizzes: [quiz],
      pages: [page],
      chests: [],
      glossary: [],
      trials: [],
    };
    expect(validate(schema, chapter)).toEqual([]);
    for (const field of [
      { answer: Infinity },
      { tolerance: NaN },
      { tolerance: -1 },
      { decimals: 1.5 },
      { decimals: 7 },
      { unit: ' ' },
    ])
      expect(validate(schema, { ...chapter, quizzes: [{ ...quiz, ...field }] })).not.toEqual([]);
    for (const field of [
      { angle: 0 },
      { angle: 90 },
      { distance: 0 },
      { station: -5 },
      { reference: -1 },
      { alt: ' ' },
    ])
      expect(
        validate(schema, { ...chapter, pages: [{ ...page, figure: { ...figure, ...field } }] }),
      ).not.toEqual([]);
  });
});
