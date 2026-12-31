import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { readPlayerZip } from '../editor/import-course';
import { checkDraft } from '../topic';
import { assessment } from './assessment';
import { instructorReport } from './report';

const {
  values: { zip, benchmark, responses, html },
} = parseArgs({
  options: {
    zip: { type: 'string' },
    benchmark: { type: 'string' },
    responses: { type: 'string' },
    html: { type: 'boolean' },
  },
});
if (!zip || !benchmark || (html && !responses))
  throw new Error(
    'Supply --zip=<player.zip> --benchmark=<benchmark.json> [--responses=<responses.json> [--html]].',
  );
const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));
// Match Studio's JSON transport: optional fields absent in the player ZIP stay absent.
const draft: unknown = JSON.parse(JSON.stringify(readPlayerZip(readFileSync(zip))));
checkDraft(draft);
const run = assessment(draft, read(benchmark));
if (responses) {
  const report = run.score(read(responses));
  console.log(html ? instructorReport(report) : JSON.stringify(report, null, 2));
  if (report.totals.submitted !== report.totals.expected) process.exitCode = 1;
} else {
  console.log(JSON.stringify(run.packet, null, 2));
}
