/**
 * Real-gameplay playtests (docs/specs/PLAYTESTS.md): personas play a course's islands in the dev
 * play page, start to finish, and a report lands in `playtest-results/<stamp>/`.
 *
 *   npm run playtest -- --course=<id> [--island=<id>|all] [--persona=<id>[,<id>…]|all] [--seed=7]
 *     [--backend=webgpu|webgl] [--tier=<tier>] [--headed] [--reduced] [--allparts] [--base=<url>]
 *
 * Needs a dev server (`npx vite --port 5301`, the default `--base`). Exits 1 on any failure.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readCourse } from './lib/course-model';
import { coverage, coverageGaps, coverageLine } from './lib/coverage';
import { Game, type GameOptions } from './lib/game';
import { PERSONAS, persona } from './lib/personas';
import { playIsland, type CourseConfig } from './lib/play-island';
import { Report } from './lib/report';

const ROOT = join(import.meta.dirname, '..', '..');

function args(): Map<string, string> {
  const out = new Map<string, string>();
  for (const a of process.argv.slice(2)) {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
    if (m) out.set(m[1]!, m[2] ?? 'true');
  }
  return out;
}

function courseConfig(course: string): CourseConfig {
  const file = join(import.meta.dirname, 'courses', `${course}.json`);
  if (!existsSync(file)) throw new Error(`no playtest config for "${course}" (${file})`);
  return JSON.parse(readFileSync(file, 'utf8')) as CourseConfig;
}

async function main(): Promise<number> {
  const a = args();
  const course = a.get('course');
  if (!course) {
    console.error('--course=<id> is required (a folder in courses/)');
    return 2;
  }
  const model = readCourse(course);
  const cfg = courseConfig(course);
  const islandArg = a.get('island') ?? 'all';
  const islands = islandArg === 'all' ? model.islands : islandArg.split(',').map((id) => model.island(id));
  const personaArg = a.get('persona') ?? 'first-timer';
  const personas = (personaArg === 'all' ? Object.keys(PERSONAS) : personaArg.split(',')).map(persona);
  const opts: GameOptions = {
    base: (a.get('base') ?? 'http://localhost:5301').replace(/\/$/, ''),
    course,
    seed: Number(a.get('seed') ?? 7),
    backend: a.get('backend') === 'webgl' ? 'webgl' : 'webgpu',
    tier: a.get('tier') ?? null,
    headed: a.has('headed'),
    reduced: a.has('reduced'),
    allparts: a.has('allparts'),
  };
  const report = new Report(join(ROOT, 'playtest-results'));
  console.log(
    `playtest ${course}: ${islands.length} island(s) × ${personas.length} persona(s) → ${report.dir}`,
  );
  for (const p of personas) {
    for (const isle of islands) {
      const t0 = Date.now();
      let g: Game | null = null;
      try {
        g = await Game.open(opts, report);
        const res = await playIsland(g, model, isle, p, cfg);
        const s = Math.round((Date.now() - t0) / 1000);
        const n = res?.failures.length ?? 0;
        console.log(`${n ? 'FAIL' : 'ok  '} ${isle.id} / ${p.id} (${s} s)${n ? `: ${n} failure(s)` : ''}`);
        for (const f of res?.failures ?? []) console.log(`       ${f.message.split('\n')[0]}`);
      } catch (e) {
        report.begin(isle.id, p.id);
        report.fail(isle.id, `couldn't play: ${e instanceof Error ? e.message : String(e)}`);
        report.end();
        console.log(
          `FAIL ${isle.id} / ${p.id}: couldn't play: ${e instanceof Error ? e.message : String(e)}`,
        );
      } finally {
        await g?.close().catch(() => undefined);
      }
    }
  }
  const cover = coverage(
    model,
    islands.map((i) => i.id),
    report.cases.filter((c) => c.persona !== 'runner'),
    { optional: personas.some((p) => p.optional), gated: !!cfg.gateCoverage },
  );
  const gaps = coverageGaps(cover);
  console.log(
    `coverage ${coverageLine(cover)}${gaps.length && !cover.gated ? ' (reported, not gated)' : ''}`,
  );
  if (gaps.length) {
    report.begin('coverage', 'runner');
    for (const gap of gaps) {
      if (cover.gated) report.fail('coverage', gap);
      else report.note(gap);
    }
    report.end();
    if (!cover.gated) for (const gap of gaps) console.log(`       ${gap}`);
  }
  report.finish({ course, options: opts, coverage: cover });
  console.log(report.failed ? `FAILED (see ${report.dir}/summary.json)` : 'passed');
  return report.failed ? 1 : 0;
}

process.exit(await main());
