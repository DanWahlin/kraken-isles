#!/usr/bin/env node
// Plays by finger, on an emulated phone (sideways: upright, it asks to be turned) and a tablet: real
// multi-touch through DevTools, never the keyboard. Ashore: taps through the welcome, walks and runs with one thumb while
// the other looks, hops, pinches, walks up to Nell, talks and taps her lines on, and opens the menu, the
// Chart, the Logbook and the task list. At sea: steers, lashes the wheel and takes it back, then fights the
// first battle through: one thumb steers while a finger fires, and taps answer the bosun. It fails if
// a control doesn't answer, is under 44 px, runs off the screen or lies over another, on a hitch or a page error.
//
//   npx vite --config tools/vite.nohmr.config.mjs --host 127.0.0.1 --port 5353 --strictPort
//   node tools/touchtest.mjs [--base=http://127.0.0.1:5353] [--views=phone,short,small,tablet] [--tier=low]
//   [--webgl] [--shots=<dir>]
import { mkdirSync } from 'node:fs';
import { chromium } from '@playwright/test';
import { battleSnap, fightWave, rightIndex, waitPhase } from './lib/battle-play.mjs';
import { collectLogs, GPU_ARGS, parseFlags, waitForTitle } from './lib/browser.mjs';

const opt = parseFlags();
const base = opt.base || 'http://127.0.0.1:5353';
// `short`: an iPhone's Safari sideways, with its address bar.
// `small`: the smallest iPhone in use.
const VIEWS = { phone: [844, 390], short: [852, 330], small: [667, 375], tablet: [1024, 768] };
const names = String(opt.views || Object.keys(VIEWS)).split(',');
if (opt.shots) mkdirSync(opt.shots, { recursive: true });
const failures = [];

