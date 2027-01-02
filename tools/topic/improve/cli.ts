import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { project } from '../projects';
import { titledCourse } from '../document';
import { createModels, modelSettings } from './model';
import { improve, type Method } from './loop';
import { COURSE_OPTIONS, counter, loadCourse, outFolder, read } from './args';

const { values } = parseArgs({
  options: {
    ...COURSE_OPTIONS,
    'form-b': { type: 'string' },
    rounds: { type: 'string', default: '3' },
    methods: { type: 'string', default: 'counterfactual,grounded,small' },
    limit: { type: 'string', default: '4' },
    growth: { type: 'string', default: '1.3' },
    studio: { type: 'boolean' },
  },
});
const count = counter(values);
const { draft, workspace, benchmark } = loadCourse(
  values,
  'Supply --topic=<topic.json> or --project=<key> [--workspace=tmp/studio], with --benchmark=<benchmark.json> (a project can use its saved benchmark). Options: --rounds, --learners, --methods=counterfactual,grounded,small, --limit, --budget (tokens), --growth, --form-b, --out, --studio.',
);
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
const out = outFolder(values.out, 'improve', draft);
const result = await improve(models, draft, benchmark, {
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
