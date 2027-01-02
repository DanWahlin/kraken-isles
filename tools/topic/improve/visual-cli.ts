import { writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { titledCourse } from '../document';
import { project } from '../projects';
import { addVisuals } from './add-visuals';
import { COURSE_OPTIONS, counter, loadCourse, outFolder, read } from './args';
import { createModels, modelSettings, type Role } from './model';
import { flags, visualReport } from './visual-report';
import { reviewVisuals, type VisualReview } from './visual-review';

const { values } = parseArgs({
  options: {
    ...COURSE_OPTIONS,
    budget: { type: 'string', default: '4000000' },
    roles: { type: 'string', default: 'learner,small' },
    'audit-only': { type: 'boolean' },
    add: { type: 'boolean' },
    review: { type: 'string' },
    rounds: { type: 'string', default: '2' },
    limit: { type: 'string', default: '8' },
    studio: { type: 'boolean' },
  },
});
const count = counter(values);
const auditOnly = !!values['audit-only'] || !!values.review;
const { draft, workspace, benchmark } = loadCourse(
  values,
  'Supply --topic=<topic.json> or --project=<key> [--workspace=tmp/studio], with --benchmark=<benchmark.json> (a project can use its saved benchmark) or --audit-only. Options: --learners, --roles=learner,small, --budget (tokens), --out, --add [--rounds=2 --limit=8 --studio], --review=<folder of an earlier review> (implies --add).',
  !auditOnly,
);
const roles = values.roles!.split(',').map((r) => r.trim()) as Role[];
if (!roles.length || roles.some((r) => r !== 'learner' && r !== 'small'))
  throw new Error('--roles can use learner and small.');
const models = createModels(modelSettings(), {
  budget: count('budget', 10_000, 1e9),
  concurrency: count('concurrency', 1, 32),
});
const log = (line: string) => console.error(line);
const out = values.review ? resolve(values.review) : outFolder(values.out, 'visuals', draft);
const review: VisualReview = values.review
  ? (read(join(out, 'visual-review.json')) as VisualReview)
  : await reviewVisuals(models, draft, benchmark, {
      out,
      learners: count('learners', 2, 10),
      roles,
      auditOnly,
      log,
    });

let added = null;
if (values.add || values.review) {
  const { course, attempts } = await addVisuals(models, draft, review, {
    out,
    rounds: count('rounds', 0, 4),
    limit: count('limit', 1, 40),
    benchmark,
    log,
  });
  writeFileSync(join(out, 'topic.json'), `${JSON.stringify(course, null, 2)}\n`);
  writeFileSync(
    join(out, 'report.html'),
    visualReport(
      draft,
      { ...review, usage: { total: (values.review ? review.usage.total : 0) + models.usage().total } },
      attempts,
    ),
  );
  const kept = attempts.filter((a) => a.kept);
  added = {
    pages: attempts.length,
    kept: kept.map((a) => `${a.island} page ${a.section + 1}${a.replacePlot ? ' (replaces the plot)' : ''}`),
    dropped: attempts.filter((a) => !a.kept).map((a) => `${a.island} page ${a.section + 1}: ${a.verdict}`),
    topic: join(out, 'topic.json'),
    studio:
      values.studio && kept.length
        ? project(workspace, 'home').create(
            titledCourse(
              { brief: course.brief, draft: course },
              `${course.brief.title} (new diagrams)`,
              false,
            ),
          )
        : null,
  };
}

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
      added,
      tokens: models.usage().total,
      report: join(out, 'report.html'),
    },
    null,
    2,
  ),
);
