/**
 * The first-timer's journey (docs/specs/PLAYTESTS.md §7 L2, §15 P2): from the title of the real entry
 * (`index.html?debug`) with a fresh profile, New Voyage, the captain, the opening, then each island in
 * voyage order played with real input only, the passage between them sailed with the helm (and its
 * battle fought), and a chart jump at the end. No teleports, no travel, no quest writes: a shortcut
 * anywhere is a failure (`Game.shortcut`). The optional L1 course run skips the title and fast-travels
 * between unlocked quays, but uses the same progression and completion checks.
 */
import type { CourseModel } from './course-model';
import { playBattle, type BattlePlan } from './battle';
import type { Game } from './game';
import { berthOf, sail } from './helm';
import type { Persona } from './personas';
import { playIsland, type CourseConfig } from './play-island';

export interface JourneyOptions {
  /** How many islands, from the first (default 2: the first battle comes between them). */
  islands: number;
  /** How the first battle on the way is played. */
  battle: BattlePlan;
  /** Jump back to the first island by the chart at the end. */
  chart: boolean;
}

const flowState = <T>(g: Game, expr: string) => g.js<T>(`((f) => ${expr})(window.__flow)`);

/** The course (Change course on the title, when it shows another), New Voyage, the captain and Set sail. */
async function newVoyage(g: Game, course: string): Promise<void> {
  const page = g.page;
  if (g.opts.package) {
    // Dedicated packages have a URL-scoped save ID and no course picker.
    const selected = await flowState<string>(g, 'f.getState().course');
    const packageId = /^external-[a-f0-9]{24}-(.+)$/.exec(selected)?.[1];
    if (packageId !== `${course}-v${g.opts.packageVersion}`)
      throw new Error(`Expected the dedicated ${course} package, but the title selected ${selected}`);
    course = selected;
  } else if ((await flowState<string>(g, 'f.getState().course')) !== course) {
    g.act('click', { button: 'Change course' });
    await page.getByRole('button', { name: 'Change course' }).click();
    await page.waitForFunction("window.__flow.getState().screen === 'course'", null, { timeout: 15_000 });
    g.act('click', { course });
    await page.click(`[data-course="${course}"]`);
    await page.waitForFunction("window.__flow.getState().screen === 'title'", null, { timeout: 15_000 });
  }
  await g.shot('title');
  g.act('click', { button: 'New Voyage' });
  await page.getByRole('button', { name: /New Voyage/ }).click();
  await page.waitForFunction("window.__flow.getState().screen === 'captain'", null, { timeout: 15_000 });
  const selected = await flowState<string>(g, 'f.getState().course');
  if (selected !== course) throw new Error(`Expected course ${course}, but the title selected ${selected}`);
  await g.shot('captain');
  g.act('click', { button: 'Set sail' });
  await page.getByRole('button', { name: 'Set sail' }).click();
}

/**
 * The opening as a first-timer sees it: it plays by itself, and E opens the chest when it waits on
 * one. Esc skips it only when it's still running after five minutes (a failure).
 */
async function opening(g: Game): Promise<void> {
  const t0 = Date.now();
  let shots = 0;
  for (;;) {
    const at = await flowState<{ screen: string; prompting: boolean; time: number }>(
      g,
      '({ screen: f.getState().screen, prompting: !!f.debugOpening?.prompting, time: f.debugOpening?.time ?? 0 })',
    );
    if (at.screen === 'playing') return;
    if (at.prompting) {
      g.act('key', { code: 'KeyE', opening: 'chest' });
      await g.tap('KeyE');
    }
    if (at.time > shots * 15 + 4) {
      await g.shot(`opening-${shots++}`);
    }
    if (Date.now() - t0 > 300_000) {
      g.report.fail('journey', `the opening was still on after 5 min (${JSON.stringify(at)}): skipped`);
      await g.tap('Escape');
      await g.page.waitForFunction("window.__flow.getState().screen === 'playing'", null, {
        timeout: 180_000,
      });
      return;
    }
    await g.wait(700);
  }
}

