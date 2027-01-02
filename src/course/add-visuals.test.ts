import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import trig from '../../examples/trigonometry/topic.json';
import trigBenchmark from '../../examples/trigonometry/benchmark.json';
import { addVisuals, candidates } from '../../tools/topic/improve/add-visuals';
import type { Ask, Models, Role } from '../../tools/topic/improve/model';
import type { VisualReview } from '../../tools/topic/improve/visual-review';
import type { Frame } from '../../tools/topic/improve/visuals';
import { checkDraft, draftIssues, type Draft } from '../../tools/topic/topic';
import type { Diagram } from '../learn/diagram';

const course: unknown = structuredClone(trig);
checkDraft(course);
const inkwell = course.lessons.findIndex((l) => l.island === 'inkwell');
// The ambiguous-case page as it was before it got its diagram.
const page4 = course.lessons[inkwell].sections[3];
delete page4.diagram;
page4.plot = 'ambiguous';

const need = (island: VisualReview['needs'][number]['island'], goal: string, served = false) => ({
  island,
  goal,
  need: 'essential' as const,
  served,
  reason: 'A beginner must see the two triangles.',
  suggestion: 'Draw both.',
});
const review = (needs: VisualReview['needs'], plotIsOff = false): VisualReview =>
  ({
    frames: [
      {
        id: 'L7.P4.a',
        island: 'inkwell',
        lesson: inkwell,
        section: 3,
        kind: 'plot',
        state: 'start',
        file: '',
      },
    ],
    findings: plotIsOff
      ? [
          {
            island: 'inkwell',
            page: 4,
            picture: 'L7.P4.a',
            kind: 'off-objective',
            severity: 'high',
            detail: 'One triangle only.',
            fix: 'Show both.',
          },
        ]
      : [],
    needs,
    cells: [],
    effects: [],
  }) as unknown as VisualReview;

const diagram = (caption: string): Diagram => ({
  alt: 'Two angles with the same sine',
  shapes: [{ type: 'segment', from: [0, 0], to: [4, 0], id: 'base' }],
  steps: [{ caption }],
});

let out: string;
afterEach(() => out && rmSync(out, { recursive: true, force: true }));

/** A designer that tries the given designs in turn, and a checker that gives the given verdicts. */
function stub(designs: string[], checks: { serves: boolean; high?: boolean }[]) {
  const calls: string[] = [];
  async function ask<T>(_: Role, request: Ask): Promise<T> {
    calls.push(request.name);
    if (request.name === 'diagram-design') return { diagram: designs.shift()!, notes: '' } as T;
    const check = checks.shift()!;
    return {
      serves: check.serves,
      reason: check.serves ? 'It shows both.' : 'It shows one.',
      findings: check.high
        ? [{ picture: 'x', kind: 'misleading', severity: 'high', detail: 'Wrong angle.', fix: 'Redraw.' }]
        : [],
    } as T;
  }
  const zero = { calls: 0, inputTokens: 0, outputTokens: 0 };
  const models: Models = {
    ask,
    models: { author: 'author', learner: 'learner', small: 'small' },
    usage: () => ({ author: zero, learner: zero, small: zero, total: 0 }),
  };
  return { models, calls };
}

async function render(draft: Draft, dir: string): Promise<Frame[]> {
  mkdirSync(join(dir, 'visuals'), { recursive: true });
  return draft.lessons[0].sections[0].diagram!.steps.map((step, k) => {
    writeFileSync(join(dir, 'visuals', `L1.P1.D${k + 1}.jpg`), 'jpeg');
    return {
      id: `L1.P1.D${k + 1}`,
      island: draft.lessons[0].island,
      lesson: 0,
      section: 0,
      kind: 'diagram',
      state: `step ${k + 1}: ${step.caption}`,
      file: `visuals/L1.P1.D${k + 1}.jpg`,
    };
  });
}

describe('adding diagrams', () => {
  it('picks pages whose objectives need a visual, and leaves 3D lessons alone', () => {
    const picked = candidates(
      course,
      review([need('inkwell', 'ambiguous'), need('thousand-bough', 'reference')]),
    );
    expect(picked).toEqual([
      expect.objectContaining({ lesson: inkwell, section: 3, goals: ['ambiguous'], replacePlot: false }),
    ]);
    expect(candidates(course, review([need('inkwell', 'ambiguous', true)]))).toEqual([]);
    // A plot the audit found off the objective is replaced by the new diagram.
    expect(candidates(course, review([], true))).toEqual([
      expect.objectContaining({ lesson: inkwell, section: 3, replacePlot: true }),
    ]);
  });

  it('refuses designs that give away a question, revises, and keeps one that passes the check', async () => {
    out = mkdtempSync(join(tmpdir(), 'kraken-add-'));
    const { models, calls } = stub(
      [
        JSON.stringify(diagram('With A = 80°, only one angle fits.')), // the Trial's number
        JSON.stringify(diagram('Here B could be 125°.')), // a number only the independent test uses
        '{"alt": "x"}',
        JSON.stringify(diagram('Both 30° and 150° have a sine of 0.5.')),
      ],
      [{ serves: true }],
    );
    const { course: result, attempts } = await addVisuals(
      models,
      course,
      review([need('inkwell', 'ambiguous')], true),
      {
        out,
        rounds: 3,
        benchmark: trigBenchmark,
        render,
      },
    );
    expect(attempts[0].rounds.map((r) => r.invalid)).toEqual([
      expect.stringMatching(/80, a number from the page's practice question or Trial/),
      expect.stringMatching(/independent test in the caption of step 1\./),
      expect.stringMatching(/missing "shapes"/),
      undefined,
    ]);
    expect(calls.filter((c) => c === 'diagram-check')).toHaveLength(1);
    expect(attempts[0].kept).toBe(true);
    const page = result.lessons[inkwell].sections[3];
    expect(page.diagram?.steps[0].caption).toMatch(/Both 30°/);
    expect(page.plot).toBeUndefined();
    expect(draftIssues(result)).toEqual([]);
    const kept = await addVisuals(
      stub([JSON.stringify(diagram('Both 30° and 150° fit.'))], [{ serves: true }]).models,
      course,
      review([need('inkwell', 'ambiguous')]),
      { out, rounds: 1, render },
    );
    expect(kept.course.lessons[inkwell].sections[3]).toMatchObject({
      plot: 'ambiguous',
      diagram: expect.any(Object),
    });
    expect(course.lessons[inkwell].sections[3].plot).toBe('ambiguous');
  });

  it('drops a design that still has a serious problem after its revisions', async () => {
    out = mkdtempSync(join(tmpdir(), 'kraken-add-'));
    const { models } = stub(
      [JSON.stringify(diagram('Both fit.')), JSON.stringify(diagram('Both still fit.'))],
      [{ serves: false }, { serves: true, high: true }],
    );
    const { course: result, attempts } = await addVisuals(
      models,
      course,
      review([need('inkwell', 'ambiguous')]),
      {
        out,
        rounds: 1,
        render,
      },
    );
    expect(attempts[0]).toMatchObject({ kept: false, verdict: 'Dropped: 1 serious problem remains' });
    expect(result.lessons[inkwell].sections[3]).toEqual(course.lessons[inkwell].sections[3]);
  });
});
