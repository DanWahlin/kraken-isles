import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { readPlayerZip } from '../editor/import-course';
import { checkDraft } from '../topic';
import { assessment, compare } from './assessment';
import { gainReport, instructorReport } from './report';

const {
  values: {
    zip,
    topic,
    benchmark,
    baseline,
    responses,
    judgements,
    before,
    'before-judgements': beforeJudgements,
    judge,
    html,
  },
} = parseArgs({
  options: {
    zip: { type: 'string' },
    topic: { type: 'string' },
    benchmark: { type: 'string' },
    baseline: { type: 'boolean' },
    responses: { type: 'string' },
    judgements: { type: 'string' },
    before: { type: 'string' },
    'before-judgements': { type: 'string' },
    judge: { type: 'boolean' },
    html: { type: 'boolean' },
  },
});
const scoring = !!(judgements || before || beforeJudgements || judge || html);
if (
  !zip === !topic ||
  !benchmark ||
  (scoring && !responses) ||
  (beforeJudgements && !before) ||
  (baseline && responses) ||
  (judge && (html || before))
)
  throw new Error(
    'Supply --zip=<player.zip> or --topic=<topic.json>, and --benchmark=<benchmark.json>. Add --baseline for the packet without lessons, or --responses=<responses.json> to score. Scoring options: --judge (rubric items for a separate grader), --judgements=<file>, --before=<baseline-responses.json> [--before-judgements=<file>], --html.',
  );
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
const optional = (path: string | undefined) => (path ? read(path) : {});
// Match Studio's JSON transport: optional fields absent in the player ZIP stay absent.
const draft: unknown = JSON.parse(JSON.stringify(zip ? readPlayerZip(readFileSync(zip)) : read(topic!)));
checkDraft(draft);
const run = assessment(draft, read(benchmark));
if (responses && judge) {
  console.log(JSON.stringify(run.toJudge(read(responses)), null, 2));
} else if (responses) {
  const report = run.score(read(responses), optional(judgements));
  if (before) {
    const gain = compare(run.score(read(before), optional(beforeJudgements)), report);
    console.log(html ? gainReport(gain, report) : JSON.stringify({ gain, report }, null, 2));
  } else console.log(html ? instructorReport(report) : JSON.stringify(report, null, 2));
  if (report.totals.submitted !== report.totals.expected) process.exitCode = 1;
} else {
  console.log(JSON.stringify(baseline ? run.baseline : run.packet, null, 2));
}
