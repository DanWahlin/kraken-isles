/**
 * The drive loop (docs/specs/PLAYTESTS.md §6.4): it answers whatever the learning systems show
 * (conversations, quizzes, page reveals, banners, the learning cards, the fork and setup forms, a
 * circuit station's choice card) as the run's persona would, until `done` holds. Quiz and card ids
 * come from the course model and the course's playtest JSON, never from here.
 */
import { answerCard, cardOpen, cardState, type CardState } from '../../lib/learning-cards.mjs';
import { answerSetupForm, type SetupPlan } from '../../lib/setup-forms.mjs';
import type { StationRef } from './course-model';
import { PAD, type Game, type LearnState } from './game';

export interface DrivePlan {
  /** Quizzes answered wrong once before the right answer. */
  wrongOnce: ReadonlySet<string>;
  /** Every one-answer quiz wrong once (an unsure persona). */
  wrongAll: boolean;
  /** App tasks put off with Later (the rest are confirmed). */
  cardLater: string[];
  /** The setup forms' answers by kind (a kind left out is skipped). */
  setup: SetupPlan;
  /** The fork form's answers in the order it opens: `'skip'` or an address (then skips). */
  fork: string[];
  /** What the fork form must read back for an address (`owner/repo`). */
  forkRead: string | null;
  /** Circuit stations' answers (the course model's): an open card is matched to one by title and options. */
  stations: readonly StationRef[];
  /** At each circuit station, a wrong pick once before the right one (so each way back is played). */
  wrongFirst: boolean;
  /** The island's trials (quiz ids in order): the first try of the first is failed, then left. */
  trials: readonly { id: string; items: readonly string[] }[];
  failTrialFirst: boolean;
}

type ChoiceCard = {
  open: boolean;
  busy?: boolean;
  /** False while the card shows a pick's message (a key then does nothing). */
  waiting?: boolean;
  title: string;
  detail?: string[];
  options: { id: string; tried?: boolean }[];
  /** The option the d-pad is on. */
  focus?: number;
} | null;

/** The circuit's own buttons (`·` ids are never a pack's). */
const SET = '·set';
const TURN_ON = '·turn-on';
const HOIST = '·hoist';
const SEAL = '·seal';

const ONE_ANSWER = new Set(['mc', 'scenario']);

/**
 * The ordering card's items as they show now, by id: each row's text matched to the quiz item it
 * shares the most words with (the rows show the items' text with the player's own names filled in).
 */
const ORDER_SHOWN = `(() => {
  const q = window.__dev.learn.getState().quiz.quiz;
  const words = (s) => new Set(s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean));
  const rows = [...document.querySelectorAll('.ci-quiz .ci-order-item .ci-order-text')].map((e) => words(e.textContent ?? ''));
  const left = new Set(q.items.map((i) => i.id));
  return rows.map((r) => {
    let best = null, score = -1;
    for (const it of q.items) {
      if (!left.has(it.id)) continue;
      const w = words(it.text);
      let n = 0;
      for (const x of w) if (r.has(x)) n++;
      const sc = n / Math.max(1, new Set([...w, ...r]).size);
      if (sc > score) { score = sc; best = it.id; }
    }
    left.delete(best);
    return best;
  });
})()`;

export class Driver {
  /** Where each one-answer quiz's right answer showed (the shuffle's check, §10). */
  readonly quizOrders: number[] = [];
  /** Where each card's right option showed. */
  readonly cardOrders: number[] = [];
  private readonly seen = new Set<string>();
  private readonly wrongDone = new Set<string>();
  private readonly turns = new Map<string, number>();
  /** Circuit stations the run answered, `<puzzle> <lap>/<station>`. */
  readonly stationsPlayed = new Set<string>();
  private forkAnswers = 0;
  private trialRound = 0;
  private trialLeaves = 0;
  private lastQuiz: string | null = null;
  /**
   * A puzzle's own overlay (a board, a hoist): a solver sets it for the steps it plays, and the loop
   * asks it before its default answers. `'handled'` means it acted, so the loop looks again.
   */
  every: ((s: LearnState) => Promise<'handled' | void>) | null = null;

