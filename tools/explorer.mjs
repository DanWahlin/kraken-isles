#!/usr/bin/env node
// An unscripted "first-time player" run of an island: a few times a second it reads what a player can
// see (the tracker's task, the compass, the prompt, an open talk, question or card with its buttons,
// and what is near), asks a decision model (tools/lib/decision.mjs) to choose a move, and makes
// that move with real keys and clicks. Accelerated runs handle routine moves locally. The scripted play-throughs
// (tools/lib/island-play.mjs) prove an island can be finished; this one shows where a player with no
// script hesitates. It keeps a trail of every decision, flags the stuck moments (walking into
// something, standing about, walking without getting nearer, a move the model was unsure of, a wrong
// answer), takes a still of each, and writes a JSON report and a Markdown summary.
//
// What it may use: only what is on screen. It never reads the pack's right answers, never teleports,
// and never calls the debug hooks that move a quest on. Two things are set up before play, as the
// scripted runs do: the islands before this one are marked done, and the ship is put at this island's
// quay (the chart's fast travel). The model gets game state only (no names, paths or machine details).
//
//   node tools/explorer.mjs --island=tidewheel --minutes=10 --watch
//     [--base=http://localhost:5301] [--out=tmp/explorer/<island>] [--watch[=port]] [--tick=300]
//     [--mode=human|accelerated|completion] [--max-decisions=180] [--idle=20] [--verbose] [--webgl] [--tier=high]
// It needs a dev server (HMR off: `npx vite --config tools/vite.nohmr.config.mjs`) and the model's
// settings (AI_DECISION_ENDPOINT, AI_DECISION_KEY, AI_DECISION_MODEL) in the environment, the project's
// `.env` or `~/.env`.
import { appendFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import {
  MOUSE_SENSITIVITY,
  collectLogs,
  dragCamera,
  launchChrome,
  parseFlags,
  watchPage,
} from './lib/browser.mjs';
import { DecisionError, createDecision, decisionSettings } from './lib/decision.mjs';
import { createProgressWatch, createQuizMemory, nextTile } from './lib/explorer-completion.mjs';
import {
  acceleratedChoice,
  answerKey,
  createDetourMemory,
  createEpisodes,
  createStuckWatch,
  isMoving,
  otherControl,
  promptKey,
  questionKey,
  sideOf,
  steerKeys,
  summarize,
} from './lib/explorer-trail.mjs';
import { ISLAND_IDS, island as islandOf } from './lib/islands.mjs';

const opt = parseFlags();
const mode = opt.mode ?? 'human';
const completion = mode === 'completion';
const finished = 'every task on the island was done';
if (!completion && mode !== 'human' && mode !== 'accelerated')
  throw new Error('Use --mode=human, --mode=accelerated or --mode=completion');
const fast = mode !== 'human';
const isle = islandOf(typeof opt.island === 'string' ? opt.island : 'tidewheel');
const minutes = Number(opt.minutes) > 0 ? Number(opt.minutes) : completion ? 30 : 10;
const maxDecisions =
  opt['max-decisions'] === undefined ? (completion ? 900 : null) : Number(opt['max-decisions']);
const stallSeconds = 90;
if (
  maxDecisions !== null &&
  (!Number.isSafeInteger(maxDecisions) || maxDecisions < 1 || opt['max-decisions'] === true)
)
  throw new Error('Use a positive integer for --max-decisions');
const base = opt.base || 'http://localhost:5301';
const out = opt.out || `tmp/explorer/${isle.id}${fast ? `-${mode}` : ''}`;
const tickMs = Number(opt.tick) > 0 ? Number(opt.tick) : fast ? 120 : 300;
const watchPort = opt.watch ? (opt.watch === true ? 5390 : Number(opt.watch)) : 0;
const say = (m) => console.log(`${new Date().toISOString().slice(11, 19)} ${m}`);

const decision = createDecision(decisionSettings());
rmSync(out, { recursive: true, force: true });
mkdirSync(`${out}/stills`, { recursive: true });

// What the model is told about the game: what a player learns from the title and the help line.
const GAME =
  'You are a first-time player of Kraken Isles, a 3D island adventure that teaches the GitHub Copilot ' +
  'app. You have never seen this island and have no guide: you know only what is on screen now.';
const ASK = {
  walk:
    `${GAME} You are walking. The tracker names your task, and the compass's gold marker shows the way ` +
    'to it. Walk to the marker, press E when the prompt offers what the task needs, and go round what ' +
    'blocks you. Choose the next move.',
  talk:
    `${GAME} Someone is talking, and the line is on screen. Read it before you move on. ` +
    'Choose the next move.',
  panel:
    `${GAME} A panel is open over the game. Read it, and use what you were told, to choose which ` +
    'button to press. You are only playing the game. Choose Later for work in another app or terminal; ' +
    'you have not done that work. For a question, choose the answer you believe is right. Once you have read a ' +
    'page or a result, press the button that moves on.',
  scene: `${GAME} A cut scene is playing. Choose the next move.`,
  sail: `${GAME} You are aboard your ship at the quay, but your task is ashore. Choose the next move.`,
};

// The panels a player can have open: every dialog, and the enlarged picture (an overlay with no
// dialog role). The one in front is the last that no other panel covers at its middle.
const PANELS = '[role="dialog"], [role="alertdialog"], .ci-learn-backdrop.dark';

/** What is on screen, read in the page (the DOM first, then the page's read-only state hooks). */
function observe(PANELS) {
  const dev = window.__dev;
  const session = dev.session();
  const st = dev.state();
  const learn = dev.learn.getState();
  const clean = (s) => (s ?? '').replace(/\s+/g, ' ').trim();
  const seen = (e) =>
    !!e &&
    e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) &&
    e.getBoundingClientRect().width > 1;
  /** An element's words as they read on screen (its text nodes, spaced), less anything under `skip`. */
  const words = (root, skip) => {
    if (!root) return '';
    const parts = [];
    const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (skip && n.parentElement?.closest(skip)) continue;
      const w = clean(n.textContent);
      if (w) parts.push(w);
    }
    return parts.join(' ').replace(/ ([,.;:!?”’)])/g, '$1');
  };
  const one = (sel, root = document) => {
    const e = root.querySelector(sel);
    return seen(e) ? e : null;
  };
  const hud = document.querySelector('.hud');

  // The compass: the marker's place in its window is the turn to the target (the window shows 180°).
  let compass = null;
  const box = one('.hud-compass.show.has-target');
  const marker = box && one('.hud-compass-marker.show:not(.optional)', box);
  const win = box?.querySelector('.hud-compass-window');
  if (box && marker && win) {
    const w = win.getBoundingClientRect();
    const m = marker.getBoundingClientRect();
    const metres = clean(box.querySelector('.hud-compass-label .dist')?.textContent);
    const km = /km/.test(metres);
    compass = {
      label: clean(box.querySelector('.hud-compass-label .name')?.textContent),
      distanceText: metres,
      distance: (parseFloat(metres) || 0) * (km ? 1000 : 1),
      deg: Math.round(((m.left + m.width / 2 - (w.left + w.width / 2)) / w.width) * 180),
      edge: marker.classList.contains('edge-left') || marker.classList.contains('edge-right'),
      level: clean(box.querySelector('.hud-compass-label .level')?.getAttribute('title')),
      optional: clean(box.querySelector('.hud-compass-second')?.textContent),
    };
  }

  const tasks = (learn.tracker?.tasks ?? []).map((t) => ({
    id: t.id,
    title: t.title,
    task: t.task,
    detail: t.detail,
    status: t.status,
    optional: !!t.optional,
  }));

  // The open panel: the last dialog on the page, its words, and its buttons as a player meets them.
  let panel = null;
  const inFront = (e) => {
    const r = e.getBoundingClientRect();
    const y = Math.max(2, Math.min(innerHeight - 2, r.top + r.height / 2));
    const over = document.elementFromPoint(r.left + r.width / 2, y)?.closest(PANELS);
    return !over || over === e || e.contains(over);
  };
  const dialog = [...document.querySelectorAll(PANELS)].filter(seen).filter(inFront).at(-1);
  if (dialog) {
    const marks = (b) =>
      [
        b.getAttribute('aria-checked') === 'true' || b.getAttribute('aria-pressed') === 'true'
          ? 'selected'
          : '',
        b.classList.contains('good') ? 'marked right' : '',
        b.classList.contains('bad') ? 'marked wrong' : '',
        (b.closest('.is-tried') || b.classList.contains('is-tried')) && !/\(tried\)/.test(b.textContent)
          ? 'tried already'
          : '',
        b.classList.contains('used') ? 'matched already' : '',
        b.querySelector('.ci-match-chip') ? `matched with "${words(b.querySelector('.ci-match-chip'))}"` : '',
        b.classList.contains('focus') ? 'the one being matched now' : '',
      ].filter(Boolean);
    const all = [...dialog.querySelectorAll('button, [role="button"], a[href]')].filter(seen);
    const buttons = [];
    let links = 0;
    all.forEach((b, index) => {
      if (b.disabled || b.getAttribute('aria-disabled') === 'true') return;
      // A link out of the game (the course on github.com) is not a move in it.
      if (b.tagName === 'A') return void links++;
      const label = clean(b.getAttribute('aria-label')) || words(b, '.ci-match-chip, .ci-mark');
      if (!label) return;
      const group = b.classList.contains('ci-match-left')
        ? 'left'
        : b.classList.contains('ci-match-right')
          ? 'right'
          : b.classList.contains('ci-quiz-close')
            ? 'close'
            : null;
      buttons.push({
        index,
        label: label.slice(0, 220),
        marks: marks(b),
        group,
        tried: b.classList.contains('is-tried'),
      });
    });
    const tone = (sel) => dialog.querySelector(sel);
    const title = clean(
      dialog.getAttribute('aria-label') ||
        document.getElementById(dialog.getAttribute('aria-labelledby') ?? '')?.textContent,
    );
    const quiz = dialog.classList.contains('ci-quiz');
    const card = dialog.classList.contains('ci-sc');
    const checkboxes = [...dialog.querySelectorAll('.ci-option[role="checkbox"]')];
    const order = [...dialog.querySelectorAll('.ci-order-item')];
    const rows = checkboxes.length ? checkboxes : order;
    const tiles = dialog.querySelector('.ci-cr-grid');
    const crew = (el) => clean(el.querySelector('span')?.textContent);
    panel = {
      kind: quiz
        ? clean(dialog.querySelector('.ci-quiz-kicker')?.textContent) || 'Question'
        : card
          ? 'Choice'
          : dialog.classList.contains('ci-page-card')
            ? 'Page'
            : dialog.classList.contains('ci-learn-backdrop')
              ? 'Picture, enlarged'
              : clean(dialog.className.split(' ')[0]),
      // A question, not a card with one way on (a demo that plays when its only button is pressed).
      asks: quiz || (card && buttons.filter((b) => !/^\d+ (Leave|Skip)\b/.test(b.label)).length > 1),
      single: quiz && dialog.matches('.ci-quiz-mc, .ci-quiz-scenario, .ci-quiz-hotspot'),
      picture: !!dialog.querySelector('.ci-hotspot-frame'),
      // An answer in several presses, marked when Check is pressed (choose all, put in order, match).
      checked: ['multi', 'ordering', 'matching'].some((k) => dialog.classList.contains(`ci-quiz-${k}`)),
      // A matching question: each left item, what it is matched with, and its mark after a Check.
      matching: dialog.querySelector('.ci-match')
        ? [...dialog.querySelectorAll('.ci-match-left')].map((b) => ({
            left: words(b, '.ci-match-chip, .ci-mark'),
            right: words(b.querySelector('.ci-match-chip')) || null,
            now: b.classList.contains('focus'),
            mark: b.classList.contains('good') ? 'right' : b.classList.contains('bad') ? 'wrong' : null,
          }))
        : null,
      title: title.slice(0, 200),
      text: words(dialog, 'button, [role="button"], a[href], [aria-hidden="true"], .ci-sc-live').slice(
        0,
        900,
      ),
      buttons,
      quizRows: rows.map((row) => ({
        label: words(checkboxes.length ? row : row.querySelector('.ci-order-text'), '.ci-box, .ci-mark'),
        selected: row.getAttribute('aria-checked') === 'true',
        mark: row.classList.contains('bad') ? 'wrong' : row.classList.contains('good') ? 'right' : null,
        index: all.indexOf(checkboxes.length ? row : row.querySelector('.ci-order-btns button')),
      })),
      multi: !!checkboxes.length,
      board: tiles
        ? {
            gates: [...dialog.querySelectorAll('.ci-cr-gates > span')].map((el) =>
              el.classList.contains('is-shut') ? '' : crew(el),
            ),
            wheels: [...dialog.querySelectorAll('.ci-cr-wheels > span')].map(crew),
            cells: [...tiles.querySelectorAll('[role="row"]')].map((row) =>
              [...row.querySelectorAll('[role="gridcell"]')].map((tile) => ({
                label: tile.getAttribute('aria-label'),
                index: all.indexOf(tile),
              })),
            ),
          }
        : null,
      crews: [...dialog.querySelectorAll('.ci-cr-crew')].map((row) => ({
        order: words(row.querySelector('.ci-cr-crew-order')),
        wrong: !!row.querySelector('.ci-cr-verdict.is-bad'),
        choices: [...row.querySelectorAll('button')].map((b) => all.indexOf(b)),
      })),
      choice: card,
      letters: dialog.classList.contains('ci-ll'),
      market: dialog.classList.contains('ci-mm')
        ? {
            jobs: [...dialog.querySelectorAll('[data-job]')].map((b) => ({
              index: all.indexOf(b),
              size: words(b.querySelector('.ci-mm-job-size')),
            })),
            remaining: words(dialog.querySelector('.ci-mm-practice li:not(.is-done)')),
            live: [...dialog.querySelectorAll('[data-live] button')].map((b) => all.indexOf(b)),
            retry: all.indexOf(dialog.querySelector('[data-retry]')),
            primary: all.indexOf(dialog.querySelector('[data-primary]')),
            close: all.indexOf(dialog.querySelector('.ci-mm-close')),
          }
        : null,
      dial: !!dialog.querySelector('[data-choice="·turn-on"]'),
      stage: words(dialog.querySelector('.ci-cr-eyebrow, .ci-ll-text, .ci-mm-ticket-title, .ci-sc-prompt')),
      ready: !dialog.querySelector('.ci-cr-go:disabled'),
      links,
      // The panel's word on the last answer (a question's feedback, a card's message), and its tone.
      feedback: words(dialog.querySelector('.ci-quiz-feedback, .ci-sc-message, .ci-cr-message')),
      verdict: tone('.ci-quiz-feedback.good, .ci-sc-message.is-good, .ci-cr-message.is-good')
        ? 'right'
        : tone('.ci-quiz-feedback.bad, .ci-sc-message.is-bad, .ci-cr-message.is-bad')
          ? 'wrong'
          : null,
    };
  }

  // What is near (the things with a prompt), by the turn from the view to each: positive is right.
  const yaw = session.camera.yaw;
  const nearby = session.debug
    .near(st.x, st.z, 14)
    .filter((n) => n.id !== 'unstuck')
    .slice(0, 6)
    .map((n) => {
      let rel = Math.atan2(n.x - st.x, -(n.z - st.z)) - (Math.PI - yaw);
      rel = ((((rel + Math.PI) % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI)) - Math.PI;
      return { id: n.id, d: +n.d.toFixed(1), deg: Math.round((rel * 180) / Math.PI), on: n.on };
    });

  const sub = one('.hud-subtitle.show');
  const promptEl = one('.hud-prompt.show');
  const label = one('.hud-chart.show');
  return {
    mode: st.mode,
    x: st.x,
    y: st.y,
    z: st.z,
    speed: st.speed,
    wet: st.depth > 0.25,
    dialogue: !!st.dialogue || !!st.welcome,
    cinematic: !!hud?.classList.contains('cinematic') || !!learn.cinematic,
    skip: !!one('.hud-skip'),
    sceneText: label ? clean(label.querySelector('.hud-chart-sr')?.textContent).slice(0, 300) : '',
    subtitle: sub
      ? {
          speaker: clean(sub.querySelector('.hud-speaker')?.textContent),
          text: clean(sub.querySelector('.hud-line')?.textContent),
        }
      : null,
    prompt: promptEl ? words(promptEl).replace(/^(\S+) /, '$1: ') : null,
    readout: words(one('.hud-term.show')),
    toast: clean(one('.hud-toast.show')?.textContent) || null,
    compass,
    tracker: learn.tracker
      ? { island: learn.tracker.island, goal: learn.tracker.goal, next: learn.tracker.next, tasks }
      : null,
    panel,
    nearby,
  };
}