for (const name of names) {
  const [w, h] = VIEWS[name];
  const check = (ok, what) => {
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${what}`);
    if (!ok) failures.push(`${name}: ${what}`);
  };
  const browser = await chromium.launch({
    channel: 'chrome',
    args: [...GPU_ARGS, '--autoplay-policy=no-user-gesture-required'],
  });
  try {
    const context = await browser.newContext({
      viewport: { width: w, height: h },
      hasTouch: true,
      isMobile: true,
      deviceScaleFactor: 2,
    });
    const page = await context.newPage();
    const logs = collectLogs(page, { types: ['error'] });
    await page.goto(`${base}/?debug&tier=${opt.tier || 'low'}${opt.webgl ? '&webgl' : ''}`);
    await waitForTitle(page);
    await play(page, await fingers(context, page), check, [w, h], name);
    check(logs.length === 0, `no page errors ${logs.slice(0, 3).join(' | ')}`);
  } catch (e) {
    check(false, String(e).split('\n')[0]);
  } finally {
    await browser.close();
  }
}
console.log(failures.length ? `\n${failures.length} failed` : '\npassed');
process.exit(failures.length ? 1 : 0);

/** Fingers by number: each can press, move and lift while the others hold. */
async function fingers(context, page) {
  const cdp = await context.newCDPSession(page);
  const on = new Map();
  const send = (type) =>
    cdp.send('Input.dispatchTouchEvent', {
      type,
      touchPoints: [...on].map(([id, [x, y]]) => ({ id, x, y })),
    });
  return {
    async down(id, x, y) {
      on.set(id, [x, y]);
      await send('touchStart');
    },
    async move(id, x, y) {
      on.set(id, [x, y]);
      await send('touchMove');
    },
    async lift(id) {
      on.delete(id);
      await send(on.size ? 'touchMove' : 'touchEnd');
    },
  };
}

async function play(page, touch, check, [w, h], name) {
  const wait = (ms) => page.waitForTimeout(ms);
  const state = () => page.evaluate(() => window.__flow.debugSession.debug.state());
  const screen = () => page.evaluate(() => window.__flow.getState().screen);
  const yaw = () =>
    page.evaluate(() => {
      const e = window.__flow.o.engine.camera.matrixWorld.elements;
      return Math.atan2(-e[8], -e[10]);
    });
  const shot = (k) => opt.shots && page.screenshot({ path: `${opt.shots}/${name}-${k}.png` });
  const tap = async (selector) => {
    const r = await page.locator(selector).first().boundingBox();
    if (!r) throw new Error(`nothing to tap: ${selector}`);
    await touch.down(9, r.x + r.width / 2, r.y + r.height / 2);
    await wait(60);
    await touch.lift(9);
  };
  /** Taps E until nobody's talking. */
  const hush = async () => {
    for (let i = 0; i < 80; i++) {
      const s = await state();
      if (!s.dialogue && !s.welcome && !s.scripting) return wait(600);
      await tap(i % 2 ? '.hud-subtitle' : '.tc-key.act');
      await wait(400);
    }
  };

  /** Presses beside the right choice, slides onto it under the lens, and lifts. */
  async function pictureQuiz(picture) {
    const targets = page.locator('.ci-hotspot-target');
    for (let i = 0; i < (await targets.count()); i++) {
      await picture.scrollIntoViewIfNeeded();
      const r = await targets.nth(i).boundingBox();
      const [x, y] = [r.x + r.width / 2, r.y + r.height / 2];
      await touch.down(1, x + 40, y + 18);
      await wait(120);
      const lens = await page.locator('.ci-hotspot-lens.finger').isVisible();
      await touch.move(1, x, y);
      await wait(120);
      if (i === 0) {
        check(lens, 'a picture quiz has a lens over the finger');
        await shot('lens');
      }
      await touch.lift(1);
      await wait(500);
      if (await page.locator('.ci-hotspot-marker.good').count()) return check(true, 'answers a picture quiz');
      const again = page.getByRole('button', { name: /Try again/ });
      if (await again.count()) await again.tap();
      await wait(300);
    }
    check(false, 'answers a picture quiz');
  }

  /** Upright, the page asks to be turned and nothing runs behind it; turned back, it goes on by itself. */
  async function turnUpright() {
    const clock = () => page.evaluate(() => window.__flow.o.engine.clock.sim);
    const seen = () => page.locator('#turn').isVisible();
    const running = async () => {
      const from = await clock();
      await wait(600);
      return (await clock()) > from;
    };
    check(!(await seen()) && (await running()), 'plays sideways');
    await page.setViewportSize({ width: h, height: w });
    await wait(500);
    await shot('upright');
    check((await seen()) && !(await running()), 'upright, it asks to be turned and holds');
    await page.setViewportSize({ width: w, height: h });
    await wait(500);
    check(!(await seen()) && (await running()) && (await screen()) === 'playing', 'turned back, it goes on');
  }

  /** Sea battle 1, all by finger: the helmsman and the thumb steer, a second finger fires. */
  async function battle() {
    const S = (js) => page.evaluate(`(() => { const s = window.__flow.debugSession; return ${js}; })()`);
    const [sx, sy] = [w * 0.1, h * 0.8];
    await S('s.debug.sailTo(215, -360, 2.2)');
    await touch.down(1, sx, sy);
    await touch.move(1, sx, sy - 60);
    for (let i = 0; i < 300 && !(await S('!!s.debug.battleRun()?.started')); i++) await wait(250);
    await touch.lift(1);
    await page.waitForSelector('.bh-brief', { timeout: 10_000 });
    await wait(400);
    check(
      await page.evaluate(() => document.querySelector('.bh-brief').scrollTop === 0),
      'the briefing opens at its top',
    );
    await shot('briefing');
    await page.locator('.bh-brief-go').tap();
    await S('s.debug.battleRun().battle.setCalm(true)');
    await wait(3000);
    // A crew's two-line caption (battle 3's), beside the passage's chart label.
    await page.evaluate(() => {
      const line = document.querySelector('.hud-subtitle');
      line.innerHTML =
        '<span class="hud-speaker">Wingman</span><span>A line long enough to wrap onto a second row, as the crew\'s do in a battle.</span>';
      line.classList.add('show', 'is-text');
    });
    await waitPhase(page, S, ['fight']);
    await wait(700);
    await layout(page, check, 'in a battle');
    await shot('battle');
    await page.evaluate(() => document.querySelector('.hud-subtitle').classList.remove('show'));

    // The helmsman brings the guns to bear; then the thumb takes the wheel, and holds it while you fire.
    const loaded = () =>
      S(
        `((b) => [0, 1].flatMap((side) => Array.from({ length: b.gunCount() }, (_, g) => b.readiness(side, g))).filter((r) => r >= 1).length)(s.debug.battleRun().battle)`,
      );
    let both = false;
    for (let i = 0; i < 240 && !both; i++) {
      const now = await battleSnap(S);
      if (now.phase !== 'fight') break;
      if (!now.assist) await tap('.bh-assist');
      if (now.bears[0] || now.bears[1]) {
        await touch.down(1, sx, sy);
        await touch.move(1, sx + 50, sy);
        await wait(120);
        const ready = await loaded();
        await tap('.bh-fire');
        await wait(250);
        both = (await loaded()) < ready && !(await battleSnap(S)).assist;
        if (both) await shot('fire');
        await touch.lift(1);
      }
      await wait(400);
    }
    check(both, 'fires while the thumb steers');

    const press = (code) => tap({ KeyR: '.bh-assist', Space: '.bh-fire' }[code]);
    const waves = await S('s.debug.battleRun().plan.waves.length');
    for (let wave = 0; wave < waves; wave++) {
      await waitPhase(page, S, ['fight', 'question']);
      await fightWave(page, S, {
        hands: { press, tap: press },
        // Each raider still has to be hit to strike.
        hurry: () =>
          S(
            's.debug.battleRun().battle.raiders().forEach((r, i) => s.debug.battleRun().battle.debugHull(i, 14))',
          ),
      });
      const asked = await waitPhase(page, S, ['question'], 40_000);
      if (asked?.phase !== 'question') return check(false, `wave ${wave + 1} ends (${asked?.phase})`);
      await wait(700);
      if (wave === 0) {
        await layout(page, check, "at the bosun's question");
        await shot('question');
      }
      await page
        .locator('.bh-options .bh-choice')
        .nth(await rightIndex(page, S, wave))
        .tap();
      await wait(500);
      await page.locator('.bh-picks .bh-choice').first().tap();
    }
    check((await waitPhase(page, S, ['won'], 30_000))?.phase === 'won', 'wins the battle by touch');
  }

  await page.evaluate(() => window.__flow.chooseCaptain());
  await wait(500);
  await page.evaluate(() => window.__flow.newVoyage('woman'));
  await page.waitForFunction(() => window.__flow.getState().screen === 'playing', null, { timeout: 180_000 });
  await wait(1500);
  await page.evaluate(() => window.__flow.debugSession.debug.skipArrival());
  await wait(4500);
  await shot('welcome');
  if (name === 'phone') await turnUpright();
  await hush();
  check(!(await state()).dialogue, 'taps through the welcome');
  await layout(page, check, 'ashore');
  await shot('walk');

  // One thumb walks and runs while the other looks.
  const [sx, sy] = [w * 0.2, h * 0.72];
  const [from, turned] = [await state(), await yaw()];
  await touch.down(1, sx, sy);
  await touch.move(1, sx, sy - 34);
  await wait(700);
  const walk = (await state()).speed;
  await touch.move(1, sx, sy - 75);
  await wait(700);
  const run = (await state()).speed;
  await touch.down(2, w * 0.62, h * 0.35);
  for (let i = 1; i <= 8; i++) {
    await touch.move(2, w * 0.62 + i * 7, h * 0.35);
    await wait(16);
  }
  await touch.lift(2);
  await wait(150);
  check(walk > 0.4 && walk < 1.8 && run > 3, `walks (${walk} m/s), then runs (${run} m/s)`);
  check((await state()).speed > 3, 'runs on when the looking thumb lifts');
  check(Math.abs((await yaw()) - turned) > 0.2, 'looks round while running');
  await tap('.tc-key.hop');
  await wait(120);
  check((await state()).y > from.y + 0.2, 'hops while running');
  await touch.lift(1);
  await wait(900);
  check((await state()).speed < 0.1, 'stops when the thumb lifts');

  const far = () =>
    page.evaluate(() => {
      const s = window.__flow.debugSession.debug.state();
      const c = window.__flow.o.engine.camera.position;
      return Math.hypot(c.x - s.x, c.y - s.y - 1.5, c.z - s.z);
    });
  const before = await far();
  await touch.down(4, w * 0.6, h * 0.4);
  await touch.down(5, w * 0.62, h * 0.45);
  for (let i = 1; i < 10; i++) {
    await touch.move(4, w * 0.6, h * 0.4 - i * 8);
    await touch.move(5, w * 0.62, h * 0.45 + i * 8);
    await wait(16);
  }
  await touch.lift(4);
  await touch.lift(5);
  await wait(700);
  check((await far()) < before - 0.8, 'pinches in');

  // Menus.
  await tap('.tc-key.menu');
  await wait(500);
  check((await screen()) === 'paused', 'opens the menu');
  await page.getByRole('button', { name: 'Resume' }).tap();
  await wait(600);
  await tap('.tc-key.chart');
  await wait(800);
  check((await screen()) === 'chart', 'opens the Chart');
  await page.getByRole('button', { name: /Back/ }).first().tap();
  await wait(600);
  await page.locator('.ci-purse-hint').tap();
  await wait(400);
  check((await page.locator('.ci-logbook').count()) === 1, 'opens the Logbook');
  check(!(await page.locator('.tc').isVisible()), 'the controls step away for a card');
  await page.locator('.ci-logbook .ci-quiz-close').tap();
  await wait(400);
  await page.locator('.ci-tracker-head').tap();
  check((await page.locator('.ci-tracker.collapsed').count()) === 0, 'opens the task list');
  await page.locator('.ci-tracker-head').tap();

  // Up to Nell with the stick, and a word.
  const nell = await page.evaluate(() => {
    const n = window.__flow.debugSession.debug.cast(true).find((c) => c.id === 'nell');
    return { x: n.x, z: n.z };
  });
  await touch.down(1, sx, sy);
  for (let i = 0; i < 260; i++) {
    const s = await state();
    if (s.focus === 'npc:nell') break;
    const r = Math.atan2(nell.x - s.x, nell.z - s.z) - (await yaw());
    await touch.move(1, sx - Math.sin(r) * 70, sy - Math.cos(r) * 70);
    await wait(50);
  }
  await touch.lift(1);
  await wait(400);
  await layout(page, check, 'at a prompt');
  await shot('prompt');
  await tap('.hud-prompt');
  await wait(1300);
  check((await state()).talking, 'a tap on the prompt starts the talk');
  await shot('talk');
  const line = () => page.locator('.hud-subtitle .hud-line').textContent();
  const first = await line();
  await tap('.hud-subtitle');
  await wait(600);
  check((await line()) !== first, 'a tap on the caption moves it on');
  let pictured = false;
  for (let i = 0; i < 80; i++) {
    const picture = page.locator('.ci-hotspot-frame:not(.locked)');
    const card = page.locator('[aria-modal="true"] .ci-btn').last();
    if (!pictured && (await picture.count())) {
      pictured = true;
      await pictureQuiz(picture);
    } else if (await page.locator('.ci-quiz').count()) await page.locator('.ci-quiz-close').tap();
    else if (await card.count()) await card.tap();
    else {
      const s = await state();
      if (!s.dialogue && !s.scripting && !s.talking) break;
      if (s.dialogue) await tap('.tc-key.act');
    }
    await wait(350);
  }

  check(pictured, 'met a picture quiz');

  // Out at sea: the stick steers, and E leaves the wheel and takes it back.
  await page.evaluate(() => {
    const d = window.__flow.debugSession.debug;
    for (let i = 2; i < 12; i++) d.quest(`Q0.${i}`, 'done');
  });
  await wait(600);
  await hush();
  await page.evaluate(() => window.__flow.debugSession.debug.board());
  await page.waitForFunction(() => window.__flow.debugSession.debug.state().mode === 'sail', null, {
    timeout: 30_000,
  });
  await wait(1200);
  check((await page.locator('.tc-hint').textContent()) === 'Steer', 'the stick says Steer');
  await page.evaluate(() => window.__flow.debugSession.debug.sailTo(-101, -330, Math.PI));
  const heading = (await state()).ship.heading;
  await touch.down(1, sx, sy);
  await touch.move(1, sx, sy - 60);
  await wait(2800);
  await touch.move(1, sx + 50, sy);
  await wait(1500);
  await touch.lift(1);
  const s = await state();
  check(s.trim > 0.9 && Math.abs(s.ship.heading - heading) > 0.05, 'raises the sails and steers');
  await layout(page, check, 'at sea');
  await shot('sea');
  await tap('.tc-key.act');
  await wait(900);
  check((await state()).deck !== null, 'E leaves the wheel for the deck');
  await tap('.hud-prompt');
  await wait(900);
  check((await state()).deck === null, 'and takes it back');

  await battle();

  const hitches = await page.evaluate(() => window.__isles.hitches().length);
  check(hitches === 0, `no hitches (${hitches})`);
}

/** Every control that shows is at least 44 px, on the screen, clear of the rest, and on top where it's tapped. */
async function layout(page, check, when) {
  const bad = await page.evaluate(() => {
    const out = [];
    const shown = (e) => e.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    const boxes = [
      ...document.querySelectorAll(
        '.tc-key, .tc-stick, .hud-prompt.show, .hud-compass.show .hud-compass-window, .hud-compass.show .hud-compass-label, .ci-purse, .ci-tracker, .hud-sail.show, .hud-subtitle.show, .hud-chart.show, .bh-top, .bh-skip, .bh-hint, .bh-assist, .bh-side, .bh-fire, .bh-caption, .bh-card.show:not(.banner)',
      ),
    ]
      .filter(shown)
      .map((e) => ({ e, name: e.className, r: e.getBoundingClientRect() }));
    for (const { e, name, r } of boxes) {
      if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight)
        out.push(`${name} is off the screen`);
      if (!e.matches('.tc-key, .hud-prompt, .bh button')) continue;
      if (r.width < 44 || r.height < 44) out.push(`${name} is ${r.width} × ${r.height}`);
      const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
      if (!e.contains(top)) out.push(`${name} is under ${top?.className}`);
    }
    for (let i = 0; i < boxes.length; i++)
      for (let j = i + 1; j < boxes.length; j++) {
        const [a, b] = [boxes[i].r, boxes[j].r];
        const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (x > 1 && y > 1) out.push(`${boxes[i].name} and ${boxes[j].name} overlap`);
      }
    return out;
  });
  check(bad.length === 0, `the controls are clear ${when} ${bad.join('; ')}`);
}