  constructor(
    private readonly game: Game,
    private readonly island: string,
    private readonly plan: DrivePlan,
  ) {}

  /** The Trial's round on this island (1: the failed try, 2: the passing one). */
  get trialRounds(): number {
    return this.trialRound;
  }

  /** How many times the run stepped away from a Trial on purpose (a persona's failed first try). */
  get trialsLeft(): number {
    return this.trialLeaves;
  }

  private fail = (msg: string) => this.game.report.fail(this.island, msg);
  private shot = (name: string) => this.game.shot(name);

  /** Drives until `done(state)`; returns the last state (and fails on the timeout). */
  async run(label: string, done: (s: LearnState) => boolean, ms = 30_000): Promise<LearnState> {
    const g = this.game;
    const t0 = Date.now();
    let s = await g.learnState();
    while (Date.now() - t0 < ms) {
      const card = await g.page.evaluate<CardState>(cardState);
      if (cardOpen(card)) {
        const did = await answerCard(g.page, card, {
          shot: this.shot,
          fail: this.fail,
          seen: this.seen,
          plan: { later: this.plan.cardLater },
        });
        g.act('card', { did });
        await g.wait(300);
        continue;
      }
      if (await this.answerChoice()) {
        await g.wait(450);
        continue;
      }
      s = await g.learnState();
      if (done(s)) return s;
      if (this.every && (await this.every(s)) === 'handled') {
        await g.wait(250);
        continue;
      }
      if (s.forkForm) await this.answerFork(s.forkForm);
      else if (s.setupForm) {
        g.act('setup', { kind: s.setupForm.kind, answer: this.plan.setup[s.setupForm.kind] ?? 'skip' });
        await answerSetupForm(g.page, s.setupForm, this.plan.setup, { shot: this.shot, fail: this.fail });
      } else if (s.quiz) {
        if (await this.answerQuiz(s.quiz)) continue;
      } else if (s.reveal || s.banner) {
        const key = `reveal-${s.reveal ?? s.banner}`;
        if (!this.seen.has(key)) {
          this.seen.add(key);
          g.act('reveal', { id: s.reveal ?? s.banner });
          await g.wait(600);
          await this.shot(key);
        }
        await g.tap('KeyE');
      } else if (s.dialogue) await g.tap('KeyE');
      await g.wait(350);
    }
    this.fail(`${label}: still busy after ${Math.round(ms / 1000)} s`);
    await this.shot(`timeout-${label}`);
    return s;
  }

  /** Waits for no conversation, welcome or card (a short drive with nothing left to do). */
  settle(label: string, ms = 30_000): Promise<LearnState> {
    return this.run(label, (s) => !s.dialogue && !s.welcome && !s.quiz && !s.reveal && !s.banner, ms);
  }

  private trialOf(id: string) {
    return this.plan.trials.find((t) => t.items.includes(id)) ?? null;
  }