/** A button of the open panel by its place among the panel's controls: scrolled into view, its centre. */
function buttonSpot([index, label, PANELS]) {
  const seen = (e) => e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const inFront = (e) => {
    const r = e.getBoundingClientRect();
    const y = Math.max(2, Math.min(innerHeight - 2, r.top + r.height / 2));
    const over = document.elementFromPoint(r.left + r.width / 2, y)?.closest(PANELS);
    return !over || over === e || e.contains(over);
  };
  const dialog = [...document.querySelectorAll(PANELS)].filter(seen).filter(inFront).at(-1);
  const b = dialog && [...dialog.querySelectorAll('button, [role="button"], a[href]')].filter(seen)[index];
  const text = (b?.getAttribute('aria-label') || b?.textContent || '').replace(/\s+/g, '');
  if (!b || b.disabled || !text.startsWith(label.replace(/\s+/g, '').slice(0, 30))) return null;
  const before = b.getBoundingClientRect();
  const hidden =
    before.bottom > innerHeight || before.top < 0 || before.right > innerWidth || before.left < 0;
  b.scrollIntoView({ block: 'nearest' });
  const r = b.getBoundingClientRect();
  const x = r.left + r.width / 2;
  const y = r.top + r.height / 2;
  // Something outside the panel lies over the button: a click would land on that instead. (A
  // picture question's targets take their clicks through the picture, which is the panel's own.)
  const top = document.elementFromPoint(x, y);
  const covered = !!top && !dialog.contains(top) && !top.contains(dialog);
  return { x, y, hidden, covered };
}

