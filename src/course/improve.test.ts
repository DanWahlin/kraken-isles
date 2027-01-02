import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import night from '../../examples/astronomy/topic.json';
import nightBenchmark from '../../examples/astronomy/benchmark.json';
import { checkDraft } from '../../tools/topic/topic';
import type { Ask, Models, Role } from '../../tools/topic/improve/model';
import { createModels } from '../../tools/topic/improve/model';
import { decide, improve } from '../../tools/topic/improve/loop';
import { leaks, protectedText } from '../../tools/topic/improve/diagnose';
import { existsSync } from 'node:fs';
import type { Cell } from '../../tools/topic/improve/learn';

const course: unknown = structuredClone(night);
checkDraft(course);
const answers = new Map(
  nightBenchmark.items.map((i) => [i.prompt, i.answer.type === 'choice' ? i.answer.correct : '9:08 p.m.']),
);
const strip = (p: string) => p.replace(/^(?:B: |World: )+/, '');

/**
 * A stand-in for the three deployments. Its learners solve an objective only when the section that
 * teaches it says CLEAR, and its reviser adds CLEAR to the diagnosed section.
 */
function stub(): Models & { calls: Record<string, number>; seen: Record<string, string[]> } {
  const calls: Record<string, number> = {};
  const seen: Record<string, string[]> = {};
  async function ask<T>(role: Role, request: Ask): Promise<T> {
    calls[request.name] = (calls[request.name] ?? 0) + 1;
    (seen[request.name] ??= []).push(request.input);
    const input = JSON.parse(request.input);
    const respond = (value: unknown) => value as T;
    switch (request.name) {
      case 'parallel-form':
        return respond({
          items: input.first.map((i: { prompt: string }) => ({ ...i, prompt: `B: ${i.prompt}` })),
        });
      case 'world':
        return respond({
          name: 'Veyra',
          premise: 'A planet with two suns.',
          renames: [],
          changes: [],
          rules: '',
        });
      case 'world-lesson':
        return respond({ texts: input.texts, numbers: input.numbers });
      case 'world-benchmark':
        return respond({
          scope: input.scope,
          items: input.items.map((i: { prompt: string }) => ({ ...i, prompt: `World: ${i.prompt}` })),
        });
      case 'learner': {
        const lessons: {
          pages: { text: string }[];
          questions: { id: string; section: number; transfer: string }[];
        }[] = input.lessons ?? [];
        const taught = new Map(
          lessons.flatMap((l) => l.questions.map((q) => [q.id, l.pages[q.section - 1]?.text ?? ''])),
        );
        const questions = input.questions ?? lessons.flatMap((l) => l.questions);
        return respond({
          responses: questions.map((q: { id: string; transfer: string }) => {
            const text = taught.get(q.id) ?? '';
            const knows = role !== 'author' && text.includes('CLEAR');
            return {
              id: q.id,
              trial: '?',
              transfer: knows ? answers.get(strip(q.transfer))! : '?',
              reasoning: knows ? 'The lesson explains it.' : 'I do not know.',
              support: knows ? 'taught' : 'outside',
              evidence: knows ? [text.slice(0, 60)] : [],
            };
          }),
        });
      }
      case 'grader':
        return respond({
          verdicts: input.map((i: { id: string; response: string }) => ({
            id: i.id,
            correct: i.response !== '?',
            reason: 'Stub.',
          })),
        });
      case 'diagnosis':
        return respond({
          problems: [
            {
              kind: 'missing-step',
              description: 'The lesson skips the key step.',
              section: input.lesson.taughtIn,
            },
            {
              kind: 'misconception',
              description: nightBenchmark.items[0].prompt,
              section: input.lesson.taughtIn,
            },
          ],
          fix: '',
        });
      case 'revise':
        return respond({
          edits: input.problems.flatMap((d: { section: number; objective: string }) => [
            {
              target: 'section',
              index: d.section,
              term: '',
              text: `${input.lesson.sections[d.section].text} CLEAR`,
              objective: d.objective,
              reason: 'Adds the missing step.',
            },
            {
              target: 'glossary',
              index: -1,
              term: 'Leak',
              text: nightBenchmark.items[2].prompt,
              objective: d.objective,
              reason: 'Leaks a test problem.',
            },
          ]),
        });
      case 'fact-check':
        return respond({
          verdicts: input.passages.map((p: { index: number }) => ({
            index: p.index,
            correct: true,
            issue: '',
          })),
        });
    }
    throw new Error(`Unexpected call ${request.name}`);
  }
  const zero = { calls: 0, inputTokens: 0, outputTokens: 0 };
  return {
    ask,
    calls,
    seen,
    models: { author: 'author', learner: 'learner', small: 'small' },
    usage: () => ({ author: zero, learner: zero, small: zero, total: 0 }),
  };
}

