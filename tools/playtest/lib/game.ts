/**
 * One playtest's game (docs/specs/PLAYTESTS.md §6): the play page in a real Chrome, and small
 * wrappers over its test hooks (`window.__dev`, the session's `debug`). Everything here is the game's
 * own vocabulary, never a course's: the course's ids come in from the course model and its JSON.
 */
import { createHash } from 'node:crypto';
import { chromium, type Browser, type Page } from '@playwright/test';
import { GPU_ARGS, collectLogs } from '../../lib/browser.mjs';
import type { Report } from './report';

export interface GameOptions {
  base: string;
  course: string;
  seed: number;
  backend: 'webgpu' | 'webgl';
  tier: string | null;
  headed: boolean;
  reduced: boolean;
  /** Every chapter part of the pack before the page starts (`?allparts`). */
  allparts: boolean;
}

/** What the learning systems show (the parts a player reacts to). */
export interface LearnState {
  quiz: { id: string; type: string; correct: boolean | null } | null;
  reveal: string | null;
  banner: string | null;
  /** What the open fork form is for (`{ from }` in the store). */
  forkForm: string | null;
  setupForm: { kind: string; from?: string } | null;
  dialogue: boolean;
  welcome: boolean;
  /** A conversation's script runs (a scene plays between its lines). */
  scripting: boolean;
  mode: string;
  focus: string | null;
  quests: Record<string, string>;
  pages: number;
  doubloons: number;
}

export interface Compass {
  main: { ids: string[]; label: string } | null;
  optional: { ids: string[]; label: string }[];
  aim: { id: string; x: number; y: number; z: number } | null;
  /** A puzzle's mark at sea (a buoy to sail to), or null. */
  mark: { x: number; z: number; label: string } | null;
  length: number;
}

export interface Target {
  id: string;
  x: number;
  y: number;
  z: number;
  radius: number;
  on: boolean;
}

export interface CastMember {
  id: string;
  name: string;
  x: number;
  y: number;
  z: number;
  h: number;
  keepY: boolean;
  ground: number;
}

export interface SessionEvent {
  seq: number;
  t: number;
  kind: 'quest' | 'island';
  island: string;
  id: string;
  step?: string;
}

export interface PlayerState {
  mode: string;
  x: number;
  y: number;
  z: number;
  heading: number;
  focus: string | null;
  dialogue: boolean;
  welcome: boolean;
}

const LEARN_STATE = `(() => {
  const l = window.__dev.learn.getState();
  const s = window.__dev.state();
  const p = window.__dev.learn.progress.data;
  return {
    quiz: l.quiz ? { id: l.quiz.quiz.id, type: l.quiz.quiz.type, correct: l.quiz.last?.correct ?? null } : null,
    reveal: l.reveal?.page.id ?? null,
    banner: l.banner?.title ?? null,
    forkForm: l.forkForm?.from ?? null,
    setupForm: l.setupForm ?? null,
    dialogue: !!s?.dialogue,
    welcome: !!s?.welcome,
    scripting: !!s?.scripting,
    mode: s?.mode ?? '',
    focus: s?.focus ?? null,
    quests: { ...p.quests },
    pages: p.pages.length,
    doubloons: p.doubloons ?? 0,
  };
})()`;

/** One entry of the hitch guard (`Hitch` in src/engine/frame-counters.ts): `t` is the sim clock. */
export interface Hitch {
  t: number;
  programs: number;
  geometries: number;
  textures: number;
}

/** A new shader, geometry or texture: the draw it grew in, or `between draws`. */
export interface HitchCause {
  t: number;
  step: string;
  object: string;
  material: string;
  programs: number;
  geometries: number;
  textures: number;
  /**
   * `hidden at warm-up`: the mesh and its geometry were in the scene when play began, so the warm
   * missed them (show them to it: `userData.prewarm`). `built in play`: its geometry was made later
   * (reuse one buffer, or warm it as it's added). Empty for growth between draws.
   */
  why: 'hidden at warm-up' | 'built in play' | '';
}

/**
 * Names what each hitch drew (isles-threejs-practices §5, "Tests travel like the game"). three counts a
 * geometry and builds a shader inside an object's draw, between its `onBeforeRender` and
 * `onAfterRender`: growth there is that object's. Growth between draws (a compile, a pass that isn't
 * an object's draw, an object with an `onBeforeRender` of its own) is reported as such, after the
 * object drawn last. Read-only: it changes nothing the game draws.
 */