const browser = await launchChrome({ autoplay: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const logs = collectLogs(page, { types: ['error'] });
// A link out of the game opens a tab: shut it (the run stays in the game).
page.context().on('page', (p) => void p.close().catch(() => {}));
const stopWatch = watchPort ? await watchPage(page, watchPort) : null;
if (watchPort) say(`watch: http://localhost:${watchPort}`);

const flags = `${opt.webgl ? '&webgl' : ''}${opt.tier ? `&tier=${opt.tier}` : ''}`;
await page.goto(`${base}/devpages/play.html?auto&quiet&${isle.flag}&shot${flags}`, { waitUntil: 'load' });
await page.waitForFunction(() => window.__dev?.ready === true && window.__dev.session(), null, {
  timeout: 180000,
});
await page.waitForTimeout(1500);

// Set-up, not play: the islands before this one done, and the ship at this island's quay.
if (!isle.home) {
  const prior = ISLAND_IDS.slice(0, ISLAND_IDS.indexOf(isle.id));
  await page.evaluate(async (islands) => {
    const { islandQuestList } = await import('/src/course/active.ts');
    const d = window.__dev.session().debug;
    for (const id of islands.flatMap((i) => islandQuestList(i).map((q) => q.id))) d.quest(id, 'done');
  }, prior);
  await page.waitForTimeout(800);
  const quay = await page.evaluate((id) => window.__dev.session().islandQuay(id), isle.id);
  if (!quay) throw new Error(`${isle.name} isn't open after the islands before it`);
  await page.evaluate((q) => window.__dev.session().travel(q.x, q.z, q.heading), quay);
  await page.waitForFunction((id) => window.__dev.session().island === id, isle.id, { timeout: 120000 });
}
// A reload starts the game over at the home island (a lost graphics device, a restarted server): the
// run can't go on from there.
let reloaded = false;
page.on('load', () => (reloaded = true));
say(`${mode} play begins on ${isle.name}: ${minutes} min, observe every ${tickMs} ms or so`);

// ── The player's hands: keys held between decisions, taps, and clicks. ─────────────────────────────
const held = new Set();
async function hold(keys) {
  for (const k of [...held])
    if (!keys.includes(k)) {
      held.delete(k);
      await page.keyboard.up(k);
    }
  for (const k of keys)
    if (!held.has(k)) {
      held.add(k);
      await page.keyboard.down(k);
    }
}
const press = async (key) => {
  // E with Shift held is another action (a step back), so the hands come off the keys first.
  await hold([]);
  await page.keyboard.press(key);
};

// ── The run's memory and its records. ────────────────────────────────────────────────────────────
const t0 = Date.now();
const now = () => (Date.now() - t0) / 1000;
const watch = createStuckWatch({ idleSeconds: Number(opt.idle) > 0 ? Number(opt.idle) : 20 });
const episodes = createEpisodes();
const trailFile = `${out}/trail.jsonl`;
writeFileSync(trailFile, '');
/** The lines shown so far (what a player would remember), newest last. */
const heard = [];
const recent = [];
const taskTime = new Map();
const taskDone = new Set();
const answers = [];
let pending = null;
let stills = 0;
let lastStill = -10;
let decisions = 0;
let localMoves = 0;
let failures = 0;
let line = { text: '', since: 0, advanced: false };
let lastPage = '';
let scene = { since: null };
let panelKey = '';
/** Presses on each panel over the run (a panel that keeps coming back counts on). */
const panelClicks = new Map();
/** The panel texts already read: a panel that comes back isn't read again. */
const readTexts = new Set();
let panelSince = 0;
/** The open panel's words, and when they last changed (new words are read before a move). */
let panelWords = '';
let panelWordsAt = 0;
let panelNewWords = 0;
/** What was pressed in the open panel: by the panel's look (so a press isn't repeated), and in order. */
const panelTried = new Map();
let panelPressed = [];
const panelKeyOf = (p) => `${p.kind}|${p.title}`;
const panelLook = (p) => `${p.text}|${p.buttons.map((b) => `${b.label}:${b.marks}`).join('|')}`;
/** The pairings a matching question marked wrong, by the question (a player remembers them). */
const matchWrong = new Map();
const quizMemory = createQuizMemory();
const stalled = createProgressWatch(stallSeconds);
let lastPick = null;
const rejected = new Map();
let lastHelp = -Infinity;
let helpCount = 0;
let yardHelp = false;
let yardJammed = false;
const crewMistakes = new Map();
const wrongAnswers = new Map();
const isAnswer = (b) => !b.group && !/^(E |Q |Esc |Close \()/.test(b.label);
const singleKey = (panel, task) =>
  questionKey(
    task?.id,
    panel.title,
    panel.buttons.filter(isAnswer).map((b) => b.label),
  );
/** How many times each prompt was used, by task. */
const promptUses = new Map();
const detours = createDetourMemory();
let lastInteraction = null;
const observed = new Set();
/** The compass target, the nearest it has been, and when the player last got nearer. */
let nearest = { label: null, metres: Infinity };
let nearerAt = 0;
let lastObs = null;
let progressAt = 0;
let progressKey = '';
let blockedSince = null;
let pushStart = null;
let outcome = 'time ran out';
let finishedAt = null;
let lastT = 0;

async function still(name) {
  if ((!completion || name.startsWith('done-')) && now() - lastStill < 2) return null;
  lastStill = now();
  const file = `stills/${String(stills++).padStart(2, '0')}-${name.replace(/[^\w.-]+/g, '_')}.png`;
  await page.screenshot({ path: `${out}/${file}` }).catch(() => {});
  return file;
}

/** A stuck moment: joins the open episode of its kind, or starts one (with a still and what was on screen). */
async function flag(kind, why, o, activeTask) {
  const e = episodes.add(now(), kind, why, {
    task: activeTask?.id ?? null,
    target: o?.compass?.label ?? null,
    distance: o?.compass?.distance ?? null,
    at: o ? { x: o.x, z: o.z } : null,
  });
  if (!e) return;
  e.seen = o
    ? [
        o.panel ? `panel "${o.panel.title || o.panel.kind}"` : null,
        o.prompt ? `prompt "${o.prompt}"` : 'no prompt',
        o.compass ? `marker ${sideOf(o.compass.deg, o.compass.edge)}` : 'no compass marker',
        o.toast ? `message "${o.toast}"` : null,
        o.nearby.length ? `near: ${o.nearby.map((n) => `${n.id} ${n.d} m`).join(', ')}` : 'nothing near',
      ]
        .filter(Boolean)
        .join('; ')
    : null;
  e.still = await still(kind);
  say(`stuck (${kind}): ${why}`);
}

const where = (deg) => {
  const a = Math.abs(deg);
  const side = deg < 0 ? 'left' : 'right';
  return a <= 20 ? 'ahead' : a <= 70 ? `ahead to the ${side}` : a <= 120 ? `to the ${side}` : 'behind';
};
const taskLine = (o, activeTask) =>
  activeTask
    ? {
        island: o.tracker.island,
        goal: o.tracker.goal,
        now: `${activeTask.title}: ${activeTask.task}${activeTask.detail ? `. ${activeTask.detail}` : ''}`,
        done: `${o.tracker.tasks.filter((t) => t.status === 'done').length} of ${o.tracker.tasks.length}`,
      }
    : o.tracker
      ? { island: o.tracker.island, goal: o.tracker.goal, now: o.tracker.next || 'nothing listed' }
      : 'no task shown';

// Keep the original button index when narrowing a decision: clicks are checked against the live DOM.
function puzzleButtons(panel, task, fresh, says) {
  const { buttons, quizRows, verdict, multi, board, crews, market } = panel;
  const key = puzzleKey(task, panel);
  if (quizRows.length) {
    const action = quizMemory({ key, type: multi ? 'multi' : 'ordering', rows: quizRows, verdict });
    const check = buttons.find((b) => /^E Check/.test(b.label));
    if (action !== undefined) {
      const button = action === 'check' ? check : buttons.find((b) => b.index === quizRows[action].index);
      return button ? [button] : [];
    }
    if (!verdict) {
      const values = fresh.filter((b) => !b.group && !/^Q /.test(b.label));
      if (multi) return values.filter((b) => !b.marks.includes('selected'));
      if (panelPressed.length >= quizRows.length && check) return [check];
      return values;
    }
  }
  if (verdict && !panel.choice) {
    const next = buttons.find((b) => /^E (Continue|Try again)$/.test(b.label));
    if (next) return [next];
  }
  if (completion && (board || crews.length)) {
    if (!panel.ready) return [];
    const open = buttons.filter((b) => /^Open the gates/.test(b.label));
    if (board) {
      const tile = nextTile(board);
      if (tile === 'open') return open;
      if (tile !== undefined) return buttons.filter((b) => b.index === tile);
    } else {
      for (const crew of crews) {
        if (!crew.wrong) continue;
        const picked = buttons.find((b) => crew.choices.includes(b.index) && b.marks.includes('selected'));
        if (picked) {
          if (!crewMistakes.has(crew.order)) crewMistakes.set(crew.order, new Set());
          crewMistakes.get(crew.order).add(picked.index);
        }
      }
      for (const crew of crews) {
        const options = buttons.filter((b) => crew.choices.includes(b.index));
        const choices = options.filter((b) => !crewMistakes.get(crew.order)?.has(b.index));
        if (choices.some((b) => b.marks.includes('selected'))) continue;
        for (const b of choices) says.set(b, `${crew.order} → ${b.label}`);
        return choices;
      }
      return open;
    }
  }
  if (completion && market) {
    // Follow the practice checklist, using the proposed hire first and the live picker on Retry.
    if (market.jobs.length) {
      if (!market.remaining) return buttons.filter((b) => b.index === market.close);
      const jobs = market.jobs.filter((j) => market.remaining.toLowerCase().includes(j.size.toLowerCase()));
      if (jobs.length) return buttons.filter((b) => jobs.some((j) => j.index === b.index));
    }
    if (market.live.length) return buttons.filter((b) => market.live.includes(b.index));
    const primary = buttons.filter((b) => b.index === market.primary);
    if (market.retry >= 0 && /retry/i.test(task?.detail) && (!primary.length || /hard job/i.test(panel.text)))
      return buttons.filter((b) => b.index === market.retry);
    if (market.retry >= 0 && !/retry/i.test(task?.detail))
      return buttons.filter((b) => b.index === market.close);
    if (primary.length) return primary;
  }
  if (completion && panel.letters) {
    const options = buttons.filter(
      (b) => !/Esc|Close|Leave/.test(b.label) && !rejected.get(key)?.has(b.label),
    );
    if (options.length) return options;
  }
  if (panel.choice) {
    // A circuit can leave the old buttons on screen during a spoken result. Such clicks do nothing.
    if (lastPick?.key === key && !panel.dial && now() - lastPick.t < 1.7 && verdict) return [];
    const choices = buttons.filter((b) => !/^Leave\b/.test(b.label) && !b.tried);
    if (panel.dial) {
      const confirm = choices.find((b) => b.label === lastPick?.label);
      if (verdict === 'wrong' && confirm) return choices.filter((b) => b !== confirm).slice(0, 1);
      if (lastPick?.key === key && lastPick.tryNext && choices[2]) return [choices[2]];
    }
    const untried = choices.filter((b) => !rejected.get(key)?.has(b.label));
    if (untried.length) return untried;
    if (choices.length) return choices;
  }
  return fresh;
}

const puzzleKey = (task, panel) => JSON.stringify([task?.id, panel.title, panel.stage]);

/** The question for this moment: the state the model sees, its options, and what each option does. */
function question(o, activeTask) {
  const task = taskLine(o, activeTask);
  if (o.panel) {
    const options = {};
    const acts = {};
    // A player remembers what they pressed: a button already pressed with the panel just as it is
    // now isn't offered again (it changed nothing, or led round to here).
    const tried = panelTried.get(panelLook(o.panel));
    let fresh = o.panel.buttons.filter((b) => !tried?.has(b.label));
    if (!fresh.length && tried) {
      tried.clear();
      fresh = o.panel.buttons;
    }
    if (fast) {
      if (o.panel.single && !o.panel.verdict) {
        const wrong = wrongAnswers.get(singleKey(o.panel, activeTask));
        const choices = fresh.filter((b) => isAnswer(b) && !wrong?.has(answerKey(b.label)));
        // Closing an unanswered quiz just restarts the same conversation.
        if (choices.length) fresh = choices;
      }
      // Never claim real work or open a companion window, even when this card comes back.
      const later = o.panel.buttons.find((b) => b.label === 'Esc Later');
      if (later) fresh = [later];
    }
    const says = new Map();
    const pairs = o.panel.matching;
    if (pairs && !o.panel.verdict) {
      // A matching question is played as a person plays it: the left item in hand goes with one of
      // the right items that are free (never a pairing already marked wrong), and Check comes once
      // every item has a match.
      const wrong = matchWrong.get(o.panel.title);
      const bad = (p) => !!p.right && !!wrong?.has(`${p.left}→${p.right}`);
      const now = pairs.find((p) => p.now);
      const rest = pairs.filter((p) => !p.right || bad(p));
      if (now && (!now.right || bad(now))) {
        fresh = o.panel.buttons.filter(
          (b) =>
            b.group === 'right' &&
            b.label !== now.right &&
            !wrong?.has(`${now.left}→${b.label}`) &&
            (!b.marks.includes('matched already') || pairs.some((p) => p.right === b.label && bad(p))),
        );
        for (const b of fresh) says.set(b, `"${now.left}" goes with "${b.label}"`);
      } else if (rest.length) {
        fresh = o.panel.buttons.filter((b) => b.group === 'left' && rest.some((p) => p.left === b.label));
        for (const b of fresh) says.set(b, `Match "${b.label}" next`);
      } else
        fresh = fast
          ? o.panel.buttons.filter((b) => /^E Check/.test(b.label))
          : fresh.filter((b) => !b.group);
    }
    if (fast) fresh = puzzleButtons(o.panel, activeTask, fresh, says);
    fresh.forEach((b) => {
      const id = `press_${o.panel.buttons.indexOf(b) + 1}`;
      const leaves =
        b.group === 'close' && o.panel.asks
          ? ['leaves the question unanswered']
          : /^(\d+ )?Leave\b/.test(b.label)
            ? ['walk away and leave this unfinished']
            : [];
      options[id] =
        says.get(b) ??
        `${b.label}${b.marks.length || leaves.length ? ` (${[...b.marks, ...leaves].join(', ')})` : ''}`;
      acts[id] = { click: b };
    });
    const open = now() - panelSince;
    // The panel's new words are read first (0.12 s a word, 8 s at most): no move until then. After
    // that the panel's buttons are the only moves (waiting is for a panel with nothing to press),
    // and one with nothing to press for a while leaves Esc to try.
    const reading = !fast && now() - panelWordsAt < Math.min(8, panelNewWords * 0.12);
    if (reading || !Object.keys(options).length) {
      for (const id of Object.keys(options)) delete options[id];
      options.wait = reading ? 'Read the panel' : 'Wait for the panel to be ready';
      acts.wait = { keys: [] };
      if (
        !reading &&
        !completion &&
        !o.panel.buttons.length &&
        open > 8 &&
        (!fast || now() - panelWordsAt > 8)
      ) {
        options.close = 'Close the panel with Esc';
        acts.close = { tap: 'Escape' };
      }
    }
    return {
      context: 'panel',
      state: {
        panel: { kind: o.panel.kind, title: o.panel.title, text: o.panel.text },
        board: o.panel.board ?? undefined,
        note: o.panel.picture
          ? 'The panel shows a picture you click on; the buttons name its parts.'
          : undefined,
        matched_so_far: pairs ? pairs.map((p) => `${p.left} → ${p.right ?? '?'}`) : undefined,
        marked_wrong_before:
          pairs && matchWrong.get(o.panel.title)?.size ? [...matchWrong.get(o.panel.title)] : undefined,
        open_for_seconds: +open.toFixed(1),
        you_pressed_so_far: panelPressed.length ? panelPressed.slice(-6) : undefined,
        you_were_told: heard.slice(-8),
        task,
      },
      options,
      acts,
    };
  }
  if (o.cinematic) {
    const options = { watch: 'Watch the scene' };
    const acts = { watch: { keys: [] } };
    if (o.skip) {
      options.skip = 'Press E to skip the scene';
      acts.skip = { tap: 'KeyE' };
    } else options.wait = 'Wait';
    acts.wait = { keys: [] };
    return {
      context: 'scene',
      state: {
        scene: o.sceneText || 'a view of the island',
        line: o.subtitle,
        seconds_so_far: Math.round(now() - scene.since),
        task,
      },
      options,
      acts,
    };
  }
  if (o.dialogue) {
    const words = (o.subtitle?.text ?? '').split(' ').length;
    return {
      context: 'talk',
      state: {
        speaker: o.subtitle?.speaker ?? '',
        line: o.subtitle?.text ?? '',
        on_screen_for_seconds: +(now() - line.since).toFixed(1),
        seconds_needed_to_read_it: +(words * 0.3).toFixed(1),
        task,
      },
      options: {
        listen: 'Keep reading the line that is on screen',
        next: 'Press E to move on to the next line: once this one has been read',
      },
      acts: { listen: { keys: [] }, next: { tap: 'KeyE' } },
    };
  }
  if (o.mode !== 'walk') {
    const options = { wait: 'Wait and look around' };
    const acts = { wait: { keys: [] } };
    if (completion && o.mode === 'sail' && o.compass && /buoy/i.test(activeTask?.detail)) {
      if (o.prompt && !/dock/i.test(o.prompt)) {
        return {
          context: 'sail',
          options: { interact: `Press ${o.prompt}` },
          acts: { interact: { tap: 'KeyE' } },
        };
      }
      if (/^Order /i.test(o.compass.label) && now() - lastHelp > 2 && now() - nearerAt > 2) {
        return {
          context: 'sail',
          options: { ask_wingman: 'Ask Wingman for a sailing hint' },
          acts: { ask_wingman: { tap: 'KeyQ' } },
        };
      }
    } else if (o.prompt) {
      options.interact = `Press ${o.prompt}`;
      acts.interact = { tap: 'KeyE' };
    }
    return { context: 'sail', state: { prompt: o.prompt ?? 'none', message: o.toast, task }, options, acts };
  }

  const c = o.compass;
  const blocked = blockedSince !== null ? +(now() - blockedSince).toFixed(1) : 0;
  const idle = Math.round(now() - (fast && c ? Math.max(progressAt, nearerAt) : progressAt));
  const options = {};
  const acts = {};
  // At the marker with a prompt on offer there is no "nearer" to walk to: the prompt is the move.
  const used = promptUses.get(promptKey(o, activeTask)) ?? 0;
  const repeated = fast && used >= 2 && !/^E: Unstuck:/.test(o.prompt);
  // The stencils are painted in 3D and aren't in the text observation. If pushing doesn't
  // make progress, ask for the game's step-by-step help rather than resetting the yard.
  const yard = completion && c && /crate/i.test(c.label) && o.nearby.some((n) => n.id === 'crates:push');
  if (!yard) yardHelp = false;
  else if (c.distance <= 5 && (repeated || now() - nearerAt > 4)) yardHelp = true;
  if (yardHelp && !/^E: Unstuck:/.test(o.prompt)) {
    if (yardJammed) {
      yardJammed = false;
      return { context: 'walk', options: { undo: 'Undo the last push' }, acts: { undo: { tap: 'KeyZ' } } };
    }
    if (now() - lastHelp < 1)
      return {
        context: 'walk',
        options: { wait: 'Wait for the crate to settle' },
        acts: { wait: { keys: [] } },
      };
    return {
      context: 'walk',
      options: { ask_wingman: 'Ask Wingman for help with this crate' },
      acts: { ask_wingman: { tap: 'KeyQ' } },
    };
  }
  const neighbour =
    fast && (otherControl(c?.label, o.prompt) || (/^E: Talk to /.test(o.prompt) && !wantedPrompt(o)));
  const there = !!c && c.distance <= 2 && !!o.prompt && !repeated && !neighbour;
  if (completion && c && c.distance > 8 && !wantedPrompt(o) && !/^E: Unstuck:/.test(o.prompt)) {
    // A/D also move the captain sideways. Turn in place instead of stepping off a quay.
    // Stop correcting the camera if the same corner keeps pushing it back.
    const since = now() - nearerAt;
    if (since < 2 && Math.abs(c.deg) > 35) {
      return {
        context: 'walk',
        options: { turn: `Turn the camera ${c.deg}° toward ${c.label}` },
        acts: { turn: { turn: c.deg } },
      };
    }
    if (since >= 2 && since < 8) {
      return {
        context: 'walk',
        options: { forward: 'Keep moving forward until clear or offered Unstuck' },
        acts: { forward: { keys: ['KeyW'] } },
      };
    }
  }
  // A sustained push lets the game offer Unstuck. Pausing for a model request resets that timer.
  const astray =
    !c || blocked >= (completion ? 5 : 1) || now() - nearerAt > 8 || (repeated && c.distance <= 2);
  if (c && !there && !(fast && astray)) {
    // The distance readout says when the player is there (the marker then swings as they turn).
    options.go_to_marker =
      c.distance <= 2
        ? `Step closer to the compass marker (${c.label} is ${c.distanceText} away: you are at it)`
        : `Walk toward the compass marker (${c.label}, ${sideOf(c.deg, c.edge)})`;
    acts.go_to_marker = { keys: steerKeys(c.deg, { edge: c.edge }) };
    if (c.distance > (fast ? 5 : 25) && !(completion && o.wet)) {
      options.run_to_marker = 'Run toward the compass marker (hold Shift): quicker when it is far off';
      acts.run_to_marker = { keys: steerKeys(c.deg, { edge: c.edge, run: true }) };
    }
  }
  // In accelerated play, also retire a prompt at the marker if it produced nothing new twice.
  if (
    o.prompt &&
    !repeated &&
    !(fast && /Reset the yard/.test(o.prompt)) &&
    (fast || used < 2 || !c || c.distance <= 2 || wantedPrompt(o))
  ) {
    options.interact = `Press ${o.prompt}${used ? ` (you have done this ${used === 1 ? 'once' : `${used} times`} already for this task)` : ''}`;
    acts.interact = { tap: 'KeyE' };
  }
  // With a marker to follow and nothing in the way, the moves are few. The others are for a player
  // who has no marker, is pushing against something, or has stopped getting nearer.
  if (astray) {
    if (!fast || blocked < 1) {
      options.forward = 'Walk straight ahead';
      acts.forward = { keys: ['KeyW'] };
    }
    options.left = 'Walk off to the left (the view turns with you)';
    acts.left = { keys: ['KeyW', 'KeyA'] };
    options.right = 'Walk off to the right (the view turns with you)';
    acts.right = { keys: ['KeyW', 'KeyD'] };
    options.back = 'Back away from what is in front of you';
    acts.back = { keys: ['KeyS'] };
    options.hop = 'Hop forward: over a low step or kerb that blocks you';
    acts.hop = { keys: ['KeyW'], tapAlso: 'Space' };
  }
  if (idle > 15) {
    options.ask_wingman = 'Press Q to ask Wingman, your parrot, for a hint';
    acts.ask_wingman = { tap: 'KeyQ' };
  }
  options.wait = 'Stand still and look';
  acts.wait = { keys: [] };
  const transition = !c && !o.prompt && now() - progressAt < 1;
  if (fast && astray && !transition) detours.filter(o, options);
  return {
    context: 'walk',
    transition,
    state: {
      task,
      compass: c
        ? {
            points_at: c.label,
            distance: c.distanceText,
            arrived: c.distance <= 2 ? 'yes: what the compass points at is within reach' : undefined,
            marker: sideOf(c.deg, c.edge),
            level: c.level || undefined,
            also: c.optional || undefined,
          }
        : 'no marker showing',
      prompt: o.prompt ?? 'none',
      message: o.toast ?? undefined,
      overheard: o.subtitle ? `${o.subtitle.speaker}: ${o.subtitle.text}` : undefined,
      you: {
        moving: o.speed > 0.3,
        pushing_against_something_for_seconds: blocked || undefined,
        in_water: o.wet || undefined,
        seconds_since_anything_changed: idle,
        seconds_since_you_last_got_nearer: c ? Math.round(now() - nearerAt) : undefined,
      },
      nearby: o.nearby.length
        ? o.nearby.map((n) => `${n.id}: ${n.d} m ${where(n.deg)}${n.on ? '' : ' (not usable now)'}`)
        : 'nothing with a prompt within 14 m',
      your_last_moves: recent.slice(-6),
    },
    options,
    acts,
  };
}

function wantedPrompt(o) {
  if (fast && otherControl(o.compass?.label, o.prompt)) return false;
  return !!o.prompt && (o.compass?.label ?? '').split(' ').some((w) => w.length > 3 && o.prompt.includes(w));
}

async function act(a) {
  if (a.turn) {
    await hold([]);
    await dragCamera(page, (a.turn * Math.PI) / 180 / MOUSE_SENSITIVITY, 0);
    return {};
  }
  if (a.click) {
    await hold([]);
    const spot = await page.evaluate(buttonSpot, [a.click.index, a.click.label, PANELS]);
    if (!spot) return { gone: true };
    if (spot.covered) return { gone: true, covered: true };
    await page.mouse.click(spot.x, spot.y);
    return { hidden: spot.hidden };
  }
  if (a.tap) await press(a.tap);
  else {
    await hold(a.keys ?? []);
    if (a.tapAlso) await page.keyboard.press(a.tapAlso);
  }
  return {};
}

/** The keys a move holds, less Shift: two options with the same keys are one move to the hands. */
const handsOf = (a) =>
  a.click
    ? `click ${a.click.index}`
    : a.tap
      ? `tap ${a.tap}`
      : (a.keys ?? []).filter((k) => k !== 'ShiftLeft').join('+') + (a.tapAlso ?? '');
/** The probability of the chosen move: the chosen option's, with any other option that does the same. */
const moveProbability = (answer, acts) => {
  const hands = handsOf(acts[answer.choice]);
  let p = 0;
  for (const [id, a] of Object.entries(acts))
    if (handsOf(a) === hands) p += Number(answer.probabilities[id] ?? 0);
  return Math.min(1, p || answer.probability);
};

let stop = false;
process.on('SIGINT', () => {
  stop = true;
  outcome = 'stopped by hand';
});

// ── The loop: look, ask, move. ─────────────────────────────────────────────────────────────────────
try {
  while (!stop && now() < minutes * 60) {
    const tick = Date.now();
    if (page.isClosed() || reloaded) {
      outcome = reloaded
        ? 'the page reloaded and the game started over (the run ends there)'
        : 'the page closed';
      break;
    }
    const o = await page.evaluate(observe, PANELS).catch(() => null);
    if (!o) {
      await page.waitForTimeout(500).catch(() => {});
      continue;
    }
    lastObs = o;
    const t = now();
    // A long gap between two looks: the machine slept or the page was held. What follows may be off.
    if (lastT && t - lastT > 30)
      await flag(
        'error',
        `the run stood still for ${Math.round(t - lastT)} s (the machine slept, or the page was held)`,
        null,
        null,
      );
    const tasks = o.tracker?.tasks ?? [];
    const activeTask =
      tasks.find((x) => x.status === 'active' && !x.optional) ?? tasks.find((x) => x.status === 'active');
    if (activeTask) taskTime.set(activeTask.id, (taskTime.get(activeTask.id) ?? 0) + Math.min(2, t - lastT));
    lastT = t;
    for (const x of tasks)
      if (x.status === 'done' && !taskDone.has(x.id)) {
        taskDone.add(x.id);
        say(`task done: ${x.id} ${x.title}`);
        await still(`done-${x.id}`);
      }

    // What a player would remember: each new line, and each page's words.
    const spoken = o.subtitle?.text ? `${o.subtitle.speaker}: ${o.subtitle.text}` : '';
    // Opening a new question or hearing a new line is progress even if the tracker has not
    // changed yet. A repeated greeting from the wrong neighbour is not.
    if (fast && lastInteraction) {
      const result = o.panel ? panelKeyOf(o.panel) : spoken;
      if (result && !observed.has(result)) {
        observed.add(result);
        promptUses.delete(lastInteraction);
      }
    }
    if (spoken && spoken !== line.text) {
      line = { text: spoken, since: t, advanced: false };
      if (yardHelp && /yard.*jammed/i.test(spoken)) yardJammed = true;
      heard.push(spoken.slice(0, 260));
      if (heard.length > 40) heard.shift();
    } else if (!spoken) line = { text: '', since: t, advanced: false };
    // A page that opens (a Logbook page, a result) is read too: its words are remembered once.
    if (o.panel && !o.panel.asks && o.panel.text && o.panel.title !== lastPage) {
      lastPage = o.panel.title;
      heard.push(`(${o.panel.kind}) ${o.panel.text}`.slice(0, 320));
    }
    if (o.cinematic && scene.since === null) scene.since = t;
    if (!o.cinematic) scene.since = null;

    // Progress: a task's status, the open panel, or who is talking changed.
    const key = `${tasks.map((x) => x.status[0]).join('')}|${o.panel?.title ?? ''}|${o.dialogue}|${o.compass?.label ?? ''}`;
    if (key !== progressKey) {
      progressKey = key;
      progressAt = t;
    }
    const pk = o.panel ? panelKeyOf(o.panel) : '';
    if (pk !== panelKey) {
      panelKey = pk;
      panelSince = t;
      panelPressed = [];
    }
    if ((o.panel?.text ?? '') !== panelWords) {
      const old = new Set(panelWords.split(' '));
      panelWords = o.panel?.text ?? '';
      panelNewWords = readTexts.has(panelWords) ? 0 : panelWords.split(' ').filter((w) => !old.has(w)).length;
      readTexts.add(panelWords);
      panelWordsAt = t;
    }

    for (const p of o.panel?.matching ?? [])
      if (p.mark === 'wrong' && p.right) {
        if (!matchWrong.has(o.panel.title)) matchWrong.set(o.panel.title, new Set());
        matchWrong.get(o.panel.title).add(`${p.left}→${p.right}`);
      }

    // An answer given a moment ago: its verdict is the panel's new word on it (a card that stays open
    // keeps its last message until the next one), or none if the panel went or said nothing new.
    if (pending) {
      const same = !!o.panel && panelKeyOf(o.panel) === pending.panel;
      const result =
        same && o.panel.verdict && o.panel.feedback !== pending.feedback ? o.panel.verdict : null;
      if (result || t - pending.t > 1.2) {
        // A second press of the same button while the card still shows its message isn't a new answer.
        const again = answers.at(-1);
        const echo =
          !result &&
          again?.picked === pending.picked &&
          again.question === pending.question &&
          pending.t - again.t < 4;
        if (!echo)
          answers.push({
            t: pending.t,
            question: pending.question,
            picked: pending.picked,
            probability: pending.probability,
            result: result ?? 'no verdict shown',
          });
        // A right answer is one to give again if the question comes back (a Trial taken twice).
        if (result === 'right') panelTried.get(pending.look)?.delete(pending.label);
        if (result === 'wrong') {
          if (pending.single) {
            if (!wrongAnswers.has(pending.single)) wrongAnswers.set(pending.single, new Set());
            wrongAnswers.get(pending.single).add(answerKey(pending.label));
          }
          await flag('wrong-answer', `picked "${pending.picked}" for "${pending.question}"`, o, activeTask);
        }
        pending = null;
      }
    }

    const free = o.mode === 'walk' && !o.panel && !o.cinematic && !o.dialogue;
    if (!free || !isMoving([...held])) {
      pushStart = null;
      blockedSince = null;
    } else if (fast) {
      // A captain pushing into a wall can still show walking speed. Measure displacement.
      if (!pushStart || Math.hypot(o.x - pushStart.x, o.z - pushStart.z) >= 0.5)
        pushStart = { x: o.x, z: o.z, t };
      blockedSince = pushStart.t;
    } else if (o.speed < 0.3) blockedSince ??= t;
    else blockedSince = null;
    // A new target, or (after a talk or a card) maybe the same name somewhere else: start over.
    const navigating = free || (completion && o.mode === 'sail' && !o.panel && !o.dialogue);
    if (o.compass?.label !== nearest.label || !navigating)
      nearest = { label: o.compass?.label ?? null, metres: Infinity };
    if (!navigating || !o.compass) nearerAt = t;
    else if (o.compass.distance < nearest.metres - 1) {
      nearest.metres = o.compass.distance;
      nearerAt = t;
    }
    if (o.toast && /Stuck/.test(o.toast))
      await flag('game-unstuck', `the game said: "${o.toast}"`, o, activeTask);
    if (
      o.mode === 'sail' &&
      !(completion && (activeTask?.optional || !activeTask || /sail|buoy/i.test(activeTask.detail)))
    )
      await flag('left-the-island', 'boarded the ship while the task was ashore', o, activeTask);

    // The required tasks all done: the run ends once what follows (the Seal, a scene) has played.
    const required = tasks.filter((x) => !x.optional);
    if (required.length && required.every((x) => x.status === 'done')) {
      finishedAt ??= t;
      const underway = completion && o.mode === 'sail' && !o.panel && !o.dialogue && !o.cinematic;
      if (free || underway || t - finishedAt > 120) {
        outcome = finished;
        break;
      }
    }

    if (maxDecisions !== null && decisions >= maxDecisions) {
      outcome = 'study model-call limit';
      break;
    }
    if (
      completion &&
      !finishedAt &&
      stalled({
        t,
        step: JSON.stringify([
          required.filter((x) => x.status === 'done').length,
          activeTask?.id,
          activeTask?.detail,
        ]),
        milestone: JSON.stringify([o.panel?.title, o.panel?.stage, o.panel?.verdict, spoken, o.cinematic]),
        target: o.compass?.label,
        distance: o.compass?.distance,
      })
    ) {
      outcome = `no new progress for ${stallSeconds} seconds`;
      await flag('stalled', outcome, o, activeTask);
      break;
    }
    if (
      lastPick &&
      (o.panel?.choice || o.panel?.letters) &&
      o.panel.verdict === 'wrong' &&
      !o.panel.dial &&
      lastPick.key === puzzleKey(activeTask, o.panel) &&
      lastPick.feedback !== o.panel.feedback
    ) {
      if (!rejected.has(lastPick.key)) rejected.set(lastPick.key, new Set());
      rejected.get(lastPick.key).add(lastPick.label);
    }
    const q = question(o, activeTask);
    let answer;
    try {
      // One way on is no decision: it is taken without asking.
      const ids = Object.keys(q.options);
      const local =
        ids.length === 1
          ? ids[0]
          : fast &&
            acceleratedChoice(q.context, q.options, {
              hasLine: !!spoken,
              advanced: line.advanced,
              wanted: wantedPrompt(o),
              verdict: o.panel?.verdict,
              transition: q.transition,
            });
      if (fast && !local) await hold([]);
      answer = local
        ? { choice: local, ms: 0, alone: true }
        : await decision.choose(q.state, ASK[q.context], q.options);
      failures = 0;
    } catch (e) {
      const why = e instanceof DecisionError ? e.message : 'the decision call failed';
      await flag('error', `decision model: ${why}`, null, activeTask);
      // The client already retries transient errors. Don't burn the accelerated run on the same request.
      if (fast || ++failures >= 8) {
        outcome = 'the decision model stopped answering';
        break;
      }
      await hold([]);
      await page.waitForTimeout(600);
      continue;
    }
    if (answer.alone) localMoves++;
    else decisions++;
    const move = q.acts[answer.choice];
    const sure = answer.alone ? null : moveProbability(answer, q.acts);
    const did = await act(move);
    if (answer.choice === 'ask_wingman') lastHelp = t;
    if (move.tap === 'KeyQ' || (move.click && !did.gone && /Ask Wingman/.test(move.click.label))) helpCount++;
    if (fast && q.context === 'walk' && q.acts.hop && !q.transition) detours.remember(answer.choice);
    if (q.context === 'talk' && answer.choice === 'next') line.advanced = true;
    if (did.covered)
      await flag(
        'error',
        `"${move.click.label}" on "${o.panel.title || o.panel.kind}" was covered by something the tool could not read`,
        o,
        activeTask,
      );
    if (did.hidden)
      await flag(
        'button-off-screen',
        `"${move.click.label}" on "${o.panel.title || o.panel.kind}" was outside the view until the panel was scrolled`,
        o,
        activeTask,
      );

    if (answer.choice === 'interact' && q.context === 'walk') {
      const k = promptKey(o, activeTask);
      lastInteraction = k;
      const before = promptUses.get(k) ?? 0;
      promptUses.set(k, before + 1);
      // Used again, and it isn't what the compass points at: the player has gone back to something done.
      if (before >= 1 && !wantedPrompt(o))
        await flag(
          'repeat',
          `used "${o.prompt}" again (${before + 1} times now) while the compass points at ${o.compass?.label ?? 'nothing'}`,
          o,
          activeTask,
        );
    }
    if (move.click && !did.gone) {
      lastPick = {
        key: puzzleKey(activeTask, o.panel),
        label: move.click.label,
        feedback: o.panel.feedback,
        t: now(),
        tryNext: o.panel.dial && o.panel.verdict === 'wrong' && move.click === o.panel.buttons[0],
      };
      const look = panelLook(o.panel);
      if (!panelTried.has(look)) panelTried.set(look, new Set());
      panelTried.get(look).add(move.click.label);
      panelPressed.push(move.click.label.slice(0, 60));
      const presses = (panelClicks.get(panelKey) ?? 0) + 1;
      panelClicks.set(panelKey, presses);
      // An answer is one press, or (choose all, put in order, match) the Check after several.
      const check = /^E Check/.test(move.click.label);
      const picks = o.panel.checked
        ? check
        : !/^(E |Q |Esc|Close|(\d+ )?(Leave|Skip)\b)/.test(move.click.label);
      if (
        o.panel.asks &&
        picks &&
        (!o.panel.verdict || !o.panel.checked) &&
        !/^E (Continue|Try again)/.test(move.click.label)
      )
        pending = {
          t,
          feedback: o.panel.feedback,
          look,
          label: move.click.label,
          panel: panelKeyOf(o.panel),
          single: fast && o.panel.single ? singleKey(o.panel, activeTask) : null,
          question: (o.panel.title || o.panel.text).slice(0, 160),
          picked: (check
            ? o.panel.matching
              ? o.panel.matching.map((p) => `${p.left} → ${p.right}`).join('; ')
              : o.panel.quizRows.length && !o.panel.multi
                ? o.panel.quizRows.map((r) => r.label).join(' → ')
                : o.panel.buttons
                    .filter((b) => b.marks.includes('selected'))
                    .map((b) => b.label)
                    .join('; ') || 'the order shown'
            : move.click.label
          ).slice(0, 200),
          probability: sure,
        };
      if (presses === 12)
        await flag(
          'panel-loop',
          `pressed 12 buttons on "${o.panel.title || o.panel.kind}" and it is still open`,
          o,
          activeTask,
        );
    }
    const last = recent.at(-1);
    if (last?.startsWith(`${answer.choice} ×`))
      recent[recent.length - 1] = `${answer.choice} ×${Number(last.split('×')[1]) + 1}`;
    else recent.push(`${answer.choice} ×1`);
    if (recent.length > 12) recent.shift();

    const conditions = watch.step({
      t,
      x: o.x,
      z: o.z,
      free,
      moving: free && isMoving([...held]),
      target: o.compass?.label ?? null,
      distance: o.compass?.distance ?? null,
      probability: sure,
      choice: answer.choice,
    });
    for (const c of conditions) {
      const offered =
        c.kind === 'unsure'
          ? ` Offered: ${Object.entries(answer.probabilities)
              .sort((a, b) => b[1] - a[1])
              .slice(0, 3)
              .map(([id, p]) => `${q.options[id]?.slice(0, 60)} ${p.toFixed(2)}`)
              .join(' / ')}`
          : '';
      await flag(c.kind, `${c.why}${offered ? `.${offered}` : ''}`, o, activeTask);
    }

    const row = {
      t: +t.toFixed(2),
      context: q.context,
      task: activeTask?.id ?? null,
      target: o.compass?.label ?? null,
      metres: o.compass?.distance ?? null,
      deg: o.compass?.deg ?? null,
      prompt: o.prompt,
      panel: o.panel?.title || o.panel?.kind || null,
      line: q.context === 'talk' ? o.subtitle?.text?.slice(0, 80) : undefined,
      x: o.x,
      z: o.z,
      speed: o.speed,
      choice: answer.choice,
      source: answer.alone ? 'local' : 'model',
      does: q.options[answer.choice].slice(0, 80),
      p: sure === null ? null : +sure.toFixed(3),
      ms: Math.round(answer.ms),
      keys: [...held],
      stuck: conditions.map((c) => c.kind),
    };
    appendFileSync(trailFile, `${JSON.stringify(row)}\n`);
    if (opt.verbose)
      say(
        `${q.context} ${row.task ?? '-'} ${row.target ?? '-'} ${row.metres ?? ''}m ${row.deg ?? ''}° → ${row.choice} ` +
          `${row.p ?? 'local'} (${row.ms} ms)${row.stuck.length ? ` [${row.stuck}]` : ''}`,
      );

    // A press or a click needs a moment to show; held keys just carry on.
    // The game ignores E for 250 ms after a card closes. Don't lose the next dialogue advance.
    const settle = fast ? (move.click ? 300 : 180) : 450;
    // Give a detour time to move the captain before asking for another direction.
    const interval = fast && !answer.alone && q.context === 'walk' ? Math.max(500, tickMs) : tickMs;
    const rest = move.click || move.tap ? settle : interval - (Date.now() - tick);
    if (rest > 0) await page.waitForTimeout(rest);
  }
} catch (e) {
  // The page went (a crash, or the browser shut with the run): the report is written from what there is.
  if (!stop)
    outcome = page.isClosed()
      ? 'the page closed'
      : `the run failed: ${String(e?.message ?? e).split('\n')[0]}`;
}

// ── The report. ────────────────────────────────────────────────────────────────────────────────────
await hold([]).catch(() => {});
const final = (await page.evaluate(observe, PANELS).catch(() => null)) ?? lastObs;
if (!page.isClosed()) await page.screenshot({ path: `${out}/stills/end.png` }).catch(() => {});
const seconds = now();
const report = {
  run: {
    mode,
    localMoves,
    island: isle.id,
    islandName: isle.name,
    seconds: Math.round(seconds),
    minutes,
    maxDecisions,
    ...(completion ? { stallSeconds, helpCount } : {}),
    decisions,
    perSecond: +(decisions / seconds).toFixed(2),
    outcome,
    endedAt: final ? { x: final.x, z: final.z, compass: final.compass?.label ?? null } : null,
  },
  decision: decision.stats(),
  tasks: (final?.tracker?.tasks ?? []).map((x) => ({
    id: x.id,
    title: x.title,
    task: x.task,
    optional: x.optional,
    seconds: Math.round(taskTime.get(x.id) ?? 0),
    done: x.status === 'done',
  })),
  episodes: episodes.list().map((e) => ({ ...e, from: +e.from.toFixed(1), until: +e.until.toFixed(1) })),
  answers: answers.map((a) => ({ ...a, t: +a.t.toFixed(1) })),
  pageErrors: logs,
  files: { trail: 'trail.jsonl', summary: 'summary.md', stills: 'stills/', html: 'report.html' },
};
writeFileSync(`${out}/report.json`, `${JSON.stringify(report, null, 2)}\n`);
writeFileSync(`${out}/summary.md`, summarize(report));
stopWatch?.();
await browser.close().catch(() => {});
const { writeExplorerReport } = await import('./lib/explorer-report.mjs');
const html = await writeExplorerReport(out);
const required = report.tasks.filter((x) => !x.optional);
say(
  `done: ${outcome}. ${decisions} decisions, ${report.episodes.length} flagged episodes, ` +
    `${required.filter((x) => x.done).length} of ${required.length} required tasks. Report: ${html}`,
);
process.exit(
  (completion &&
    (outcome !== finished || !required.length || required.some((x) => !x.done) || logs.length)) ||
    (fast && (report.decision.failures || outcome.startsWith('the run failed:')))
    ? 1
    : 0,
);
