// Playing a sea battle through its real controls (docs/specs/BATTLES.md): your helmsman brings her
// round (R), you fire when she bears (Space), and the bosun's question after each wave is answered
// with the arrows and E, then the reward picked. Shared by tools/battletest.mjs and the playtest
// runner's battle driver (tools/playtest/lib/battle.ts). `S(js)` evaluates `js` in the page with
// `s` bound to the live game session (`window.__flow.debugSession` or the play page's).

/** The battle's snapshot (phase, bears, hull, breakOffs, calm, assist…), or null with no battle. */
export const battleSnap = (S) =>
  S('s.debug.battleRun()?.battle.snapshot({ bears: [0, 0], stores: {} }) ?? null');

/** A key held long enough for a frame's poll to see it (the helm keys are read while held). */
export async function tapKey(page, code) {
  await page.keyboard.down(code);
  await page.waitForTimeout(110);
  await page.keyboard.up(code);
  await page.waitForTimeout(120);
}

/**
 * The player's hands: `tap` holds a key for a few frames, `press` is a quick press. The keyboard by
 * default; a gamepad run passes its own (Space and E as A, R as Y, ArrowDown as the stick down).
 */
export const keyboardHands = (page) => ({
  tap: (code) => tapKey(page, code),
  press: (code) => page.keyboard.press(code),
});

/** Waits for one of `phases`; returns the last snapshot either way. */
export async function waitPhase(page, S, phases, ms = 60_000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await battleSnap(S);
    if (s && phases.includes(s.phase)) return s;
    await page.waitForTimeout(200);
  }
  return battleSnap(S);
}

/**
 * Where the wave's right answer shows on the question card. The answers show shuffled by the
 * voyage's seed, which a fresh import of the shuffle doesn't see in a real voyage, so the card's own
 * buttons are matched by their text; the shuffle is the fallback.
 */
export function rightIndex(page, S, wave) {
  return S(`(async () => {
    const run = s.debug.battleRun();
    const { QUIZZES } = await import('/src/learn/content/index.ts');
    const { quizOptions } = await import('/src/learn/option-order.ts');
    const quiz = QUIZZES.get(run.plan.waves[${Number(wave)}].quiz);
    const norm = (t) => t.replace(/[\`*_]/g, '').replace(/\\s+/g, ' ').trim();
    const answer = norm(quiz.options.find((o) => o.id === quiz.answer).text);
    const shown = [...document.querySelectorAll('.bh-options .bh-choice')].map((b) => norm(b.textContent));
    const i = shown.indexOf(answer);
    return i >= 0 ? i : quizOptions(quiz).findIndex((o) => o.id === quiz.answer);
  })()`);
}

/**
 * Answers the wave's question with the keyboard (the arrows move between the choices, E presses
 * one): the right answer, or with `wrong` the first wrong one. Returns whether it was marked right.
 */
export async function answerQuestion(page, S, wave, { wrong = false, hands = keyboardHands(page) } = {}) {
  const right = await rightIndex(page, S, wave);
  const pick = wrong ? (right === 0 ? 1 : 0) : right;
  // As a player does, watch the highlight: arrow to the answer from wherever the focus is.
  const focused = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.bh-options .bh-choice')].indexOf(document.activeElement),
    );
  for (let k = 0; k < 10; k++) {
    const at = await focused();
    if (at === pick) break;
    await hands.tap(at >= 0 && at > pick ? 'ArrowUp' : 'ArrowDown');
  }
  await hands.press('KeyE');
  await page.waitForTimeout(700);
  return !!(await page.$('.bh-choice.right'));
}

/** The reward after the question: double-shotted on even waves, quick repairs on odd ones. */
export async function pickBonus(page, wave, hands = keyboardHands(page)) {
  if (wave % 2 === 1) await hands.tap('ArrowDown');
  await page.waitForTimeout(150);
  await hands.press('KeyE');
  await page.waitForTimeout(800);
}

/**
 * Fights one wave until it ends (or `ms`): R once for the helmsman and again whenever he lets go,
 * Space whenever a broadside bears. `step()` runs each poll and returns true while you hold the helm
 * yourself (no R); `canFire()` can delay firing while the helm stays active;
 * `hurry()` runs each poll (a test's shortcut); `onFire(first)`, `onHit(first)` and
 * `onStrike(first)` are told each broadside, hit and raider striking. With `holdFire` it never fires
 * and never asks for the helmsman (a captain losing on purpose). Returns what happened.
 */
export async function fightWave(page, S, opts = {}) {
  const { ms = 150_000, step, hurry, onFire, onHit, onStrike, holdFire = false } = opts;
  const hands = opts.hands ?? keyboardHands(page);
  const out = { fired: false, hit: false, struck: false, phase: null };
  if (!holdFire) await hands.press('KeyR');
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await battleSnap(S);
    out.phase = s?.phase ?? null;
    if (!s || s.phase !== 'fight') break;
    const holding = step ? await step() : false;
    if (holdFire) {
      await page.waitForTimeout(400);
      continue;
    }
    if (!s.assist && !holding) await hands.press('KeyR');
    if (hurry) await hurry();
    if ((s.bears[0] || s.bears[1]) && (!opts.canFire || opts.canFire())) {
      const before = await S('s.debug.battleRun().battle.raiders().map((r) => r.hull)');
      await hands.press('Space');
      await onFire?.(!out.fired);
      out.fired = true;
      await page.waitForTimeout(1300);
      const after = await S(
        's.debug.battleRun().battle.raiders().map((r) => ({ hull: r.hull, state: r.state }))',
      );
      if (after.some((r, i) => r.hull < before[i])) {
        await onHit?.(!out.hit);
        out.hit = true;
      }
      if (after.some((r) => r.state === 'struck')) {
        await onStrike?.(!out.struck);
        out.struck = true;
      }
    } else await page.waitForTimeout(400);
  }
  return out;
}
