// The improvement loop. Each round: diagnose failures on form A, revise the lessons, vet the edits,
// measure the candidate with fresh learners, and keep it only if held-out form B improves by more than
// the noise with no objective falling. Runs in its own folder; the original course never changes.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { assessment, readBenchmark } from '../benchmark/assessment';
import type { Draft } from '../topic';
import { diagnose, protectedText, type Diagnosis } from './diagnose';
import { parallelForm } from './forms';
import { cell, type Cell } from './learn';
import { BudgetError, type Models, type Role } from './model';
import { vet, revise, type Edit } from './revise';
import { designWorld, worldBenchmark, worldCourse, type Benchmark, type World } from './world';
import { improvementReport } from './report';

export type Method = 'counterfactual' | 'grounded' | 'small';
export interface Options {
  out: string;
  rounds?: number;
  learners?: number;
  methods?: Method[];
  /** Objectives diagnosed per round. */
  limit?: number;
  /** Largest lesson size, as a share of the original. */
  growth?: number;
  formB?: unknown;
  log?: (line: string) => void;
}

export interface Round {
  round: number;
  kept: boolean;
  reason: string;
  scoreA: number;
  scoreB: number;
  noise: number;
  cells: Summary[];
  diagnoses: Diagnosis[];
  applied: Edit[];
  refused: { edit: Edit; why: string }[];
}
export type Summary = Pick<
  Cell,
  'label' | 'role' | 'form' | 'condition' | 'grounded' | 'objectives' | 'mean' | 'sd'
> & {
  n: number;
};

const summary = (c: Cell): Summary => ({
  label: c.label,
  role: c.role,
  form: c.form,
  condition: c.condition,
  grounded: c.grounded,
  objectives: c.objectives,
  mean: c.mean,
  sd: c.sd,
  n: c.learners.length,
});
const course = (cells: Cell[], form: 'A' | 'B') =>
  cells.filter((c) => c.condition === 'course' && c.form === form);
const average = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
export const score = (cells: Cell[], form: 'A' | 'B') => average(course(cells, form).map((c) => c.mean));
/** The standard error of a difference between two measurements like this one. */
export const noise = (cells: Cell[]) => {
  const b = course(cells, 'B');
  return Math.sqrt((2 * average(b.map((c) => c.sd ** 2 / c.learners.length))) / Math.max(1, b.length));
};
const byObjective = (cells: Cell[]) => {
  const b = course(cells, 'B');
  return Object.fromEntries(
    Object.keys(b[0]?.objectives ?? {}).map((o) => [o, average(b.map((c) => c.objectives[o].transfer))]),
  );
};

/** A learner who already solves this share of form B before the lessons leaves too little room to learn. */
export const CEILING = 0.85;
export interface Headroom {
  method: Method;
  before: number;
  after: number;
  ceiling: boolean;
}
/** How much each method's learners gain from the original lessons on form B, the held-out form. */
export function headroom(
  plan: { method: Method; form: 'A' | 'B' }[],
  course: Cell[],
  baseline: Cell[],
): Headroom[] {
  return plan.flatMap((p, i) =>
    p.form === 'B'
      ? [
          {
            method: p.method,
            before: baseline[i].mean,
            after: course[i].mean,
            ceiling: baseline[i].mean >= CEILING,
          },
        ]
      : [],
  );
}

/** Keep a candidate only if form B rises by more than the noise and no objective falls by half or more. */
export function decide(current: Cell[], candidate: Cell[]) {
  const gain = score(candidate, 'B') - score(current, 'B');
  const margin = Math.max(noise(current), noise(candidate));
  const before = byObjective(current);
  const after = byObjective(candidate);
  const fell = Object.keys(before).filter((o) => after[o] - before[o] <= -0.5);
  if (fell.length) return { kept: false, reason: `Regressed on form B: ${fell.join(', ')}.` };
  if (gain <= 0 || gain < margin)
    return {
      kept: false,
      reason: `Form B changed by ${(gain * 100).toFixed(1)} points, within the noise (${(margin * 100).toFixed(1)}).`,
    };
  return {
    kept: true,
    reason: `Form B rose by ${(gain * 100).toFixed(1)} points (noise ${(margin * 100).toFixed(1)}).`,
  };
}