const HITCH_PROBE = `(() => {
  if (window.__ptCauses) return;
  const dev = window.__dev;
  const m = dev.engine.renderer.info.memory;
  const causes = (window.__ptCauses = []);
  window.__ptStep = '';
  let proto = Object.getPrototypeOf(dev.scene);
  while (proto && !Object.prototype.hasOwnProperty.call(proto, 'onBeforeRender')) proto = Object.getPrototypeOf(proto);
  const before = proto.onBeforeRender;
  const after = proto.onAfterRender;
  // What was there when play began: a late draw of one of these is a missed warm, not a rebuild.
  const known = new WeakSet();
  dev.scene.traverse((o) => { if (o.geometry) known.add(o.geometry); });
  const path = (o) => {
    const parts = [];
    for (let x = o; x && parts.length < 6; x = x.parent) parts.push(x.name || x.type);
    return parts.join(' < ');
  };
  const look = (o) => {
    const mat = o && o.material;
    if (!mat) return '';
    return Array.isArray(mat) ? mat.map((x) => x.name || x.type).join('+') : mat.name || mat.type;
  };
  let g = m.geometries, p = m.programs ?? 0, t = m.textures, last = null;
  const note = (object, material, why) => {
    const pg = m.programs ?? 0;
    if ((m.geometries > g || pg > p || m.textures > t) && causes.length < 500)
      causes.push({
        t: dev.engine.clock.sim,
        step: window.__ptStep,
        object,
        material,
        programs: pg - p,
        geometries: m.geometries - g,
        textures: m.textures - t,
        why,
      });
    g = m.geometries; p = pg; t = m.textures;
  };
  const between = () => note('between draws' + (last ? ', after ' + path(last) : ''), '', '');
  proto.onBeforeRender = function (...a) {
    between();
    return before.apply(this, a);
  };
  proto.onAfterRender = function (...a) {
    if (this.isScene) between();
    else {
      note(path(this), look(this), !this.geometry ? '' : known.has(this.geometry) ? 'hidden at warm-up' : 'built in play');
      last = this;
    }
    return after.apply(this, a);
  };
})()`;

const arg = (v: unknown) => JSON.stringify(v);

export class Game {
  /** Console errors and page errors not yet taken (`takeErrors`). */
  private readonly errors: string[] = [];
  private errorsTaken = 0;
  /** The run's decisions, in order: the same seed must give the same list (§9). */
  private readonly acts: string[] = [];
  private eventSeq = 0;
  /** Events the session's log dropped before `events()` read them. */
  lostEvents = 0;

  private constructor(
    readonly page: Page,
    private readonly browser: Browser,
    readonly report: Report,
    readonly opts: GameOptions,
  ) {}

  static async open(opts: GameOptions, report: Report): Promise<Game> {
    const browser = await chromium.launch({
      channel: 'chrome',
      headless: !opts.headed,
      args: [...GPU_ARGS, '--autoplay-policy=no-user-gesture-required'],
    });
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    // tsx names functions it compiles with `__name`; the page has no such helper.
    await page.addInitScript('window.__name = (f) => f;');
    if (opts.reduced) await page.emulateMedia({ reducedMotion: 'reduce' });
    const game = new Game(page, browser, report, opts);
    collectLogs(page, { types: ['error'], logs: game.errors });
    const q = [
      'auto',
      'quiet',
      'shot',
      'debug',
      `pack=${encodeURIComponent(opts.course)}`,
      ...(opts.backend === 'webgl' ? ['webgl'] : []),
      ...(opts.tier ? [`tier=${opts.tier}`] : []),
      ...(opts.allparts ? ['allparts'] : []),
    ].join('&');
    const url = `${opts.base}/devpages/play.html?${q}`;
    report.trace('open', { url });
    await page.goto(url, { waitUntil: 'load' });
    await page.waitForFunction('window.__dev?.ready === true && !!window.__dev.session()', null, {
      timeout: 180_000,
    });
    await game.js(
      `import('/src/learn/option-order.ts').then((m) => m.setVoyageSeed(() => ${Number(opts.seed)}))`,
    );
    await game.js(HITCH_PROBE);
    await game.wait(1500);
    return game;
  }

  /** Evaluates an expression in the page (awaited if it's a promise). */
  js<T>(expr: string): Promise<T> {
    return this.page.evaluate<T>(`(async () => (${expr}))()`);
  }

  /** An expression on the session's debug hooks, `d`. */
  D<T>(expr: string): Promise<T> {
    return this.js<T>(`((d) => ${expr})(window.__dev.session().debug)`);
  }

  wait(ms: number): Promise<void> {
    return this.page.waitForTimeout(ms);
  }

  /** Waits for a page expression to hold; false when it didn't within `ms`. */
  async waitFor(expr: string, ms: number): Promise<boolean> {
    try {
      await this.page.waitForFunction(expr, null, { timeout: ms, polling: 150 });
      return true;
    } catch {
      return false;
    }
  }

  tap(code: string): Promise<void> {
    return this.js(`window.__dev.tap(${arg(code)})`);
  }

  hold(codes: string[], ms: number): Promise<void> {
    return this.js(`window.__dev.hold(${arg(codes)}, ${ms})`);
  }

  look(yaw: number, pitch?: number): Promise<void> {
    return this.js(`window.__dev.look(${yaw}${pitch === undefined ? '' : `, ${pitch}`})`);
  }

