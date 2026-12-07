/**
 * The battle driver (docs/specs/PLAYTESTS.md §6.4, BATTLES.md): a sea battle played through its real
 * controls with the shared method of tools/battletest.mjs (`tools/lib/battle-play.mjs`). A plan says
 * how: `win` fights every wave and answers each question right; `breakoff` loses the first wave on
 * purpose twice (no helmsman, no shots), takes the Calm seas the battle then offers, and wins;
 * `skip` leaves it with Skip battle. Every check reads probes only.
 */
import {
  answerQuestion,
  battleSnap,
  fightWave,
  pickBonus,
  waitPhase,
  type Hands,
  type SessionEval,
} from '../../lib/battle-play.mjs';
import type { Game } from './game';

export type BattlePlan = 'win' | 'breakoff' | 'skip';

export interface BattleResult {
  plan: BattlePlan;
  id: string | null;
  phase: string | null;
  waves: { wave: number; fired: boolean; hit: boolean; struck: boolean; breakOffs: number }[];
  breakOffs: number;
  calm: boolean;
  /** The battle's id is in the save's won or skipped battles. */
  saved: boolean;
  kraken: Record<string, unknown> | null;
}

/** `S(js)` with `s` bound to the play session (the play page's or the game's). */
export const sessionEval =
  (g: Game): SessionEval =>
  <T>(js: string) =>
    g.js<T>(`(() => { const s = window.__dev.session(); return ${js}; })()`);

/**
 * The run's hands in a battle: the keyboard, or the scripted pad (A fires and presses, Y calls the
 * helmsman, the stick steps between the question's choices).
 */
function hands(g: Game): Hands {
  return {
    tap: async (code) => {
      if (g.pad && code === 'ArrowDown') {
        await g.padAxes([0, 1, 0, 0]);
        await g.wait(140);
        await g.padAxes([0, 0, 0, 0]);
        await g.wait(120);
      } else await g.tap(code);
    },
    press: (code) => g.tap(code),
  };
}

/** The battle in sight is on (the lookout's called sails), or false. */
export async function battleOn(g: Game): Promise<boolean> {
  return g.js<boolean>('!!window.__dev.session()?.debug.battleRun()?.started');
}

