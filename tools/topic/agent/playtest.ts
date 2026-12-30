import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { ROOT } from '../../course-pack/read';
import { startPreview } from '../preview';
import type { Job } from '../studio';

export async function playtest(
  folder: string,
  { island, journey, persona, layer }: { island?: string; journey: boolean; persona: string; layer: 1 | 2 },
  job: Job,
) {
  const server = await startPreview(folder, 0);
  try {
    const child = spawn(
      process.execPath,
      [
        '--import',
        'tsx',
        'tools/playtest/run.ts',
        `--package=${folder}`,
        `--base=${server.url}`,
        journey ? '--journey=all' : `--island=${island ?? 'all'}`,
        `--layer=${layer}`,
        `--persona=${persona}`,
        '--reduced',
        '--tier=low',
      ],
      { cwd: ROOT, stdio: ['ignore', 'pipe', 'pipe'] },
    );
    let report = '';
    createInterface({ input: child.stdout }).on('line', (line) => {
      const stamp = /^playtest .* → .*[/\\]playtest-results[/\\]([\dTZ-]+)$/.exec(line)?.[1];
      if (stamp) report = join(ROOT, 'playtest-results', stamp, 'summary.json');
      job.progress = line.slice(0, 300);
    });
    child.stderr.resume();
    const code = await new Promise<number | null>((resolve, reject) => {
      child.once('error', reject);
      child.once('close', resolve);
    });
    if (!report)
      throw new Error(
        `The playtest could not start (exit ${code}). Check the island and Chrome installation, then run npm run bake.`,
      );
    const summary = JSON.parse(readFileSync(report, 'utf8'));
    job.report = {
      path: report,
      passed: code === 0 && summary.passed === true,
      cases: summary.cases,
      coverage: summary.coverage,
    };
    if (!job.report.passed) throw new Error(`Playtest failed. See ${report}`);
    return report;
  } finally {
    await server.close();
  }
}
