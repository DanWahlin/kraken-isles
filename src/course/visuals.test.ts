import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import night from '../../examples/astronomy/topic.json';
import nightBenchmark from '../../examples/astronomy/benchmark.json';
import { checkDraft } from '../../tools/topic/topic';
import type { Ask, Models, Role } from '../../tools/topic/improve/model';
import { effects, measure } from '../../tools/topic/improve/visual-review';
import { flags } from '../../tools/topic/improve/visual-report';
import type { Frame } from '../../tools/topic/improve/visuals';
import { parts, sit } from '../../tools/topic/improve/learn';
import { assessment } from '../../tools/topic/benchmark/assessment';

const course: unknown = structuredClone(night);
checkDraft(course);
const answers = new Map(
  nightBenchmark.items.map((i) => [i.prompt, i.answer.type === 'choice' ? i.answer.correct : '9:08 p.m.']),
);
const [first] = course.lessons;
const taught = first.tasks[0];

let out: string;
afterEach(() => rmSync(out, { recursive: true, force: true }));

/** Learners solve a problem only if a picture is attached to the page that teaches it. */
function stub(): Models & { packets: unknown[]; images: number[] } {
  const packets: unknown[] = [];
  const images: number[] = [];
  async function ask<T>(_: Role, request: Ask): Promise<T> {
    const input = JSON.parse(request.input);
    if (request.name === 'grader')
      return {
        verdicts: input.map((i: { id: string; response: string }) => ({
          id: i.id,
          correct: i.response !== '?',
          reason: '',
        })),
      } as T;
    if (request.name !== 'learner') throw new Error(`Unexpected call ${request.name}`);
    packets.push(input);
    images.push(request.images?.length ?? 0);
    const lessons: {
      pages: { pictures?: string[] }[];
      questions: { id: string; section: number; transfer: string }[];
    }[] = input.lessons ?? [];
    const seen = new Set(
      lessons.flatMap((l) =>
        l.questions.filter((q) => l.pages[q.section - 1].pictures?.length).map((q) => q.id),
      ),
    );
    const questions = input.questions ?? lessons.flatMap((l) => l.questions);
    return {
      responses: questions.map((q: { id: string; transfer: string }) => ({
        id: q.id,
        trial: '?',
        transfer: seen.has(q.id) && request.images?.length ? answers.get(q.transfer)! : '?',
        reasoning: 'Stub.',
        support: 'taught',
        evidence: [],
      })),
    } as T;
  }
  const zero = { calls: 0, inputTokens: 0, outputTokens: 0 };
  return {
    ask,
    packets,
    images,
    models: { author: 'author', learner: 'learner', small: 'small' },
    usage: () => ({ author: zero, learner: zero, small: zero, total: 0 }),
  };
}

describe('visual review', () => {
  it('measures what the pictures add, objective by objective', async () => {
    out = mkdtempSync(join(tmpdir(), 'kraken-visuals-'));
    mkdirSync(join(out, 'visuals'));
    writeFileSync(join(out, 'visuals', 'L1.a.jpg'), 'jpeg');
    const frames: Frame[] = [
      {
        id: 'L1.P1.a',
        island: first.island,
        lesson: 0,
        section: taught.section - 1,
        kind: 'plot',
        state: 'start',
        file: 'visuals/L1.a.jpg',
      },
    ];
    const models = stub();
    const cells = await measure(models, course, nightBenchmark, out, frames, {
      learners: 2,
      roles: ['learner'],
    });
    expect(cells.map((c) => [c.label, c.condition])).toEqual([
      ['baseline', 'baseline'],
      ['text', 'course'],
      ['visual', 'course'],
    ]);
    expect(models.images.sort()).toEqual([0, 0, 0, 0, 1, 1]);
    const rows = effects(course, frames, cells);
    const row = rows.find((r) => r.goal === taught.goal)!;
    expect(row).toMatchObject({ visuals: ['plot'], baseline: 0, text: 0, visual: 0.5 });
    expect(rows.filter((r) => r.visual > 0)).toHaveLength(1);
  });

  it('splits the course into parts that each carry at most 50 pictures', () => {
    const at = (lesson: number, n: number) => Array.from({ length: n }, () => ({ lesson }));
    expect(parts(3, [...at(0, 30), ...at(1, 20), ...at(2, 5)])).toEqual([[0, 1], [2]]);
    expect(parts(2, [])).toEqual([[0, 1]]);
    expect(() => parts(1, at(0, 51))).toThrow('more than the 50');
  });

  it('asks once more for skipped questions and records any still unanswered', async () => {
    const run = assessment(course, nightBenchmark);
    const requests: string[][] = [];
    const never = run.packet.lessons[1].questions[0].id;
    const models = {
      ...stub(),
      ask: async <T>(_: Role, request: Ask) => {
        const ids: string[] = JSON.parse(request.input).lessons.flatMap(
          (l: { questions: { id: string }[] }) => l.questions.map((q) => q.id),
        );
        requests.push(ids);
        const answer = requests.length === 1 ? ids.slice(2) : ids;
        return {
          responses: answer
            .filter((id) => id !== never)
            .map((id) => ({
              id,
              trial: 'x',
              transfer: 'x',
              reasoning: 'x',
              support: 'taught',
              evidence: [],
            })),
        } as T;
      },
    };
    const { missing, submission } = await sit(models, 'learner', run.packet);
    expect(requests[1]).toEqual([...requests[0].slice(0, 2), never]);
    expect(missing).toEqual([never]);
    expect(Object.keys(submission.responses)).toHaveLength(requests[0].length - 1);
  });

  it('flags missing, unhelpful and harmful visuals', () => {
    const effect = { island: 'x', goal: 'g', page: 1, visuals: [], baseline: 0, text: 0.9, visual: 0.9 };
    const need = { island: 'x', goal: 'g', reason: '', suggestion: '', served: false };
    expect(flags({ ...need, need: 'essential' }, effect)).toEqual(['Needs a visual']);
    expect(flags({ ...need, need: 'helpful' }, { ...effect, visuals: ['plot'] })).toEqual([
      "Visual doesn't serve it",
    ]);
    expect(flags({ ...need, need: 'not-needed' }, { ...effect, visuals: ['plot'], visual: 0.6 })).toEqual([
      'Pictures lowered scores',
      'Still weak with pictures',
    ]);
  });
});
