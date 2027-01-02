import { describe, expect, it } from 'vitest';
import { checkAnswer, markAnswer, type Answer } from '../../tools/topic/benchmark/answers';
import sample from '../../examples/trigonometry/topic.json';
import applied from '../../examples/trigonometry/benchmark.json';
import night from '../../examples/astronomy/topic.json';
import nightBenchmark from '../../examples/astronomy/benchmark.json';
import { checkDraft } from '../../tools/topic/topic';
import { assessment, compare } from '../../tools/topic/benchmark/assessment';
import { gainReport } from '../../tools/topic/benchmark/report';

const mark = (answer: Answer, response: string) => markAnswer(answer, response).correct;

describe('benchmark answers', () => {
  it('marks numbers at the stated precision, with or without a unit', () => {
    const speed: Answer = { type: 'number', value: 18.4, unit: 'm' };
    expect(mark(speed, '18.4')).toBe(true);
    expect(mark(speed, '18.43 metres')).toBe(true);
    expect(mark(speed, '≈ 18.4 m.')).toBe(true);
    expect(mark(speed, '18')).toBe(false);
    expect(mark(speed, '18.4 km')).toBe(false);
    expect(mark(speed, '18.4 or 18.5')).toBe(false);
    expect(mark({ ...speed, requireUnit: true }, '18.4')).toBe(false);
    expect(mark({ type: 'number', value: -0.707 }, '−0.707')).toBe(true);
    expect(mark({ type: 'number', value: 90, unit: '°' }, '90 degrees')).toBe(true);
    const g: Answer = { type: 'number', value: 6.67e-11 };
    expect(mark(g, '6.67e-11')).toBe(true);
    expect(mark(g, '6.674 × 10^-11')).toBe(true);
    expect(mark(g, '0')).toBe(false);
    expect(mark(g, '9e-11')).toBe(false);
    expect(mark({ type: 'number', value: 5e-7 }, '0.0000005')).toBe(true);
  });

  it('reads scientific notation, thousands and a custom unit with a tolerance', () => {
    const light: Answer = {
      type: 'number',
      value: 3e8,
      unit: 'm/s',
      aliases: ['meters per second'],
      tolerance: 1e7,
    };
    expect(mark(light, '3.0 × 10^8 m/s')).toBe(true);
    expect(mark(light, '2.99e8 meters per second')).toBe(true);
    expect(mark(light, '3 × 10^7 m/s')).toBe(false);
    expect(mark({ type: 'number', value: 1200, unit: 'kg' }, '1,200 kilograms')).toBe(true);
  });

  it('marks choices and short text ignoring case, spacing and minus signs', () => {
    expect(mark({ type: 'choice', options: ['North', 'South', 'Equal'], correct: 'South' }, ' south. ')).toBe(
      true,
    );
    expect(mark({ type: 'choice', options: ['North', 'South'], correct: 'South' }, 'North')).toBe(false);
    expect(mark({ type: 'text', accept: ['-6,3', '(-6,3)'] }, '(−6, 3)')).toBe(true);
    expect(() => checkAnswer({ type: 'choice', options: ['A', 'B'], correct: 'C' })).toThrow('not an option');
  });

  it('marks a rubric by required ideas and refuses a named misconception', () => {
    const seasons: Answer = {
      type: 'rubric',
      criteria: [
        { label: 'Tilt', any: ['tilt', 'tilted', 'axis'] },
        { label: 'Angle of sunlight', any: ['higher sun', 'more direct', 'steeper'] },
      ],
      pass: 1,
      reject: ['closer to the sun'],
    };
    expect(markAnswer(seasons, 'The axis is tilted, so the light is more direct.')).toEqual({
      correct: true,
      note: 'Met: Tilt; Angle of sunlight.',
    });
    expect(mark(seasons, 'Sunlight is steeper in June.')).toBe(true);
    expect(mark(seasons, 'We are closer to the Sun, and the tilt helps.')).toBe(false);
    expect(mark({ ...seasons, pass: undefined }, 'Because of the tilt.')).toBe(false);
    expect(mark(seasons, 'Attilt')).toBe(false);
    expect(
      mark(
        { type: 'rubric', criteria: [{ label: 'Faces', any: ['facing the sun'] }] },
        'It turns to face the Sun.',
      ),
    ).toBe(true);
    expect(
      mark({ type: 'rubric', criteria: [{ label: 'Spin', any: ['spins'] }] }, 'Spinning, it turns.'),
    ).toBe(true);
    const same = (phrase: string, said: string) =>
      mark({ type: 'rubric', criteria: [{ label: phrase, any: [phrase] }] }, said);
    for (const [a, b] of [
      ['speed', 'speeds'],
      ['spring', 'springs'],
      ['faced', 'facing'],
      ['used', 'use'],
      ['studies', 'study'],
      ['called', 'calling'],
    ]) {
      expect(same(a, b)).toBe(true);
      expect(same(b, a)).toBe(true);
    }
    expect(same('spring', 'spread')).toBe(false);
  });
});