/** Opens the chart (M), picks an island it lists as visited and travels there with its button. */
export async function chartJump(g: Game, island: string): Promise<boolean> {
  const page = g.page;
  const name = await g.js<string>(
    `import('/src/game/islands.ts').then((m) => m.ISLANDS[${JSON.stringify(island)}].name)`,
  );
  g.act('key', { code: 'KeyM' });
  await g.tap('KeyM');
  if (!(await g.waitFor("window.__flow.getState().screen === 'chart'", 8000))) {
    g.report.fail('chart', 'M did not open the chart');
    return false;
  }
  await g.wait(600);
  await g.shot('chart');
  const isle = page.locator('[role="button"][aria-label*="' + name.replace(/"/g, '') + '"]');
  if (!(await isle.count())) {
    g.report.fail('chart', `the chart has no island named ${name}`);
    await g.tap('Escape');
    return false;
  }
  g.act('click', { chart: island });
  await isle.first().click();
  await g.wait(400);
  const travel = page.getByRole('button', { name: new RegExp(`Travel to`) });
  if (!(await travel.count())) {
    g.report.fail('chart', `${name}'s card offers no Travel`);
    await g.tap('Escape');
    return false;
  }
  await g.shot('chart-travel');
  await travel.first().click();
  const there = await g.waitFor(
    `window.__dev.session()?.island === ${JSON.stringify(island)} && window.__dev.state()?.mode === 'walk' && window.__flow.getState().screen === 'playing'`,
    120_000,
  );
  if (!there) g.report.fail('chart', `travel never reached ${island}`);
  await g.waitFor('!window.__dev.state().dialogue', 30_000);
  await g.shot(`chart-${island}`);
  return there;
}

export async function journey(
  g: Game,
  model: CourseModel,
  persona: Persona,
  cfg: CourseConfig,
  opts: JourneyOptions,
): Promise<void> {
  const { report } = g;
  const label = `${persona.id} journey`;
  if (g.real) {
    report.begin('title', label);
    try {
      await newVoyage(g, model.id);
      await opening(g);
      await g.ready();
      if ((await g.island()) !== model.islands[0]!.id)
        report.fail('title', `the voyage began on ${await g.island()}, not ${model.islands[0]!.id}`);
    } catch (e) {
      report.fail('title', `the title and the opening threw: ${e instanceof Error ? e.message : e}`);
      report.end();
      return;
    }
    report.end();
  }
  const islands = model.islands.slice(0, opts.islands);
  for (let i = 0; i < islands.length; i++) {
    const isle = islands[i]!;
    if (g.real && i > 0) {
      const from = islands[i - 1]!;
      report.begin(`${from.id} → ${isle.id}`, label);
      try {
        if ((await g.state()).mode !== 'sail')
          report.fail(isle.id, `the voyage isn't under sail after ${from.id}`);
        const berth = await berthOf(g, isle.id);
        let fought = false;
        const docked = await sail(g, from.id, {
          label: `${isle.id}'s berth`,
          to: berth,
          battle: async () => {
            const r = await playBattle(g, from.id, fought ? 'win' : opts.battle);
            fought = true;
            report.trace('battle', { ...r });
          },
        });
        if (!docked || (await g.island()) !== isle.id)
          report.fail(isle.id, `the passage didn't dock at ${isle.id}`);
        const battles = model.battles.filter((b) => b.chapter === from.chapter);
        if (battles.length && !fought) report.fail(isle.id, `no battle on the passage from ${from.id}`);
      } catch (e) {
        report.fail(isle.id, `the passage threw: ${e instanceof Error ? (e.stack ?? e.message) : e}`);
      }
      report.end();
      if ((await g.island()) !== isle.id) return;
    }
    await playIsland(g, model, isle, persona, cfg, { fixture: false, label });
    if (!g.real && (await g.island()) !== isle.id) return;
  }
  if (g.opts.package && islands.length === model.islands.length) {
    report.begin('completion', label);
    const completed = await g.js<boolean>('window.__dev.learn.courseComplete()');
    report.trace('course-complete', { completed });
    if (!completed) report.fail('journey', 'The player reached the last island without all required seals.');
    report.end();
  }
  if (opts.chart && islands.length > 1) {
    report.begin('chart', label);
    const first = islands[0]!;
    // Ashore first: the chart travels from the quay, not from the helm.
    if ((await g.state()).mode === 'sail') {
      const last = islands.at(-1)!;
      await sail(g, last.id, { label: `${last.id}'s berth`, to: await berthOf(g, last.id) });
    }
    await chartJump(g, first.id);
    report.end();
  }
  for (const e of g.takeErrors()) report.fail('journey', `console: ${e.slice(0, 400)}`);
}
