/**
 * One playtest's game (docs/specs/PLAYTESTS.md §6): the play page in a real Chrome, and small
 * wrappers over its test hooks (`window.__dev`, the session's `debug`). Everything here is the game's
 * own vocabulary, never a course's: the course's ids come in from the course model and its JSON.
 */
import { createHash } from 'node:crypto';
import { chromium, type Browser, type Page } from '@playwright/test';
import { GPU_ARGS, collectLogs, waitForTitle } from '../../lib/browser.mjs';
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
  /**
   * How much the run may cheat (§7): 1 reaches each step with shortcuts (teleports, travel); 2 walks
   * and sails there with real keys and the mouse, and a shortcut is a failure.
   */
  layer: 1 | 2;
  /**
   * The player's hands in L2: `keys` (keyboard and mouse), or `pad`, a scripted gamepad (an init
   * script's `navigator.getGamepads`) that takes every key it has a button or a stick for (§6.4).
   */
  input?: 'keys' | 'pad';
}

/** The standard mapping's buttons (W3C Gamepad), by the names the game's controls use. */
export const PAD = {
  A: 0,
  B: 1,
  X: 2,
  Y: 3,
  LB: 4,
  RB: 5,
  LT: 6,
  RT: 7,
  BACK: 8,
  START: 9,
  LS: 10,
  RS: 11,
  UP: 12,
  DOWN: 13,
  LEFT: 14,
  RIGHT: 15,
} as const;

/** The keys a pad has an input for (src/engine/input.ts): a stick's direction or a button. */
const PAD_KEYS: Readonly<Record<string, { axis: number; value: number } | { button: number }>> = {
  KeyW: { axis: 1, value: -1 },
  KeyS: { axis: 1, value: 1 },
  KeyA: { axis: 0, value: -1 },
  KeyD: { axis: 0, value: 1 },
  ShiftLeft: { button: PAD.LS },
  KeyE: { button: PAD.A },
  Space: { button: PAD.A },
  Enter: { button: PAD.A },
  KeyR: { button: PAD.Y },
  KeyQ: { button: PAD.X },
  KeyM: { button: PAD.BACK },
  Escape: { button: PAD.START },
  ArrowUp: { button: PAD.UP },
  ArrowDown: { button: PAD.DOWN },
  ArrowLeft: { button: PAD.LEFT },
  ArrowRight: { button: PAD.RIGHT },
};

