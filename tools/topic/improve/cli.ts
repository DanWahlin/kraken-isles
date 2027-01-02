import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { checkDraft } from '../topic';
import { project } from '../projects';
import { titledCourse } from '../document';
import { createModels, modelSettings } from './model';
import { improve, type Method } from './loop';

const { values } = parseArgs({
  options: {
    topic: { type: 'string' },
    project: { type: 'string' },
    workspace: { type: 'string', default: 'tmp/studio' },
    benchmark: { type: 'string' },
    'form-b': { type: 'string' },
    rounds: { type: 'string', default: '3' },
    learners: { type: 'string', default: '3' },
    methods: { type: 'string', default: 'counterfactual,grounded,small' },
    limit: { type: 'string', default: '4' },
    budget: { type: 'string', default: '6000000' },
    growth: { type: 'string', default: '1.3' },
    concurrency: { type: 'string', default: '6' },
    out: { type: 'string' },
    studio: { type: 'boolean' },
  },
});
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const count = (name: keyof typeof values, min: number, max: number) => {
  const n = Number(values[name]);
  if (!Number.isInteger(n) || n < min || n > max)
    throw new Error(`--${name} must be a whole number from ${min} to ${max}.`);
  return n;
};
if (!values.topic === !values.project)
  throw new Error(
    'Supply --topic=<topic.json> or --project=<key> [--workspace=tmp/studio], with --benchmark=<benchmark.json> (a project can use its saved benchmark). Options: --rounds, --learners, --methods=counterfactual,grounded,small, --limit, --budget (tokens), --growth, --form-b, --out, --studio.',
  );
const workspace = resolve(values.workspace!);
const course = values.project ? project(workspace, values.project) : null;
const draft: unknown = course ? course.current().draft : read(values.topic!);
if (!draft) throw new Error('This project has no lessons.');
checkDraft(draft);
const saved = course?.file('benchmark');
const benchmarkPath = values.benchmark ?? (saved && existsSync(saved) ? saved : undefined);
if (!benchmarkPath)
  throw new Error('Supply --benchmark, or save one in the project with course_save_benchmark.');
const methods = values.methods!.split(',').map((m) => m.trim()) as Method[];
const known: Method[] = ['counterfactual', 'grounded', 'small'];
if (!methods.length || methods.some((m) => !known.includes(m)))
  throw new Error(`--methods can use ${known.join(', ')}.`);

const growth = Number(values.growth);
if (!(growth >= 1 && growth <= 3)) throw new Error('--growth must be a number from 1 to 3.');

const models = createModels(modelSettings(), {
  budget: count('budget', 10_000, 1e9),
  concurrency: count('concurrency', 1, 32),
});
const out = resolve(
  values.out ?? join('tmp', 'improve', `${draft.brief.id}-${new Date().toISOString().replace(/[:.]/g, '-')}`),
);
const result = await improve(models, draft, read(benchmarkPath), {
  out,
  rounds: count('rounds', 1, 10),
  learners: count('learners', 2, 10),
  limit: count('limit', 1, 20),
  methods,
  growth,
  formB: values['form-b'] ? read(values['form-b']) : undefined,
  log: (line) => console.error(line),
});
let studio: string | null = null;
if (values.studio && result.history.some((r) => r.round > 0 && r.kept)) {
  const copy = titledCourse(
    { brief: result.final.brief, draft: result.final },
    `${result.final.brief.title} (improved)`,
    false,
  );
  studio = project(workspace, 'home').create(copy);
}
console.log(
  JSON.stringify(
    {
      stopped: result.stopped,
      headroom: result.headroom,
      rounds: result.history.map(({ round, kept, scoreA, scoreB, noise, applied }) => ({
        round,
        kept,
        scoreA,
        scoreB,
        noise,
        edits: applied.length,
      })),
      tokens: result.usage.total,
      report: join(out, 'report.html'),
      topic: join(out, 'topic.json'),
      studio,
    },
    null,
    2,
  ),
);
