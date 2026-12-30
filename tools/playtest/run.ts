/**
 * Real-gameplay playtests (docs/specs/PLAYTESTS.md): personas play a course's islands, start to
 * finish, and a report lands in `playtest-results/<stamp>/`.
 *
 *   npm run playtest -- --course=<id> [--island=<id>|all] [--persona=<id>[,<id>…]|all] [--seed=7]
 *     [--backend=webgpu|webgl] [--tier=<tier>] [--headed] [--reduced] [--allparts] [--base=<url>]
 *     [--layer=1|2] [--input=keys|pad]
 *   npm run playtest -- --package=<folder> [--package-url=/__lesson/] [the same options]
 *     a built topic package, served by `npm run topic -- preview <folder>` (not --gamepad)
 *     --journey=all --layer=1 plays one save with fast travel, without granting seals or quest progress
 *   modes (L2, real input only; §15 P2):
 *     --journey[=<islands>] [--battle=win|breakoff|skip] [--chart]   the title to the islands, no shortcuts
 *     --reach                                                        the compass to every quest step's target
 *     --battles[=win,breakoff,kraken,skip]                           sea battles through the real controls
 *     --gamepad                                                      the menus, a passage and its battle on a scripted pad
 *
 * Needs a dev server (`npx vite --port 5301`, the default `--base`). Exits 1 on any failure.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setupPlan } from '../lib/setup-forms.mjs';
import type { BattlePlan, BattleResult } from './lib/battle';
import { readCourse, readPackage, type CourseModel } from './lib/course-model';
import { coverage, coverageGaps, coverageLine } from './lib/coverage';
import { Driver } from './lib/drive';
import { Game, type GameOptions } from './lib/game';
import { padMenus } from './lib/gamepad';
import { journey } from './lib/journey';
import { battleIslands, passage } from './lib/passage';
import { PERSONAS, persona, type Persona } from './lib/personas';
import { checkHitches, playIsland, type CourseConfig } from './lib/play-island';
import { reachIsland, type ReachResult } from './lib/reach';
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

function courseConfig(course: string, fallback = false): CourseConfig {
  const file = join(import.meta.dirname, 'courses', `${course}.json`);
  if (!existsSync(file) && fallback) return { cardLater: [], wrongOnce: [], fork: ['skip'], forkRead: null };
  if (!existsSync(file)) throw new Error(`no playtest config for "${course}" (${file})`);
  return JSON.parse(readFileSync(file, 'utf8')) as CourseConfig;
}

const message = (e: unknown) => (e instanceof Error ? (e.stack ?? e.message) : String(e));

/** A drive loop for a check that only needs the screen cleared: right answers, every form skipped. */
function plainDriver(g: Game, model: CourseModel, island: string): Driver {
  const d = new Driver(g, island, {
    wrongOnce: new Set(),
    wrongAll: false,
    cardLater: [],
    setup: setupPlan('skip'),
    fork: ['skip'],
    forkRead: null,
    stations: model.stations,
    wrongFirst: false,
    trials: [],
    failTrialFirst: false,
  });
  g.onBusy = async () => void (await d.settle('on the way'));
  return d;
}

/** One cell in its own browser: `fn` plays it; a throw is the case's failure. */
async function cell(
  report: Report,
  open: () => Promise<Game>,
  at: string,
  who: string,
  fn: (g: Game) => Promise<void>,
  own = true,
): Promise<void> {
  let g: Game | null = null;
  if (own) report.begin(at, who);
  try {
    g = await open();
    await fn(g);
    if (own) for (const e of g.takeErrors()) report.fail(at, `console: ${e.slice(0, 400)}`);
  } catch (e) {
    if (!own) report.begin(at, who);
    report.fail(at, `couldn't play: ${message(e)}`);
    if (!own) report.end();
  } finally {
    if (own) report.end();
    await g?.close().catch(() => undefined);
  }
}

const result = (report: Report, at: string, who: string, t0: number) => {
  const mine = report.cases.filter((c) => c.persona === who && (at === '*' || c.island === at));
  const bad = mine.reduce((n, c) => n + c.failures.length, 0);
  const s = Math.round((Date.now() - t0) / 1000);
  console.log(
    `${bad ? 'FAIL' : 'ok  '} ${at === '*' ? who : `${at} / ${who}`} (${s} s)${bad ? `: ${bad} failure(s)` : ''}`,
  );
};

/** One continuous course run, with real travel by default. */
async function runJourney(a: Map<string, string>, ctx: Ctx): Promise<void> {
  const n = journeyLength(a, ctx.model);
  const battle = (a.get('battle') ?? 'win') as BattlePlan;
  for (const p of ctx.personas) {
    const t0 = Date.now();
    await cell(
      ctx.report,
      () =>
        ctx.opts.layer === 1
          ? Game.open(ctx.opts, ctx.report)
          : Game.openTitle(ctx.opts, ctx.report, ctx.model.listed),
      'journey',
      `${p.id} journey`,
      (g) =>
        journey(g, ctx.model, p, ctx.cfg, {
          islands: n,
          battle,
          chart: a.has('chart'),
        }),
      false,
    );
    const mine = ctx.report.cases.filter((c) => c.persona === `${p.id} journey`);
    console.log(
      `journey / ${p.id} (${Math.round((Date.now() - t0) / 1000)} s): ${mine.map((c) => `${c.island}${c.failures.length ? ` ✗${c.failures.length}` : ' ✓'}`).join(', ')}`,
    );
  }
}