  /** Returns true when the loop should go round again at once. */
  private async answerQuiz(q: NonNullable<LearnState['quiz']>): Promise<boolean> {
    const g = this.game;
    const trial = this.trialOf(q.id);
    if (trial && q.id === trial.items[0] && this.lastQuiz !== q.id) this.trialRound++;
    this.lastQuiz = q.id;
    const failing =
      !!trial && this.plan.failTrialFirst && this.trialRound === 1 && trial === this.plan.trials[0];
    // The first try: every answer wrong but the last, then step away (the trial is offered again).
    if (failing && q.id === trial.items[trial.items.length - 1]) {
      g.act('trial-leave', { id: q.id });
      await this.shot('trial-leave');
      await g.page.keyboard.press('Escape');
      this.trialLeaves++;
      // The trial offered again is a new round, even when its first item is the one just left.
      this.lastQuiz = null;
      await g.wait(800);
      return true;
    }
    if (!this.seen.has(`quiz-${q.id}`)) {
      this.seen.add(`quiz-${q.id}`);
      await g.wait(600);
      await this.shot(`quiz-${q.id}`);
      if (ONE_ANSWER.has(q.type)) {
        const at = await g.js<{ right: number; agrees: boolean }>(`(async () => {
          const q = window.__dev.learn.getState().quiz.quiz;
          const { quizOptions } = await import('/src/learn/option-order.ts');
          const shown = document.querySelectorAll('.ci-quiz .ci-options .ci-option span').length;
          const order = quizOptions(q);
          return { right: order.findIndex((o) => o.id === q.answer), agrees: shown === order.length };
        })()`);
        if (!at.agrees) this.fail(`quiz ${q.id}: the panel's options don't match the shuffled order`);
        this.quizOrders.push(at.right);
      }
    }
    const wrongKey = `${q.id}@${this.trialRound}`;
    const wrongFirst = failing || this.plan.wrongAll || this.plan.wrongOnce.has(q.id);
    if (q.correct) await g.tap('KeyE');
    else if (q.correct === false && (g.real || q.type === 'dial')) {
      // A wrong answer stands until "Try again" (E): a player presses it before the next go.
      g.act('quiz', { id: q.id, pick: 'try again' });
      await g.tap('KeyE');
      await g.wait(400);
    } else if (q.type === 'dial') {
      const wrong = wrongFirst && !this.wrongDone.has(wrongKey);
      if (wrong) this.wrongDone.add(wrongKey);
      const turns = await g.js<number>(`(() => {
        const q=window.__dev.learn.getState().quiz.quiz;
        const text=document.querySelector('.ci-dial output').textContent;
        const at=q.options.findIndex(o=>o.text===text);
        const want=q.options.findIndex(o=>o.id===q.answer);
        if(at<0||want<0)throw new Error('Dial position does not match a stop');
        return ${wrong} ? Number(at===want) : (want-at+q.options.length)%q.options.length;
      })()`);
      for (let i = 0; i < turns; i++) {
        if (g.pad) await this.padQuizButton('.ci-dial button:last-child');
        else await g.page.getByRole('button', { name: 'Turn forward' }).click();
      }
      if (g.pad) await this.padQuizButton('.ci-quiz-foot .primary');
      else await g.page.locator('.ci-quiz-foot .primary').click();
      g.act('dial', { id: q.id, turns });
    } else if (q.type === 'hotspot') {
      g.act('quiz', { id: q.id, pick: 'hotspot' });
      await this.clickHotspot();
    } else if (q.type === 'numeric') {
      const wrong = wrongFirst && !this.wrongDone.has(wrongKey);
      if (wrong) this.wrongDone.add(wrongKey);
      g.act('quiz', { id: q.id, pick: wrong ? 'wrong' : 'right' });
      await this.answerNumeric(wrong);
      if (wrong) {
        await g.wait(900);
        await this.shot(`quiz-${q.id}-wrong`);
      }
    } else if (wrongFirst && ONE_ANSWER.has(q.type) && !this.wrongDone.has(wrongKey)) {
      this.wrongDone.add(wrongKey);
      g.act('quiz', { id: q.id, pick: 'wrong' });
      const clicked = await g.js<boolean>(`(async () => {
        const q = window.__dev.learn.getState().quiz.quiz;
        const { quizOptions } = await import('/src/learn/option-order.ts');
        const i = quizOptions(q).findIndex((o) => o.id !== q.answer);
        const b = document.querySelectorAll('.ci-quiz .ci-options .ci-option')[i];
        b?.click();
        return !!b;
      })()`);
      if (!clicked) await this.answerRight();
      await g.wait(900);
      await this.shot(`quiz-${q.id}-wrong`);
      // A wrong answer in a failing trial moves on by itself; elsewhere the quiz asks again.
    } else {
      g.act('quiz', { id: q.id, pick: 'right' });
      await this.answerRight();
    }
    return false;
  }

