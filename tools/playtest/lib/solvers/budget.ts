/**
 * Budget (docs/specs/PLAYTESTS.md §6.4): the Model Market. Walk to the counter, take each work order
 * from the board, hire a model and an effort that fit it, pay, read the grade, and retry where the
 * grade offers it (the lesson's practice needs a Retry of a hard job). Every move is a click on the
 * stall's own buttons; the hooks only say what a fit is (Wingman's second hint) and what's on screen.
 */
import { targetsFor, use, quiet } from '../act';
import type { Game } from '../game';
import { askHints, followThrough, force, hooksOf, standBy, stillOwned, tick } from './common';
import type { SolveContext, Solver } from './types';

type P = { x: number; z: number };
type Fit = { pick: string; effort: string | null };
type Draft = {
  auto: boolean;
  category: string;
  model: string;
  effort: string;
  level: string;
  pending: 'model' | 'effort' | null;
};
type Result = { job: string; feedback: { outcome: string; retry: 'short' | 'again' | null } };
type MarketView = {
  screen: 'board' | 'hire' | 'result';
  job: string | null;
  jobs: { id: string; done: boolean }[];
  draft: Draft;
  result: Result | null;
  practice: { quick: boolean; retry: boolean } | null;
};
type MarketState = { open: boolean; view: MarketView; purse: number; done: string[] };

const MARKET_MS = 5 * 60_000;
/** Hires on one work order before the run gives up on it (a fit is the first or second). */
const MOST_HIRES = 5;
/** The starfish a short purse is topped up with (a test's top-up, noted in the report). */
const TOP_UP = 16;

const sel = (attr: string, v: string) => `[${attr}=${JSON.stringify(v)}]`;

/** Clicks a button on the stall's card; false when it isn't there. */
async function click(g: Game, css: string, what: Record<string, unknown>): Promise<boolean> {
  g.act('click', what);
  const ok = await g.page
    .click(css, { timeout: 3000 })
    .then(() => true)
    .catch(() => false);
  await g.wait(350);
  return ok;
}

/** The last button of a group a Retry still takes (the largest pick, or the most effort). */
async function lastOpen(g: Game, attr: 'data-pick' | 'data-effort', skip?: string): Promise<string | null> {
  return g.js<string | null>(`(() => {
    const all = [...document.querySelectorAll('[${attr}]')]
      .filter((b) => b.getAttribute('aria-disabled') !== 'true')
      .map((b) => b.getAttribute('${attr}'))
      .filter((v) => v && v !== ${JSON.stringify(skip ?? '')});
    return all.length ? all[all.length - 1] : null;
  })()`);
}

async function firstOpen(g: Game, attr: 'data-pick' | 'data-effort', skip?: string): Promise<string | null> {
  return g.js<string | null>(`(() => {
    const b = [...document.querySelectorAll('[${attr}]')].find(
      (b) => b.getAttribute('aria-disabled') !== 'true' && b.getAttribute('${attr}') !== ${JSON.stringify(skip ?? '')});
    return b ? b.getAttribute('${attr}') : null;
  })()`);
}

/** Walks to the counter and presses E (reads a keeper's line through first); the hook opens it, with a fail. */
async function openStall(ctx: SolveContext): Promise<boolean> {
  const { g, isle, puzzle, runtimeId: id } = ctx;
  const counterId = `${id}:counter`;
  const isOpen = `!!${hooksOf(id)}?.state().open`;
  for (let n = 0; n < 12 && (await g.state()).dialogue; n++) {
    await g.tap('KeyE');
    await g.wait(500);
  }
  const t = (await targetsFor(g, [counterId])).find((x) => x.on);
  if (t && (await use(g, isle.id, t, { quiet: true })) && (await g.waitFor(isOpen, 6000))) return true;
  const c = await g.puzzle<P>(id, 'counter');
  if (c && (await standBy(g, c.x, c.z, (f) => f === counterId, { reach: [1.6, 2.2] }))) {
    for (let n = 0; n < 3; n++) {
      g.act('use', { id: counterId });
      await g.tap('KeyE');
      if (await g.waitFor(isOpen, 4000)) return true;
      // The keeper's hello can take the first E.
      for (let k = 0; k < 12 && (await g.state()).dialogue; k++) {
        await g.tap('KeyE');
        await g.wait(500);
      }
    }
  }
  g.report.fail(isle.id, `${puzzle.name}: the counter never opens the work order`);
  await g.puzzle(id, 'open');
  return g.waitFor(isOpen, 6000);
}

/** Sets the hire on the card: a pick, then its effort (or the house level). */
async function hire(g: Game, pick: string | null, effort: string | null): Promise<void> {
  if (pick) await click(g, sel('data-pick', pick), { pick });
  if (effort) await click(g, sel('data-effort', effort), { effort });
}