/** Plays the battle under way to its end by `plan`. */
export async function playBattle(g: Game, island: string, plan: BattlePlan): Promise<BattleResult> {
  const S = sessionEval(g);
  const page = g.page;
  const fail = (m: string) => g.report.fail(island, `battle: ${m}`);
  const id = await S<string | null>('s.debug.battleRun()?.plan.id ?? null');
  const res: BattleResult = {
    plan,
    id,
    phase: null,
    waves: [],
    breakOffs: 0,
    calm: false,
    saved: false,
    kraken: null,
  };
  g.act('battle', { id, plan });
  // The briefing first (Enter sets sail), then the lookout's call and the fog.
  await g.wait(700);
  if (await page.$('.bh-brief')) {
    await g.shot('battle-briefing');
    await g.tap('Enter');
  }
  await g.wait(2500);
  await g.shot('battle-sighting');
  if (plan === 'skip') {
    g.act('click', { sel: 'bh-skip' });
    await page.click('.bh-skip');
    await g.wait(800);
    const s = await battleSnap(S);
    res.phase = s?.phase ?? 'skipped';
    if (s && s.phase !== 'skipped') fail(`it's ${s.phase} after Skip battle`);
    res.saved = await saved(g, id);
    if (!res.saved) fail(`the skip of ${id} wasn't saved`);
    await g.shot('battle-skipped');
    return res;
  }
  const waves = await S<number>('s.debug.battleRun().plan.waves.length');
  const kraken = await S<boolean>('!!s.debug.battleRun().kraken');
  let losses = plan === 'breakoff' ? 2 : 0;
  for (let wave = 0; wave < waves;) {
    const at = await waitPhase(page, S, ['fight', 'event'], 90_000);
    if (at?.phase === 'event') {
      // A beat between waves (the kraken's): watch it out.
      await waitPhase(page, S, ['fight', 'lull', 'question', 'won', 'breakoff'], 60_000);
      continue;
    }
    if (at?.phase !== 'fight') {
      fail(`wave ${wave + 1} never began (${at?.phase})`);
      break;
    }
    const losing = losses > 0;
    const out = await fightWave(page, S, {
      hands: hands(g),
      holdFire: losing,
      ms: losing ? 240_000 : 300_000,
      onFire: async (first) => {
        if (first) {
          await g.wait(450);
          await g.shot(`battle-wave${wave + 1}-broadside`);
        }
      },
      onStrike: async (first) => {
        if (first) {
          await g.wait(1200);
          await g.shot(`battle-wave${wave + 1}-strike`);
        }
      },
    });
    const s = await waitPhase(page, S, ['lull', 'question', 'breakoff', 'event', 'won'], 30_000);
    res.breakOffs = s?.breakOffs ?? res.breakOffs;
    if (s?.phase === 'breakoff') {
      g.act('breakoff', { wave: wave + 1, n: s.breakOffs });
      await g.shot(`battle-breakoff-${s.breakOffs}`);
      // Fighting to win, a break-off is part of the battle's own rules (the wave starts again).
      if (losses > 0) losses--;
      else g.report.note(`battle: broke off on wave ${wave + 1} while fighting to win (hull ran out)`);
      if (plan === 'breakoff' && s.breakOffs >= 2 && !s.calm) {
        const calm = page.locator('.bh-card .bh-choice', { hasText: /calm seas/i });
        if (await calm.count()) {
          g.act('click', { sel: 'calm seas' });
          await calm.first().click();
          await g.wait(300);
          await g.shot('battle-calm-seas');
        } else if (plan === 'breakoff') fail('no Calm seas offered after two break-offs');
      }
      continue;
    }
    if (losing) {
      fail(`losing on purpose didn't break off wave ${wave + 1} (${s?.phase})`);
      losses = 0;
    }
    res.waves.push({ wave: wave + 1, ...out, breakOffs: s?.breakOffs ?? 0 });
    if (s?.phase === 'won') break;
    if (s?.phase !== 'lull' && s?.phase !== 'question') {
      fail(`wave ${wave + 1} didn't end (${s?.phase})`);
      break;
    }
    const q = await waitPhase(page, S, ['question'], 40_000);
    if (q?.phase === 'question') {
      await g.wait(900);
      await g.shot(`battle-wave${wave + 1}-question`);
      if (!(await answerQuestion(page, S, wave, { hands: hands(g) })))
        fail(`the right answer wasn't marked right on wave ${wave + 1}`);
      await pickBonus(page, wave, hands(g));
    }
    wave++;
  }
  const won = await waitPhase(page, S, ['won'], 60_000);
  res.phase = won?.phase ?? null;
  res.calm = !!won?.calm;
  if (won?.phase !== 'won') fail(`it wasn't won (${won?.phase})`);
  if (plan === 'breakoff' && !res.calm) fail('Calm seas was never on');
  if (plan === 'breakoff' && res.breakOffs < 2) fail(`only ${res.breakOffs} break-off(s)`);
  if (kraken) {
    const log = await S<Record<string, unknown> | null>(
      '(() => { const k = s.debug.battleRun()?.kraken; return k ? { ...k.log, stage: k.stage } : null; })()',
    );
    res.kraken = log;
    if (!log?.flagshipTaken) fail('the kraken never took the flagship');
  }
  await g.wait(2500);
  await g.shot('battle-won');
  res.saved = await saved(g, id);
  if (!res.saved) fail(`the win of ${id} wasn't saved`);
  return res;
}

/** The save lists the battle as done (won or skipped). */
async function saved(g: Game, id: string | null): Promise<boolean> {
  if (!id) return false;
  return g.js<boolean>(
    `(window.__dev.session()?.battle?.done?.() ?? []).includes(${JSON.stringify(id)}) || Object.keys(localStorage).some((k) => k.endsWith('.save.v1') && (JSON.parse(localStorage.getItem(k) ?? 'null')?.battles ?? []).includes(${JSON.stringify(id)}))`,
  );
}