  private async answerNumeric(wrong: boolean): Promise<void> {
    const g = this.game;
    if (!g.real && !wrong) return this.answerRight();
    const value = await g.js<string>(`(() => {
      const q = window.__dev.learn.getState().quiz.quiz;
      return (${wrong} ? q.answer + q.tolerance + 1 : q.answer).toFixed(q.decimals);
    })()`);
    if (!g.real) {
      await g.js(`window.__dev.learn.submit({type: 'numeric', value: ${JSON.stringify(value)}})`);
    } else if (!g.pad) {
      const field = g.page.locator('.ci-numeric input');
      await field.fill(value);
      await field.press('Enter');
    } else {
      const keys = [...value].map((key) => (key === '-' ? '±' : key));
      if (await g.page.locator('.ci-numeric input').inputValue()) keys.unshift('Clear');
      for (const key of keys) await this.padQuizButton('.ci-number-pad button', key);
      await this.padQuizButton('.ci-quiz-foot .primary');
    }
  }

  private async padQuizButton(selector: string, text?: string): Promise<void> {
    const g = this.game;
    const steps = await g.js<number>(`(async () => {
          const { focusable } = await import('/src/ui/hooks/focus.ts');
          const controls = focusable(document.querySelector('.ci-quiz'));
          const key = ${JSON.stringify(text ?? null)};
          const selector = ${JSON.stringify(selector)};
          const target = controls.findIndex(el => el.matches(selector) && (key===null||el.textContent===key));
          if (target < 0) throw new Error("Couldn't focus quiz control " + selector);
          const at = controls.indexOf(document.activeElement);
          const down = (target - at + controls.length) % controls.length;
          return at < 0 ? target + 1 : down > controls.length / 2 ? down - controls.length : down;
        })()`);
    for (let step = 0; step < Math.abs(steps); step++) await g.padPress(steps > 0 ? PAD.DOWN : PAD.UP);
    await g.padPress(PAD.A);
  }

  /**
   * The right answer: the page's test hook in L1; in L2 the quiz's own buttons, clicked as a player
   * does (an option; each right box then Check; each item moved with its arrows then Check; each
   * left then its match then Check). Where each shows is read from the game's shuffles.
   */
  private async answerRight(): Promise<void> {
    const g = this.game;
    if (!g.real) {
      await g.js('window.__dev.answer()');
      return;
    }
    type Plan =
      | { type: 'one'; index: number }
      | { type: 'multi'; indexes: number[] }
      | { type: 'ordering'; want: string[] }
      | { type: 'matching'; pairs: [number, number][] }
      | { type: 'other' };
    const plan = await g.js<Plan>(`(async () => {
      const a = window.__dev.learn.getState().quiz;
      const q = a.quiz;
      const { quizOptions } = await import('/src/learn/option-order.ts');
      const { shuffled } = await import('/src/learn/grade.ts');
      if (q.type === 'mc' || q.type === 'scenario')
        return { type: 'one', index: quizOptions(q).findIndex((o) => o.id === q.answer) };
      if (q.type === 'multi') {
        const shown = quizOptions(q);
        return { type: 'multi', indexes: q.answers.map((id) => shown.findIndex((o) => o.id === id)) };
      }
      if (q.type === 'ordering') return { type: 'ordering', want: q.items.map((i) => i.id) };
      if (q.type === 'matching') {
        const rights = shuffled(q.pairs.map((p) => p.right), a.seed);
        return { type: 'matching', pairs: q.pairs.map((p, i) => [i, rights.findIndex((r) => r.id === p.right.id)]) };
      }
      return { type: 'other' };
    })()`);
    const click = (sel: string, i: number) => g.page.locator(sel).nth(i).click({ timeout: 5000 });
    try {
      if (plan.type === 'one') await click('.ci-quiz .ci-options .ci-option', plan.index);
      else if (plan.type === 'multi') {
        // Each box set as it should be (a box already ticked stays ticked).
        const on = await g.js<boolean[]>(
          `[...document.querySelectorAll('.ci-quiz .ci-options .ci-option')].map((b) => b.getAttribute('aria-checked') === 'true')`,
        );
        for (let i = 0; i < on.length; i++)
          if (on[i] !== plan.indexes.includes(i)) await click('.ci-quiz .ci-options .ci-option', i);
        // A player's beat between the last click and Check (the panel takes the new answer on its next render).
        await g.wait(250);
        await g.tap('KeyE');
      } else if (plan.type === 'ordering') {
        // The list as it shows now, then the first item out of place moved up with its arrow.
        for (let guard = 0; guard < 40; guard++) {
          const order = await g.js<string[]>(ORDER_SHOWN);
          const i = plan.want.findIndex((id, k) => order[k] !== id);
          if (i < 0) break;
          const j = order.indexOf(plan.want[i]!);
          if (j <= i) break;
          await click(`.ci-quiz .ci-order-item:nth-child(${j + 1}) .ci-order-btns button`, 0);
        }
        await g.wait(250);
        await g.tap('KeyE');
      } else if (plan.type === 'matching') {
        for (const [l, r] of plan.pairs) {
          await click('.ci-quiz .ci-match-left', l);
          await click('.ci-quiz .ci-match-right', r);
        }
        await g.wait(250);
        await g.tap('KeyE');
      } else await g.js('window.__dev.answer()');
    } catch (e) {
      this.fail(
        `quiz: couldn't answer through its buttons (${e instanceof Error ? e.message.split('\n')[0] : e})`,
      );
    }
  }