let out: string;
afterEach(() => rmSync(out, { recursive: true, force: true }));

describe('course improvement loop', () => {
  it('keeps a revision that raises the held-out form and never shows the tests to the reviser', async () => {
    out = mkdtempSync(join(tmpdir(), 'kraken-improve-'));
    const models = stub();
    const result = await improve(models, course, nightBenchmark, { out, rounds: 2, learners: 2, limit: 4 });
    const [start, first, second] = result.history;
    expect(start.scoreB).toBe(0);
    expect(result.headroom.map((h) => [h.method, h.ceiling])).toEqual([
      ['counterfactual', false],
      ['grounded', false],
      ['small', false],
    ]);
    expect(first.kept).toBe(true);
    expect(first.scoreB).toBeCloseTo(0.4);
    expect(first.applied.filter((e) => e.target === 'section')).toHaveLength(4);
    expect(first.refused.map((r) => r.why)).toContain('Echoes a test problem.');
    expect(first.diagnoses.every((d) => d.problems.length === 1)).toBe(true);
    expect(second.kept).toBe(true);
    expect(second.scoreB).toBeCloseTo(0.8);
    const revised = models.seen.revise.join(' ');
    for (const item of nightBenchmark.items) expect(revised).not.toContain(item.prompt);
    expect(models.seen['parallel-form'].join(' ')).not.toContain(course.lessons[0].sections[0].text);
    expect(
      result.final.lessons.flatMap((l) => l.sections).filter((s) => s.text.endsWith('CLEAR')),
    ).toHaveLength(8);
    expect(readFileSync(join(out, 'report.html'), 'utf8')).toContain('Room to learn');
  });

  it('writes the report when a model call fails partway', async () => {
    out = mkdtempSync(join(tmpdir(), 'kraken-improve-'));
    const models = stub();
    const ask = models.ask;
    models.ask = (role, request) =>
      request.name === 'diagnosis' ? Promise.reject(new Error('not JSON')) : ask(role, request);
    await expect(improve(models, course, nightBenchmark, { out, rounds: 1, learners: 2 })).rejects.toThrow(
      'The loop stopped: not JSON',
    );
    expect(existsSync(join(out, 'report.html'))).toBe(true);
  });

  it('guards decimal values from the tests', () => {
    const form = {
      ...nightBenchmark,
      items: [
        {
          ...nightBenchmark.items[0],
          prompt: 'A ship sails 12.75 km north.',
          answer: { type: 'number', value: 3.25 },
        },
      ],
    } as never;
    const guard = protectedText([form], course.lessons);
    expect(leaks('The answer is 3.25 here.', guard)).toBe(true);
    expect(leaks('Sail 12.75 km.', guard)).toBe(true);
    expect(leaks('Sail 12 km, then 75 more.', guard)).toBe(false);
  });

  it('reverts a candidate that drops any objective by half, even if the total rises', () => {
    const at = (objectives: Record<string, number>, sd = 0) =>
      [
        {
          condition: 'course',
          form: 'B',
          mean: Object.values(objectives).reduce((a, b) => a + b, 0) / 3,
          sd,
          learners: [{}, {}],
          objectives: Object.fromEntries(
            Object.entries(objectives).map(([k, v]) => [k, { transfer: v, trial: 0 }]),
          ),
        },
      ] as unknown as Cell[];
    expect(decide(at({ a: 1, b: 0, c: 0 }), at({ a: 0.5, b: 1, c: 1 })).kept).toBe(false);
    expect(decide(at({ a: 0, b: 0, c: 0 }), at({ a: 1, b: 0, c: 0 })).kept).toBe(true);
    expect(decide(at({ a: 0, b: 0, c: 0 }, 0.5), at({ a: 0.5, b: 0, c: 0 }, 0.5)).kept).toBe(false);
  });

  it('stops before a call once the token budget is spent, and keeps the key out of errors', async () => {
    const fetch = async () =>
      new Response(
        JSON.stringify({
          status: 'completed',
          output_text: '{"ok":true}',
          usage: { input_tokens: 60, output_tokens: 50 },
        }),
        { status: 200 },
      );
    const settings = {
      endpoint: 'https://x.test/v1',
      key: 'secret-key',
      models: { author: 'a', learner: 'l', small: 's' },
    };
    const models = createModels(settings, { fetch, budget: 100 });
    const ask = { name: 'probe', instructions: '', input: '', schema: {} };
    expect(await models.ask('learner', ask)).toEqual({ ok: true });
    await expect(models.ask('learner', ask)).rejects.toThrow('token budget');
    const failing = createModels(settings, {
      fetch: async () => new Response('{"error":{"message":"Bad request"}}', { status: 400 }),
    });
    await expect(failing.ask('author', ask)).rejects.toThrow(/^probe: HTTP 400 Bad request$/);
  });
});