/** A connected standard gamepad the runner moves (`window.__ptPad`): its sticks and buttons are plain data. */
const PAD_SCRIPT = `(() => {
  const buttons = Array.from({ length: 17 }, () => ({ pressed: false, touched: false, value: 0 }));
  const pad = { id: 'Playtest pad (STANDARD GAMEPAD)', index: 0, connected: true, mapping: 'standard', timestamp: 0, axes: [0, 0, 0, 0], buttons, vibrationActuator: null };
  window.__ptPad = pad;
  Object.defineProperty(Navigator.prototype, 'getGamepads', { configurable: true, value: () => [pad, null, null, null] });
})()`;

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
  /** The next waypoint the gold marker aims at. */
  leg: { x: number; z: number; level: 'up' | 'down' | null };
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
  /** What the game was doing (the engine's `stage`), when it says. */
  stage?: string;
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
  // Where each hitch landed: the playtest's step and the captain's place, read as the list grows.
  const where = (window.__ptHitchWhere = []);
  let seen = 0;
  setInterval(() => {
    const list = window.__isles?.hitches?.() ?? [];
    if (list.length <= seen) return;
    const s = dev.session?.();
    const st = s?.debug?.state?.();
    const p = st?.mode === 'walk' ? s?.player : st?.ship;
    for (const h of list.slice(seen))
      where.push({
        t: h.t,
        step: window.__ptStep,
        at: (s?.island ?? '?') + ' ' + (st?.mode ?? '?') + (p ? ' (' + p.x.toFixed(0) + ', ' + p.z.toFixed(0) + ')' : ''),
      });
    seen = list.length;
  }, 250);
})()`;

const arg = (v: unknown) => JSON.stringify(v);

/**
 * On the real entry (`index.html?debug`), the probes the runner reads through `window.__dev` come from
 * the game's own debug handle, `window.__flow`: its live session, its learning store and its engine.
 * Read-only. (The title scene sets a `__dev` of its own for its probes; it's kept behind this one.)
 */
const TITLE_PROBES = `(() => {
  if (location.pathname.includes('/devpages/')) return;
  let theirs = {};
  const flow = () => window.__flow;
  const ours = {
    get ready() { return !!flow()?.debugSession; },
    session: () => flow()?.debugSession ?? null,
    get learn() { return flow()?.learn; },
    state: () => flow()?.debugSession?.debug.state() ?? null,
    settled: () => ({ ok: true }),
    get engine() { return flow()?.o?.engine; },
    get scene() { return flow()?.o?.engine?.scene; },
  };
  const dev = new Proxy(ours, { get: (o, k) => (k in o ? o[k] : theirs[k]) });
  Object.defineProperty(window, '__dev', { configurable: true, get: () => dev, set: (v) => { theirs = v ?? {}; } });
})()`;

/** Radians of camera turn for each pixel the mouse moves (`Input.mouseSensitivity` at the default setting). */
const MOUSE_SENSITIVITY = 0.0032;

export class Game {
  /** Console errors and page errors not yet taken (`takeErrors`). */
  private readonly errors: string[] = [];
  private errorsTaken = 0;
  /** The run's decisions, in order: the same seed must give the same list (§9). */
  private readonly acts: string[] = [];
  private eventSeq = 0;
  /** Events the session's log dropped before `events()` read them. */
  lostEvents = 0;
  /** Plays out a talk, a card or a scene that takes the screen while the walker or the helm is under way (the drive loop's). */
  onBusy: (() => Promise<void>) | null = null;

  private constructor(
    readonly page: Page,
    private readonly browser: Browser,
    readonly report: Report,
    readonly opts: GameOptions,
  ) {}

  /**
   * The real entry, `index.html?debug`, on its title screen with a fresh profile (no save, default
   * settings): the journey plays the menus, the opening and the voyage from here (§7's L2).
   */
  static async openTitle(opts: GameOptions, report: Report, listed = true): Promise<Game> {
    const browser = await chromium.launch({
      channel: 'chrome',
      headless: !opts.headed,
      args: [...GPU_ARGS, '--autoplay-policy=no-user-gesture-required'],
    });
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    await page.addInitScript('window.__name = (f) => f;');
    await page.addInitScript(TITLE_PROBES);
    if (opts.input === 'pad') await page.addInitScript(PAD_SCRIPT);
    if (opts.reduced) await page.emulateMedia({ reducedMotion: 'reduce' });
    const game = new Game(page, browser, report, opts);
    collectLogs(page, { types: ['error'], logs: game.errors });
    const q = [
      'debug',
      ...(!listed ? ['courses=all'] : []),
      ...(opts.backend === 'webgl' ? ['webgl'] : []),
      ...(opts.tier ? [`tier=${opts.tier}`] : []),
    ];
    const url = `${opts.base}/?${q.join('&')}`;
    report.trace('open', { url });
    await page.goto(url, { waitUntil: 'load' });
    await page.evaluate(() => localStorage.clear());
    await page.reload({ waitUntil: 'load' });
    await waitForTitle(page, 180_000);
    return game;
  }

  /** Once the voyage has started (`playing`): the answer order's seed and the hitch probe, as `open` sets them. */
  async ready(): Promise<void> {
    await this.page.waitForFunction('window.__dev?.ready === true', null, { timeout: 180_000 });
    await this.js(
      `import('/src/learn/option-order.ts').then((m) => m.setVoyageSeed(() => ${Number(this.opts.seed)}))`,
    );
    await this.js(HITCH_PROBE);
  }

  static async open(opts: GameOptions, report: Report): Promise<Game> {
    const browser = await chromium.launch({
      channel: 'chrome',
      headless: !opts.headed,
      args: [...GPU_ARGS, '--autoplay-policy=no-user-gesture-required'],
    });
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    // tsx names functions it compiles with `__name`; the page has no such helper.
    await page.addInitScript('window.__name = (f) => f;');
    if (opts.input === 'pad') await page.addInitScript(PAD_SCRIPT);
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

  /** True when the run plays with real input only (L2). */
  get real(): boolean {
    return this.opts.layer === 2;
  }

  /** A key pressed and let go: the real keyboard in L2, the page's own key events in L1. */
  async tap(code: string): Promise<void> {
    if (!this.real) return this.js(`window.__dev.tap(${arg(code)})`);
    if (this.padFor(code)) {
      await this.padKey(code, true);
      await this.wait(130);
      await this.padKey(code, false);
      await this.wait(40);
      return;
    }
    await this.page.keyboard.down(code);
    await this.wait(90);
    await this.page.keyboard.up(code);
  }

  /** True when the run plays on the scripted pad. */
  get pad(): boolean {
    return this.opts.input === 'pad';
  }

  /** Keys the pad had no input for, pressed on the keyboard instead (a pad run's parity gaps). */
  readonly keyboardFallbacks = new Map<string, number>();

  private padFor(code: string) {
    if (!this.pad) return null;
    const m = PAD_KEYS[code];
    if (!m) this.keyboardFallbacks.set(code, (this.keyboardFallbacks.get(code) ?? 0) + 1);
    return m ?? null;
  }

  /** A key's stick direction or button on the scripted pad, down or up. */
  private padKey(code: string, down: boolean): Promise<void> {
    const m = PAD_KEYS[code]!;
    if ('button' in m) return this.padButton(m.button, down);
    return this.js(
      `(() => { const p = window.__ptPad; p.axes[${m.axis}] = ${down ? m.value : 0}; p.timestamp = performance.now(); })()`,
    );
  }

  /** One of the pad's buttons down or up. */
  padButton(button: number, down: boolean): Promise<void> {
    return this.js(
      `(() => { const p = window.__ptPad; const b = p.buttons[${button}]; b.pressed = ${down}; b.touched = ${down}; b.value = ${down ? 1 : 0}; p.timestamp = performance.now(); })()`,
    );
  }

  /** A button pressed and let go (held for a few frames, so every poll sees it). */
  async padPress(button: number, ms = 130): Promise<void> {
    await this.padButton(button, true);
    await this.wait(ms);
    await this.padButton(button, false);
    await this.wait(60);
  }

  /** Sets the pad's sticks: [left x, left y, right x, right y], each -1..1 (left y -1 is forward). */
  padAxes(axes: readonly number[]): Promise<void> {
    return this.js(
      `(() => { const p = window.__ptPad; ${arg(axes)}.forEach((v, i) => (p.axes[i] = v)); p.timestamp = performance.now(); })()`,
    );
  }

  /** Keys held together for `ms`. */
  async hold(codes: string[], ms: number): Promise<void> {
    if (!this.real) return this.js(`window.__dev.hold(${arg(codes)}, ${ms})`);
    for (const c of codes) await this.keyDown(c);
    await this.wait(ms);
    for (const c of codes) await this.keyUp(c);
  }

  private readonly held = new Set<string>();

  /** Holds a key down on the real keyboard until `keyUp` (or `release`). */
  async keyDown(code: string): Promise<void> {
    if (this.held.has(code)) return;
    this.held.add(code);
    if (this.padFor(code)) await this.padKey(code, true);
    else await this.page.keyboard.down(code);
  }

  async keyUp(code: string): Promise<void> {
    if (!this.held.delete(code)) return;
    if (this.pad && PAD_KEYS[code]) await this.padKey(code, false);
    else await this.page.keyboard.up(code);
  }

  /** Lets go of every held key. */
  async release(): Promise<void> {
    for (const c of [...this.held]) await this.keyUp(c);
  }

  /** The follow camera's yaw and pitch (a probe). */
  camera(): Promise<{ yaw: number; pitch: number }> {
    return this.js(
      '({ yaw: window.__dev.session().camera.yaw, pitch: window.__dev.session().camera.pitch })',
    );
  }

  /**
   * Turns the camera to a yaw (and pitch): the page's hook in L1, a right-button drag on the game in
   * L2 (the game reads the mouse's movement, `yaw -= px × sensitivity`), checked and done again until
   * it's within a degree or two.
   */
  async look(yaw: number, pitch?: number): Promise<void> {
    if (!this.real) return this.js(`window.__dev.look(${yaw}${pitch === undefined ? '' : `, ${pitch}`})`);
    if (this.pad) return this.padLook(yaw, pitch);
    for (let i = 0; i < 5; i++) {
      const cam = await this.camera();
      const dyaw = Math.atan2(Math.sin(yaw - cam.yaw), Math.cos(yaw - cam.yaw));
      const dpitch = pitch === undefined ? 0 : pitch - cam.pitch;
      if (Math.abs(dyaw) < 0.035 && Math.abs(dpitch) < 0.05) return;
      await this.drag(-dyaw / MOUSE_SENSITIVITY, dpitch / MOUSE_SENSITIVITY);
    }
  }

  /**
   * The right stick turns the camera (`yaw -= x × 0.045` a frame): pushed toward the yaw, harder the
   * further off, and let go once it's within a couple of degrees.
   */
  private async padLook(yaw: number, pitch?: number): Promise<void> {
    for (let i = 0; i < 60; i++) {
      const cam = await this.camera();
      const dyaw = Math.atan2(Math.sin(yaw - cam.yaw), Math.cos(yaw - cam.yaw));
      const dpitch = pitch === undefined ? 0 : pitch - cam.pitch;
      if (Math.abs(dyaw) < 0.05 && Math.abs(dpitch) < 0.08) break;
      const push = (d: number, k: number) => (Math.abs(d) < 0.03 ? 0 : Math.max(-1, Math.min(1, d * k)));
      // The game's dead zone is 0.14: a push under it does nothing.
      const rx = -push(dyaw, 1.6);
      const ry = push(dpitch, 2);
      const out = (v: number) => (v === 0 ? 0 : Math.sign(v) * Math.max(0.3, Math.abs(v)));
      await this.js(
        `(() => { const p = window.__ptPad; p.axes[2] = ${out(rx)}; p.axes[3] = ${out(ry)}; })()`,
      );
      await this.wait(30);
    }
    await this.js(`(() => { const p = window.__ptPad; p.axes[2] = 0; p.axes[3] = 0; })()`);
  }

  /** A right-button drag of (dx, dy) pixels from the middle of the game, in steps a frame can read. */
  async drag(dx: number, dy: number): Promise<void> {
    const vp = this.page.viewportSize() ?? { width: 1600, height: 900 };
    const x0 = vp.width / 2;
    const y0 = vp.height * 0.62;
    const m = this.page.mouse;
    // At most a few hundred pixels a drag, so the pointer stays in the window.
    const parts = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / 500));
    for (let p = 0; p < parts; p++) {
      await m.move(x0, y0);
      await m.down({ button: 'right' });
      const steps = Math.max(2, Math.ceil(Math.max(Math.abs(dx), Math.abs(dy)) / parts / 60));
      await m.move(x0 + dx / parts, y0 + dy / parts, { steps });
      await m.up({ button: 'right' });
    }
    await this.wait(40);
  }

  /** A debug write (a teleport, a quest step, a travel): fine in L1, a failure in L2 (§7). */
  shortcut(what: string): void {
    if (this.real) this.report.fail('shortcut', `L2 used a shortcut: ${what}`);
    this.report.trace('shortcut', { what });
  }

  teleport(x: number, z: number, heading?: number, y?: number): Promise<void> {
    this.shortcut('teleport');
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

  /** A screenshot for the report; a slow one (a busy GPU) is noted, never the run's failure. */
  async shot(name: string): Promise<void> {
    const path = this.report.shotPath(name);
    try {
      await this.page.screenshot({ path, timeout: 20_000 });
      this.report.trace('shot', { name, path });
    } catch (e) {
      this.report.trace('shot-missed', {
        name,
        why: e instanceof Error ? e.message.split('\n')[0] : String(e),
      });
    }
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
  /** Where each hitch landed (the step and the captain's place), from `HITCH_PROBE`'s watch. */
  hitchWhere(): Promise<{ t: number; step: string; at: string }[]> {
    return this.js('window.__ptHitchWhere ?? []');
  }

  hitchCauses(): Promise<HitchCause[]> {
    return this.js('window.__ptCauses ?? []');
  }

  /** The hitch guard's list (new shaders, geometries or textures after warm-up). */
  hitches(): Promise<Hitch[]> {
    return this.js('window.__isles?.hitches?.() ?? []');
  }

  async close(): Promise<void> {
    await this.release().catch(() => undefined);
    this.takeErrors();
    await this.browser.close();
  }
}