  private async clickHotspot(): Promise<void> {
    const box = await this.game.js<{ x: number; y: number } | null>(`(() => {
      const quiz = window.__dev.learn.getState().quiz.quiz;
      const t = quiz.targets.find((x) => x.correct);
      const f = document.querySelector('.ci-hotspot-frame')?.getBoundingClientRect();
      if (!t || !f) return null;
      return { x: f.left + f.width * (t.rect[0] + t.rect[2] / 2), y: f.top + f.height * (t.rect[1] + t.rect[3] / 2) };
    })()`);
    if (box) await this.game.page.mouse.click(box.x, box.y);
    else {
      this.fail('hotspot quiz: no frame or right target to click');
      await this.answerRight();
    }
  }

  /** The fork form: the plan's next answer, a bad address first when it types one. */
  private async answerFork(from: string): Promise<void> {
    const g = this.game;
    const answer = this.plan.fork[this.forkAnswers++] ?? 'skip';
    g.act('fork', { from, answer });
    await g.page.waitForSelector('.ci-fork', { timeout: 5000 });
    await g.wait(400);
    const focused = await g.js<boolean>(`!!document.activeElement?.classList.contains('ci-fork-input')`);
    if (!focused) this.fail(`fork (${from}): the address field isn't focused`);
    if (answer === 'skip') {
      await this.shot(`fork-${from}`);
      await g.page.click('.ci-fork-actions .ci-btn.ghost');
    } else {
      await g.page.keyboard.type('javascript:alert(1)');
      await g.page.keyboard.press('Enter');
      await g.wait(200);
      const err = await g.js<string>(`document.querySelector('.ci-fork-error')?.textContent ?? ''`);
      if (!/GitHub address/.test(err)) this.fail(`fork (${from}): no error for a bad address (${err})`);
      await g.page.fill('.ci-fork-input', '');
      await g.page.keyboard.type(answer, { delay: 10 });
      await g.wait(250);
      const read = await g.js<string>(`document.querySelector('.ci-fork-read')?.textContent ?? ''`);
      if (this.plan.forkRead && !read.includes(this.plan.forkRead))
        this.fail(`fork (${from}): read back ${JSON.stringify(read)}`);
      await this.shot(`fork-${from}`);
      await g.page.keyboard.press('Enter');
    }
    await g.wait(300);
  }

  /** The circuit the run plays now, and the station it walked up to (matched first). */
  circuit: string | null = null;
  station: string | null = null;

  /**
   * The station an open card is: the same title, and an option it names on the card (a gate that
   * shows only the seal, a dial, a sound or a watch names none).
   */
  private stationFor(v: NonNullable<ChoiceCard>, ids: readonly string[]): StationRef | null {
    const fits = this.plan.stations.filter((s) => {
      if (s.title !== v.title) return false;
      const named = [...s.right, ...s.wrong, ...s.sticks, ...s.strays];
      return !named.length || named.some((id) => ids.includes(id)) || ids.includes(SEAL);
    });
    const ours = fits.filter((s) => s.puzzle === this.circuit);
    const pool = ours.length ? ours : fits;
    return pool.find((s) => s.id === this.station) ?? pool[0] ?? null;
  }