/** The compass reach check: every quest step's target, walked to from the island's landing. */
async function runReach(ctx: Ctx): Promise<ReachResult[]> {
  const out: ReachResult[] = [];
  for (const isle of ctx.islands) {
    const t0 = Date.now();
    await cell(
      ctx.report,
      () => Game.open(ctx.opts, ctx.report),
      isle.id,
      'reach',
      async (g) => {
        const res = await reachIsland(g, ctx.model, isle, plainDriver(g, ctx.model, isle.id));
        out.push(...res);
        console.log(
          `${res.every((r) => r.ok || r.skipped) ? 'ok  ' : 'FAIL'} reach ${isle.id}: ${res.filter((r) => r.ok).length}/${res.length}${res.some((r) => r.skipped) ? ` (${res.filter((r) => r.skipped).length} placed by their puzzle, not checked)` : ''} (${Math.round((Date.now() - t0) / 1000)} s)`,
        );
      },
    );
  }
  const skipped = out.filter((r) => r.skipped).length;
  console.log(
    `reach ${out.filter((r) => r.ok).length}/${out.length} targets${skipped ? `, ${skipped} placed by their puzzle (not checked)` : ''}`,
  );
  return out;
}

/** Sea battles through the real controls: a win, a break-off into Calm seas, the kraken's, a skip. */
async function runBattles(a: Map<string, string>, ctx: Ctx): Promise<BattleResult[]> {
  const want = (a.get('battles') === 'true' ? 'win,breakoff,kraken,skip' : a.get('battles')!).split(',');
  const first = ctx.model.battles[0];
  const kraken = ctx.model.battles.find((b) => b.kraken);
  const out: BattleResult[] = [];
  for (const w of want) {
    const b = w === 'kraken' ? kraken : first;
    const ends = b ? battleIslands(ctx.model, b) : null;
    if (!b || !ends) {
      console.log(`skip battles ${w}: the course has no such battle`);
      continue;
    }
    const plan: BattlePlan = w === 'kraken' ? 'win' : (w as BattlePlan);
    const t0 = Date.now();
    await cell(
      ctx.report,
      () => Game.open(ctx.opts, ctx.report),
      b.name,
      `battle ${w}`,
      async (g) => {
        const r = await passage(g, ctx.model, ends[0], ends[1], plan, plainDriver(g, ctx.model, ends[0].id));
        if (r) out.push(r);
        ctx.report.trace('battle-result', { ...r });
        await checkHitches(g, ctx.report, b.name);
      },
    );
    result(ctx.report, b.name, `battle ${w}`, t0);
  }
  return out;
}

/** The gamepad cells: the menus from the title, then the first passage and its battle, on the pad. */
async function runGamepad(ctx: Ctx): Promise<void> {
  const opts: GameOptions = { ...ctx.opts, layer: 2, input: 'pad' };
  let t0 = Date.now();
  await cell(
    ctx.report,
    () => Game.openTitle(opts, ctx.report),
    'menus',
    'pad',
    async (g) => {
      await padMenus(g);
      if (g.keyboardFallbacks.size)
        ctx.report.fail('pad', `keys with no pad input: ${[...g.keyboardFallbacks.keys()].join(', ')}`);
    },
  );
  result(ctx.report, 'menus', 'pad', t0);
  const b = ctx.model.battles[0];
  const ends = b ? battleIslands(ctx.model, b) : null;
  if (!ends) return;
  t0 = Date.now();
  await cell(
    ctx.report,
    () => Game.open(opts, ctx.report),
    `${ends[0].id} → ${ends[1].id}`,
    'pad',
    async (g) => {
      await passage(g, ctx.model, ends[0], ends[1], 'win', plainDriver(g, ctx.model, ends[0].id));
      if (g.keyboardFallbacks.size)
        ctx.report.note(
          `pad: keys with no pad input, pressed on the keyboard: ${[...g.keyboardFallbacks.keys()].join(', ')}`,
        );
    },
  );
  result(ctx.report, `${ends[0].id} → ${ends[1].id}`, 'pad', t0);
}