/** Pays; a short purse is topped up first (noted), the way a player would go find starfish. */
async function pay(ctx: SolveContext, s: MarketState): Promise<void> {
  const { g, isle, puzzle } = ctx;
  if (s.view.draft.pending) {
    g.report.fail(isle.id, `${puzzle.name}: paying with the ${s.view.draft.pending} still to choose`);
  }
  const short = await g.js<boolean>(
    `document.querySelector('[data-primary]')?.getAttribute('aria-disabled') === 'true'`,
  );
  if (short && !s.view.draft.pending) {
    g.report.note(`${puzzle.name}: purse short (${s.purse} ★), topped up ${TOP_UP}`);
    await g.js(`window.__dev.learn?.refundStarfish(${TOP_UP})`);
    await g.wait(300);
  }
  await click(g, '[data-primary]', { pay: s.view.job });
  await g.wait(600);
}

export const market: Solver = async (ctx) => {
  const { g, isle, puzzle, mode, runtimeId: id } = ctx;
  const state = () => g.puzzle<MarketState>(id, 'state');
  if (mode === 'hint') await askHints(g, 2);
  const wronged = new Set<string>();
  const shots = new Set<string>();
  const hires = new Map<string, number>();
  const t0 = Date.now();
  for (;;) {
    tick(ctx);
    if (!(await stillOwned(ctx))) break;
    const s = await state();
    if (!s) return force(ctx);
    if (Date.now() - t0 > MARKET_MS) {
      g.report.fail(
        isle.id,
        `${puzzle.name}: not done in ${MARKET_MS / 60_000} min (${s.done.length}/${s.view.jobs.length} jobs)`,
      );
      return force(ctx);
    }
    if (!s.open) {
      if (!(await openStall(ctx))) return force(ctx);
      continue;
    }
    const v = s.view;
    if (v.screen === 'board') {
      const needRetry = !!v.practice && !v.practice.retry;
      // The next open order; when every one's done but the practice wants a Retry, any order that offers one.
      const next =
        v.jobs.find((j) => !j.done) ??
        (needRetry ? v.jobs.find((j) => (hires.get(j.id) ?? 0) < MOST_HIRES) : undefined);
      if (!next) {
        await g.wait(600);
        continue;
      }
      if ((hires.get(next.id) ?? 0) >= MOST_HIRES) {
        g.report.fail(isle.id, `${puzzle.name}: ${next.id} not right after ${MOST_HIRES} hires`);
        return force(ctx);
      }
      if (!(await click(g, sel('data-job', next.id), { job: next.id }))) {
        g.report.fail(isle.id, `${puzzle.name}: no button for ${next.id}`);
        await g.puzzle(id, 'pickJob', next.id);
      }
      continue;
    }
    if (v.screen === 'hire' && v.job) {
      const job = v.job;
      hires.set(job, (hires.get(job) ?? 0) + 1);
      if (v.draft.pending) {
        // A Retry: a different model (the largest pick it still takes) or more effort.
        const pick = await lastOpen(g, 'data-pick', 'auto');
        await hire(g, pick, null);
        await hire(g, null, await lastOpen(g, 'data-effort'));
      } else if (mode === 'wrongFirst' && !wronged.has(job)) {
        // The cheapest hire first: a hard order falls short, and the grade offers a Retry.
        wronged.add(job);
        await hire(g, await firstOpen(g, 'data-pick', 'auto'), null);
        await hire(g, null, await firstOpen(g, 'data-effort'));
      } else {
        const hinted =
          mode === 'hint' && (await g.js<boolean>(`!!document.querySelector('.ci-mm-pick.is-hint')`));
        if (hinted) {
          g.act('hint', { job });
          await click(g, '.ci-mm-pick.is-hint', { pick: 'hinted' });
          await click(g, '[data-effort].is-hint', { effort: 'hinted' });
        } else {
          const fit = await g.puzzle<Fit>(id, 'fits', job);
          if (!fit) return force(ctx);
          await hire(g, fit.pick, fit.effort);
        }
      }
      const now = await state();
      if (now?.open && now.view.screen === 'hire') await pay(ctx, now);
      continue;
    }
    if (v.screen === 'result' && v.result) {
      const f = v.result.feedback;
      // One shot of each outcome a job shows (the stamp, and what came back).
      const shotKey = `${v.result.job}-${f.outcome}`;
      if (!shots.has(shotKey)) {
        shots.add(shotKey);
        await g.shot(`market-${shotKey}`);
      }
      const practiceRetry = !!v.practice && !v.practice.retry;
      if (f.retry === 'short') await click(g, sel('data-retry', 'effort'), { retry: 'effort' });
      else if (f.retry === 'again' && practiceRetry)
        await click(g, sel('data-retry', 'model'), { retry: 'model' });
      else await click(g, '[data-primary]', { ok: v.result.job });
      continue;
    }
    await g.wait(400);
  }
  // Step away from the counter: the card closes, and the keeper's line plays out.
  for (let n = 0; n < 3 && (await state())?.open; n++) {
    g.act('key', { code: 'Escape' });
    await g.tap('Escape');
    await g.wait(500);
  }
  await ctx.d.run(`${puzzle.name} done`, quiet, 60_000);
  await followThrough(ctx);
  return 'played';
};