  /**
   * A choice card (a circuit station's, or an island set piece's). A matched station is answered
   * from the course model: a wrong pick once first when the persona plays that way (each way back
   * is played too), then the right one. A card no station matches gets each untried option in turn.
   * The options show shuffled, so picks go by id (keys 1-9 as shown).
   */
  private async answerChoice(): Promise<boolean> {
    const g = this.game;
    const v = await g.isle<ChoiceCard>(this.island, 'card');
    if (!v?.open || v.busy || v.waiting === false) return false;
    const ids = v.options.map((o) => o.id);
    const st = this.stationFor(v, ids);
    const key = st ? `${st.puzzle} ${st.lap}/${st.id}` : `${v.title}|${[...ids].sort().join(',')}`;
    if (!this.seen.has(`card-${key}`)) {
      this.seen.add(`card-${key}`);
      await g.wait(400);
      await this.shot(`card-${v.title}`);
      const right = st?.right.find((id) => ids.includes(id));
      if (right && st?.kind === 'choose') this.cardOrders.push(ids.indexOf(right));
    }
    const pick = st ? this.stationPick(st, v, ids, key) : this.anyPick(v, ids);
    if (pick === null) return false;
    if (st) this.stationsPlayed.add(key);
    g.act('choice', { title: v.title, pick });
    if (g.pad) {
      // The d-pad steps the focus to it (down: the next), then A picks it.
      const want = ids.indexOf(pick);
      for (
        let k = 0;
        k < ids.length && ((await g.isle<ChoiceCard>(this.island, 'card'))?.focus ?? 0) !== want;
        k++
      )
        await g.padPress(PAD.DOWN);
      await g.padPress(PAD.A);
    } else await g.tap(`Digit${ids.indexOf(pick) + 1}`);
    return true;
  }

  private stationPick(st: StationRef, v: NonNullable<ChoiceCard>, ids: readonly string[], key: string) {
    const untried = (id: string) => ids.includes(id) && !v.options.find((o) => o.id === id)?.tried;
    const wrongNow = this.plan.wrongFirst && !this.wrongDone.has(key);
    if (st.kind === 'dial') {
      const at = (v.detail?.[0] ?? '').replace(/^✗ /, '');
      const right = st.positions.find((p) => p.right)!;
      if (at === right.text) return SET;
      if (wrongNow) {
        this.wrongDone.add(key);
        return SET;
      }
      const n = (this.turns.get(key) ?? 0) + 1;
      this.turns.set(key, n);
      if (n > st.positions.length * 2) {
        this.fail(`${key}: the dial never reached "${right.text}" (it reads "${at}")`);
        return null;
      }
      return TURN_ON;
    }
    if (st.kind === 'tiles') {
      if (ids.includes(HOIST)) return HOIST;
      const stray = st.strays.find(untried);
      if (wrongNow && stray) {
        this.wrongDone.add(key);
        return stray;
      }
      return st.sticks.find((id) => ids.includes(id)) ?? null;
    }
    // A choice, a seal or a gate: its right option (or the circuit's own seal).
    const wrong = st.wrong.find(untried);
    if (wrongNow && wrong) {
      this.wrongDone.add(key);
      return wrong;
    }
    return st.right.find((id) => ids.includes(id)) ?? this.anyPick(v, ids);
  }

  /** The first option not tried yet, never the circuit's own Leave or Skip (a demo plays by itself). */
  private anyPick(v: NonNullable<ChoiceCard>, ids: readonly string[]): string | null {
    const free = ids.filter((id) => !id.startsWith('·leave') && !id.startsWith('·skip'));
    if (!free.length) return null;
    return free.find((id) => !v.options.find((o) => o.id === id)?.tried) ?? free[0]!;
  }
}

/** The right answer first in more than 60 % of five or more items: the shuffle isn't shuffling. */
export function firstBias(orders: readonly number[]): string | null {
  if (orders.length < 5) return null;
  const first = orders.filter((i) => i === 0).length;
  return first / orders.length > 0.6 ? `the right answer showed first in ${first} of ${orders.length}` : null;
}