/** Each persona plays each island (L1 shortcuts to reach a step, or L2 real input). */
async function runIslands(ctx: Ctx): Promise<void> {
  for (const p of ctx.personas) {
    for (const isle of ctx.islands) {
      const t0 = Date.now();
      let g: Game | null = null;
      try {
        g = await Game.open(ctx.opts, ctx.report);
        const res = await playIsland(g, ctx.model, isle, p, ctx.cfg);
        const s = Math.round((Date.now() - t0) / 1000);
        const n = res?.failures.length ?? 0;
        console.log(`${n ? 'FAIL' : 'ok  '} ${isle.id} / ${p.id} (${s} s)${n ? `: ${n} failure(s)` : ''}`);
        for (const f of res?.failures ?? []) console.log(`       ${f.message.split('\n')[0]}`);
      } catch (e) {
        ctx.report.begin(isle.id, p.id);
        ctx.report.fail(isle.id, `couldn't play: ${message(e)}`);
        ctx.report.end();
        console.log(
          `FAIL ${isle.id} / ${p.id}: couldn't play: ${e instanceof Error ? e.message : String(e)}`,
        );
      } finally {
        await g?.close().catch(() => undefined);
      }
    }
  }
}

function journeyLength(a: Map<string, string>, model: CourseModel) {
  const count = a.get('journey');
  if (count === 'all') return model.islands.length;
  if (count === 'true') return Math.min(2, model.islands.length);
  const n = Number(count);
  if (!Number.isInteger(n) || n < 1 || n > model.islands.length)
    throw new Error(`Choose --journey=all or an island count from 1 to ${model.islands.length}.`);
  return n;
}

interface Ctx {
  model: CourseModel;
  cfg: CourseConfig;
  opts: GameOptions;
  report: Report;
  islands: CourseModel['islands'];
  personas: Persona[];
}

async function main(): Promise<number> {
  const a = args();
  const pkg = a.get('package');
  const built = pkg ? readPackage(pkg) : null;
  const course = built?.meta.id ?? a.get('course');
  if (!course) {
    console.error('--course=<id> (a folder in courses/) or --package=<built package folder> is required');
    return 2;
  }
  if (built && a.has('gamepad')) {
    console.error('--gamepad requires the bundled course picker');
    return 2;
  }
  const model = built?.model ?? readCourse(course);
  const cfg = courseConfig(course, !!built);
  const islandArg = a.get('island') ?? 'all';
  const islands = islandArg === 'all' ? model.islands : islandArg.split(',').map((id) => model.island(id));
  const personaArg = a.get('persona') ?? 'first-timer';
  const personas = (personaArg === 'all' ? Object.keys(PERSONAS) : personaArg.split(',')).map(persona);
  const fastJourney = a.has('journey') && a.get('layer') === '1';
  if (
    fastJourney &&
    (!built ||
      ['island', 'chart', 'battle', 'battles', 'reach', 'gamepad'].some((m) => a.has(m)) ||
      a.get('input') === 'pad')
  )
    throw new Error(
      'A layer 1 journey requires a package and does not support other modes, chart, battle or pad input.',
    );
  const l2 = !fastJourney && ['journey', 'reach', 'battles', 'gamepad'].some((m) => a.has(m));
  const opts: GameOptions = {
    base: (a.get('base') ?? 'http://localhost:5301').replace(/\/$/, ''),
    course,
    seed: Number(a.get('seed') ?? 7),
    backend: a.get('backend') === 'webgl' ? 'webgl' : 'webgpu',
    tier: a.get('tier') ?? null,
    headed: a.has('headed'),
    reduced: a.has('reduced'),
    allparts: a.has('allparts'),
    layer: a.get('layer') === '2' || l2 || a.get('input') === 'pad' ? 2 : 1,
    input: a.get('input') === 'pad' ? 'pad' : 'keys',
    ...(built ? { package: a.get('package-url') ?? '/__lesson/', packageVersion: built.meta.version } : {}),
  };
  const report = new Report(join(ROOT, 'playtest-results'));
  const ctx: Ctx = { model, cfg, opts, report, islands, personas };
  const mode = ['journey', 'reach', 'battles', 'gamepad'].find((m) => a.has(m)) ?? 'islands';
  console.log(
    `playtest ${course} (${mode}, L${opts.layer}${opts.input === 'pad' ? ', pad' : ''}) → ${report.dir}`,
  );
  const extra: Record<string, unknown> = { course, mode, options: opts };
  if (mode === 'reach') extra.reach = await runReach(ctx);
  else if (mode === 'battles') extra.battles = await runBattles(a, ctx);
  else if (mode === 'gamepad') await runGamepad(ctx);
  else {
    if (mode === 'journey') await runJourney(a, ctx);
    else await runIslands(ctx);
    const played = mode === 'journey' ? model.islands.slice(0, journeyLength(a, model)) : islands;
    const cover = coverage(
      model,
      played.map((i) => i.id),
      report.cases.filter((c) => c.persona !== 'runner'),
      {
        optional: personas.some((p) => p.optional),
        gated: mode === 'journey' ? !!built : !!cfg.gateCoverage,
      },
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
    extra.coverage = cover;
  }
  const stuck = report.cases.flatMap((c) => c.stuck);
  if (stuck.length) extra.stuck = stuck;
  report.finish(extra);
  console.log(report.failed ? `FAILED (see ${report.dir}/summary.json)` : 'passed');
  return report.failed ? 1 : 0;
}

process.exit(await main());
