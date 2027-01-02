import { join } from 'node:path';
import { parseArgs } from 'node:util';
import { createModels, modelSettings, type Role } from './model';
import { COURSE_OPTIONS, counter, loadCourse, outFolder } from './args';
import { flags } from './visual-report';
import { reviewVisuals } from './visual-review';

const { values } = parseArgs({
  options: {
    ...COURSE_OPTIONS,
    budget: { type: 'string', default: '4000000' },
    roles: { type: 'string', default: 'learner,small' },
    'audit-only': { type: 'boolean' },
  },
});
const count = counter(values);
const auditOnly = !!values['audit-only'];
const { draft, benchmark } = loadCourse(
  values,
  'Supply --topic=<topic.json> or --project=<key> [--workspace=tmp/studio], with --benchmark=<benchmark.json> (a project can use its saved benchmark) or --audit-only. Options: --learners, --roles=learner,small, --budget (tokens), --out.',
  !auditOnly,
);
const roles = values.roles!.split(',').map((r) => r.trim()) as Role[];
if (!roles.length || roles.some((r) => r !== 'learner' && r !== 'small'))
  throw new Error('--roles can use learner and small.');
const models = createModels(modelSettings(), {
  budget: count('budget', 10_000, 1e9),
  concurrency: count('concurrency', 1, 32),
});
const out = outFolder(values.out, 'visuals', draft);
const review = await reviewVisuals(models, draft, benchmark, {
  out,
  learners: count('learners', 2, 10),
  roles,
  auditOnly,
  log: (line) => console.error(line),
});
console.log(
  JSON.stringify(
    {
      pictures: review.frames.length,
      problems: review.findings.length,
      high: review.findings.filter((f) => f.severity === 'high').length,
      learners: review.cells.map(({ role, label, mean, sd, unanswered }) => ({
        role,
        condition: label,
        mean,
        sd,
        unanswered,
      })),
      flagged: review.needs
        .map((n) => ({
          goal: n.goal,
          flags: flags(
            n,
            review.effects.find((e) => e.goal === n.goal),
          ),
        }))
        .filter((n) => n.flags.length),
      tokens: review.usage.total,
      report: join(out, 'report.html'),
    },
    null,
    2,
  ),
);