  teleport(x: number, z: number, heading?: number, y?: number): Promise<void> {
    const rest = y !== undefined ? `, ${heading ?? 0}, ${y}` : heading !== undefined ? `, ${heading}` : '';
    return this.D(`d.teleport(${x}, ${z}${rest})`);
  }

  state(): Promise<PlayerState> {
    return this.js('window.__dev.state()');
  }

  learnState(): Promise<LearnState> {
    return this.js(LEARN_STATE);
  }

  quests(): Promise<Record<string, string>> {
    return this.js('({ ...window.__dev.learn.progress.data.quests })');
  }

  compass(): Promise<Compass> {
    return this.D('d.compass()');
  }

  targets(ids: readonly string[]): Promise<Target[]> {
    return this.D(`d.targets(${arg(ids)})`);
  }

  /** Everyone the player can talk to, where they stand (the first island's people too). */
  cast(all = true): Promise<CastMember[]> {
    return this.D(`d.cast(${all})`);
  }

  /** The session's events since the last call (quest steps and island changes). */
  async events(): Promise<SessionEvent[]> {
    const list = await this.D<SessionEvent[]>(`d.events(${this.eventSeq})`);
    if (list.length) {
      // The log is a ring: events older than its length are gone before a slow reader drains them.
      if (list[0]!.seq > this.eventSeq + 1) this.lostEvents += list[0]!.seq - this.eventSeq - 1;
      this.eventSeq = list[list.length - 1]!.seq;
    }
    return list;
  }

  /** The island the session is on. */
  island(): Promise<string> {
    return this.js('window.__dev.session().island');
  }

  /** Calls (or reads) one of a puzzle's debug hooks; null when the puzzle or hook isn't there. */
  puzzle<T>(id: string, hook: string, ...args: unknown[]): Promise<T | null> {
    return this.D<T | null>(
      `((p) => { const f = p?.[${arg(hook)}]; return typeof f === 'function' ? f.apply(p, ${arg(args)}) : (f ?? null); })(d.puzzle(${arg(id)}))`,
    );
  }

  /** The names of a puzzle's debug hooks (a solver picks its play by what the puzzle has). */
  async hooks(id: string): Promise<string[]> {
    return (await this.D<string[] | null>(`Object.keys(d.puzzle(${arg(id)}) ?? {})`)) ?? [];
  }

  /**
   * Calls (or reads) one of an island's own debug hooks (`card`, `showing`, `sealing`…). A dotted
   * path reaches a nested one (`routing.wrong`): each function on the way is called for its object.
   */
  isle<T>(island: string, hook: string, ...args: unknown[]): Promise<T | null> {
    return this.D<T | null>(
      `((i) => { const path = ${arg(hook)}.split('.'); const last = path.pop(); let o = i; for (const k of path) { const v = o?.[k]; o = typeof v === 'function' ? v.call(o) : v; } const f = o?.[last]; return typeof f === 'function' ? f.apply(o, ${arg(args)}) : (f ?? null); })(d.island(${arg(island)}))`,
    );
  }

  /** The HUD's interaction prompt ('' when none shows). */
  prompt(): Promise<string> {
    return this.js(`document.querySelector('.hud-prompt.show')?.textContent ?? ''`);
  }

  async shot(name: string): Promise<void> {
    const path = this.report.shotPath(name);
    await this.page.screenshot({ path });
    this.report.trace('shot', { name, path });
  }

  /** Records one of the run's decisions (what it chose, never when). */
  act(kind: string, data: Record<string, unknown> = {}): void {
    const line = `${kind} ${JSON.stringify(data)}`;
    this.acts.push(line);
    this.report.trace('act', { act: kind, ...data });
    // The hitch probe labels what it sees with the step it fell in (in order with later calls).
    this.page.evaluate(`window.__ptStep = ${arg(line.slice(0, 120))}`).catch(() => {});
  }

  /** A hash of the decisions so far: two runs with the same seed must match. */
  actionHash(): string {
    return createHash('sha256').update(this.acts.join('\n')).digest('hex').slice(0, 16);
  }

  get actionCount(): number {
    return this.acts.length;
  }

  /** Console and page errors since the last call (each also goes to the run's console.log). */
  takeErrors(): string[] {
    const fresh = this.errors.slice(this.errorsTaken);
    this.errorsTaken = this.errors.length;
    for (const e of fresh) this.report.log(e);
    return fresh;
  }

  /** What each draw that added a shader, geometry or texture drew (`HITCH_PROBE`). */
  hitchCauses(): Promise<HitchCause[]> {
    return this.js('window.__ptCauses ?? []');
  }

  /** The hitch guard's list (new shaders, geometries or textures after warm-up). */
  hitches(): Promise<Hitch[]> {
    return this.js('window.__isles?.hitches?.() ?? []');
  }

  async close(): Promise<void> {
    this.takeErrors();
    await this.browser.close();
  }
}