const course: unknown = structuredClone(sample);
checkDraft(course);

function responses(run: ReturnType<typeof assessment>, right: (id: number) => boolean) {
  const answers = Object.fromEntries(
    run.baseline.questions.map((q, i) => {
      const item = applied.items[i];
      const transfer = !right(i)
        ? '?'
        : item.answer.type === 'number'
          ? String(item.answer.value)
          : item.answer.type === 'choice'
            ? item.answer.correct!
            : item.answer.accept![0];
      return [q.id, { trial: '?', transfer, reasoning: 'Worked it out.' }];
    }),
  );
  return answers;
}

describe('learning gain', () => {
  const run = assessment(course, applied);

  it('asks the same questions before the course without any lesson text or answers', () => {
    const { baseline, packet } = run;
    expect(baseline.questions.map((q) => q.id)).toEqual(
      packet.lessons.flatMap((l) => l.questions.map((q) => q.id)),
    );
    const text = JSON.stringify(baseline);
    expect(text).not.toMatch(/"(pages|glossary|narration|section|dialogue|answer|expected|method)":/);
    expect(text).not.toContain(course.lessons[0].sections[0].text.slice(0, 40));
    expect(baseline.questions.find((q) => q.choices)?.choices).toEqual(['PQ', 'PR', 'QR']);
  });

  it('reports the gain per objective and warns at the ceiling', () => {
    const score = (condition: string, right: (i: number) => boolean) =>
      run.score({
        assessment: run.packet.assessment,
        condition,
        learner: 'model-a',
        responses: responses(run, right),
      });
    const before = score('baseline', (i) => i < 10 || i === 39);
    const after = score('course', (i) => i < 30);
    const gain = compare(before, after);
    expect(gain.transfer).toEqual({ before: 11, after: 30, gain: 19, normalized: 0.66 });
    expect(gain.learned).toHaveLength(20);
    expect(gain.regressed).toEqual(['report']);
    expect(gain.notLearned).toHaveLength(9);
    expect(gain.warnings).toEqual([]);
    expect(gainReport(gain, after)).toContain('+19');
    const ceiling = compare(
      score('baseline', (i) => i < 35),
      after,
    );
    expect(ceiling.warnings[0]).toMatch(/^Ceiling: the learner solved 35\/40/);
    expect(() => compare(after, before)).toThrow('baseline run with a course run');
  });

  it('still reads version 1 rows as exact text', () => {
    const rows = {
      ...applied,
      items: applied.items.map((i) => [i.objective, i.reference, i.prompt, 'x', i.method]),
    };
    const old = assessment(course, rows);
    const result = old.score({
      assessment: old.packet.assessment,
      responses: { 1: { trial: '?', transfer: 'X', reasoning: '?', support: 'outside' } },
    });
    expect(result.condition).toBe('course');
    expect(result.results[0].transfer).toBe(true);
  });

  it('lets a separate grader overrule phrase matching on rubric items only', () => {
    const stars: unknown = structuredClone(night);
    checkDraft(stars);
    const sky = assessment(stars, nightBenchmark);
    expect(sky.warnings).toEqual([]);
    const submission = {
      assessment: sky.packet.assessment,
      responses: {
        2: {
          trial: '?',
          transfer: 'Earth turns, so the harbor rolls into sunlight, then out.',
          reasoning: '?',
        },
      },
    };
    const [item] = sky.toJudge(submission);
    expect(item).toMatchObject({ id: '2', required: 2 });
    expect(JSON.stringify(item)).not.toMatch(/method|"any"/);
    expect(sky.score(submission).results[1]).toMatchObject({ transfer: false, judged: false });
    const verdict = { 2: { correct: true, reason: 'Rotation carries the harbor into and out of sunlight.' } };
    const judged = sky.score(submission, verdict);
    expect(judged.results[1]).toMatchObject({ transfer: true, judged: true });
    expect(() => sky.score(submission, { 1: verdict[2] })).toThrow('Only answered rubric items');
  });
});