export async function improve(models: Models, source: Draft, benchmark: unknown, options: Options) {
  const {
    out,
    rounds = 3,
    learners = 3,
    methods = ['counterfactual', 'grounded', 'small'],
    limit = 4,
    growth = 1.3,
  } = options;
  const log = options.log ?? (() => {});
  mkdirSync(out, { recursive: true });
  const write = (name: string, value: unknown) => {
    const path = join(out, name);
    mkdirSync(join(path, '..'), { recursive: true });
    writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value, null, 2));
  };
  write('source.json', source);
  if (learners < 2) throw new Error('The loop needs at least two learners per group to measure the noise.');
  const realA = readBenchmark(benchmark) as Benchmark;
  let realB = realA;
  const fictional = methods.includes('counterfactual') || methods.includes('small');
  let world: World | null = null;
  let worldForms: Record<'A' | 'B', Benchmark> | null = null;
  let toWorld: ReturnType<typeof worldCourse> | null = null;
  let guard: ReturnType<typeof protectedText> = { phrases: new Set(), values: new Set() };
  async function prepare() {
    log('Writing the held-out form B.');
    realB = options.formB
      ? (readBenchmark(options.formB) as Benchmark)
      : await parallelForm(models, source, realA);
    write('benchmark-a.json', realA);
    write('benchmark-b.json', realB);
    if (fictional) {
      log('Designing the counterfactual world.');
      world = await designWorld(models, source);
      const [A, B] = await Promise.all([
        worldBenchmark(models, world, realA),
        worldBenchmark(models, world, realB),
      ]);
      worldForms = { A, B };
      write('world.json', { world, forms: worldForms });
      toWorld = worldCourse(models, world);
    }
    guard = protectedText(
      [realA, realB, ...(worldForms ? [worldForms.A, worldForms.B] : [])],
      source.lessons,
    );
  }

  const plan = (condition: 'course' | 'baseline') =>
    methods.flatMap((method) =>
      (['A', 'B'] as const).map((form) => ({
        method,
        form,
        condition,
        label:
          method === 'grounded'
            ? condition === 'course'
              ? 'grounded'
              : 'real'
            : method === 'small'
              ? 'world-small'
              : 'world',
        role: (method === 'small' ? 'small' : 'learner') as Role,
      })),
    );
  async function measure(draft: Draft, condition: 'course' | 'baseline' = 'course') {
    const fiction = toWorld ? await toWorld(draft) : null;
    return Promise.all(
      plan(condition).map(({ method, form, label, role }) => {
        const real = method === 'grounded';
        const run = assessment(
          real ? draft : fiction!,
          real ? (form === 'A' ? realA : realB) : worldForms![form],
        );
        return cell(models, run, {
          label,
          role,
          form,
          condition,
          grounded: real && condition === 'course',
          n: learners,
        });
      }),
    );
  }

  const history: Round[] = [];
  let room: Headroom[] = [];
  let current = source;
  let stopped = '';
  let failure: unknown = null;
  try {
    await prepare();
    log('Measuring the original course and the baselines.');
    const [first, baseline] = await Promise.all([measure(source), measure(source, 'baseline')]);
    let cells = first;
    room = headroom(plan('course'), first, baseline);
    for (const h of room.filter((r) => r.ceiling))
      log(
        `Warning: ${h.method} learners solve ${Math.round(h.before * 100)}% of form B before the lessons, so this method can't show much learning.`,
      );
    history.push({
      round: 0,
      kept: true,
      reason: 'Original course.',
      scoreA: score(cells, 'A'),
      scoreB: score(cells, 'B'),
      noise: noise(cells),
      cells: [...cells, ...baseline].map(summary),
      diagnoses: [],
      applied: [],
      refused: [],
    });
    write('rounds/0/cells.json', cells);
    let stale = 0;
    for (let round = 1; round <= rounds; round++) {
      if (score(cells, 'A') === 1 && score(cells, 'B') === 1) {
        stopped = 'Every learner solved every problem.';
        break;
      }
      log(`Round ${round}: diagnosing.`);
      const diagnoses = await diagnose(models, current, cells, world, guard, limit);
      const edits = await revise(models, current, diagnoses);
      const vetted = edits.length ? await vet(models, source, current, edits, guard, growth) : null;
      const base = { round, diagnoses, applied: vetted?.applied ?? [], refused: vetted?.refused ?? [] };
      if (!vetted?.applied.length) {
        history.push({
          ...base,
          kept: false,
          reason: 'No edit passed the checks.',
          scoreA: score(cells, 'A'),
          scoreB: score(cells, 'B'),
          noise: noise(cells),
          cells: [],
        });
        if (++stale >= 2) {
          stopped = 'Two rounds without an improvement.';
          break;
        }
        continue;
      }
      log(`Round ${round}: measuring ${vetted.applied.length} edits.`);
      const candidate = await measure(vetted.draft);
      write(`rounds/${round}/cells.json`, candidate);
      write(`rounds/${round}/topic.json`, vetted.draft);
      const { kept, reason } = decide(cells, candidate);
      log(`Round ${round}: ${kept ? 'kept' : 'reverted'}. ${reason}`);
      history.push({
        ...base,
        kept,
        reason,
        scoreA: score(candidate, 'A'),
        scoreB: score(candidate, 'B'),
        noise: noise(candidate),
        cells: candidate.map(summary),
      });
      if (kept) {
        current = vetted.draft;
        cells = candidate;
        stale = 0;
      } else if (++stale >= 2) {
        stopped = 'Two rounds without an improvement.';
        break;
      }
    }
    stopped ||= `Finished ${rounds} rounds.`;
  } catch (error) {
    stopped = error instanceof Error ? error.message : String(error);
    if (!(error instanceof BudgetError)) failure = error;
  }
  const result = {
    stopped,
    world: world as World | null,
    headroom: room,
    history,
    usage: models.usage(),
    models: models.models,
    final: current,
  };
  write('topic.json', current);
  write('summary.json', { ...result, final: undefined });
  write('report.html', improvementReport(source, result));
  log(`Stopped: ${stopped} Report: ${join(out, 'report.html')}`);
  if (failure) throw new Error(`The loop stopped: ${stopped} Partial results: ${out}`, { cause: failure });
  return result;
}
export type Improvement = Awaited<ReturnType<typeof improve>>;
