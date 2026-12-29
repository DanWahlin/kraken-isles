import type { Input } from '../engine/input';
import { isTouch, onTouchMode } from '../util/touch-mode';
import { clamp01 } from '../util/math';
import './touch-controls.css';

/** The stick's ring (px, its radius in the CSS too), and how much of it is slack round the middle. */
export const STICK_R = 54;
const SLACK = 0.16;
/** Pushed this far (of the ring) you run. */
const RUN_AT = 1.12;
/** Past this the ring follows your thumb, so turning back answers at once. */
const FOLLOW_AT = 1.5;
/** A finger that lands left of this share of the screen walks; right of it, it looks. */
const WALK_SIDE = 0.45;
/** How far a drag across the screen's short side turns the view (radians). */
const TURN = 3.2;
/** Pixels of pinch for one notch of the wheel. */
const PINCH = 38;

/** What the stick says for a thumb (dx, dy) px from the ring's middle (y down). */
export function stickAt(
  dx: number,
  dy: number,
  out: { x: number; y: number; run: boolean },
): { x: number; y: number; run: boolean } {
  const d = Math.hypot(dx, dy) / STICK_R;
  const pace = clamp01((d - SLACK) / (1 - SLACK));
  const k = d > 0 ? pace / (d * STICK_R) : 0;
  out.x = dx * k;
  out.y = -dy * k;
  out.run = d > RUN_AT;
  return out;
}

/** What the controls show this frame. */
export interface TouchView {
  /** You've the captain (or the helm): not in a menu, a card, a flight or a fade. */
  free: boolean;
  /** On foot (ashore or on deck): Hop shows. */
  walking: boolean;
  /** Something's in reach for E. */
  prompt: boolean;
  /** Someone's talking: E moves them on. */
  talking: boolean;
  /** A scene has the walker (a script, a conversation): just E is left. */
  scene: boolean;
  /** One more action where you stand (a puzzle's undo), by the key it has on a keyboard. */
  extra: TouchAction | null;
}

export interface TouchAction {
  key: string;
  label: string;
  fire(): void;
}

/**
 * The on-screen controls (issue 382): a thumb stick wherever your left thumb lands, a drag on the right
 * to look, a pinch to zoom, and buttons lettered like the keys, so "press E" is true here too. They feed
 * `Input`, so the game doesn't know the difference. Shown while the screen's being touched (touch-mode.ts).
 */
export class TouchControls {
  readonly root = el('div', 'tc');
  private readonly ring = el('div', 'tc-stick');
  private readonly knob = el('div', 'tc-knob');
  private readonly act: HTMLButtonElement;
  private readonly actWord: HTMLSpanElement;
  private readonly hop: HTMLButtonElement;
  private readonly extra: HTMLButtonElement;
  private readonly extraKey: HTMLElement;
  private readonly extraWord: HTMLSpanElement;
  private action: TouchAction | null = null;
  private free = false;
  private talking = false;
  /** The walking thumb, and the looking fingers (two of them pinch). */
  private walk: number | null = null;
  private readonly looks = new Map<number, { x: number; y: number }>();
  private spread = 0;
  private cx = 0;
  private cy = 0;
  private readonly stick = { x: 0, y: 0, run: false };
  private readonly off: () => void;

  constructor(
    private readonly canvas: HTMLElement,
    parent: { root: HTMLElement; prompt: HTMLElement; subtitle: HTMLElement },
    private readonly input: Input,
  ) {
    this.ring.append(this.knob, text('span', 'tc-hint', 'Walk'));
    const keys = el('div', 'tc-keys');
    const key = (name: string, k: string, word: string, label: string, fire: () => void) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = `tc-key ${name}`;
      b.setAttribute('aria-label', label);
      const kbd = text('b', '', k);
      const span = text('span', '', word);
      b.append(kbd, span);
      onTap(b, fire);
      return { b, kbd, span };
    };
    const act = key('act', 'E', 'Act', 'Act (E)', () => input.press('interact'));
    this.act = act.b;
    this.actWord = act.span;
    this.hop = key('hop', '⤒', 'Hop', 'Hop', () => input.press('jump')).b;
    const hint = key('hint', 'Q', 'Hint', 'Ask Wingman for a hint (Q)', () => input.press('hint')).b;
    const extra = key('extra', '', '', '', () => this.action?.fire());
    this.extra = extra.b;
    this.extra.classList.add('gone');
    this.extraKey = extra.kbd;
    this.extraWord = extra.span;
    keys.append(this.act, this.hop, hint, this.extra);
    const top = el('div', 'tc-top');
    top.append(
      key('menu', '☰', 'Menu', 'Menu', () => input.press('menu')).b,
      key('chart', 'M', 'Chart', 'Open the Chart (M)', () => input.press('map')).b,
    );
    this.root.append(this.ring, text('span', 'tc-look', 'Look'), keys, top);
    parent.root.append(this.root);
    onTap(parent.prompt, () => input.press('interact'));
    // A tap on the caption moves the talk on, like E (never what E would do once it's over).
    onTap(parent.subtitle, () => this.talking && input.press('interact'));

    canvas.style.touchAction = 'none';
    canvas.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove);
    window.addEventListener('pointerup', this.onUp);
    window.addEventListener('pointercancel', this.onUp);
    this.off = onTouchMode((on) => !on && this.release());
  }

  /** Each frame, before anything reads the input. Touches the DOM only on a change. */
  update(v: TouchView): void {
    if (v.free !== this.free) {
      this.free = v.free;
      this.root.classList.toggle('show', v.free);
      if (!v.free) this.release();
    }
    this.talking = v.talking;
    flag(this.root, 'talking', v.talking);
    flag(this.root, 'scene', v.scene);
    flag(this.act, 'lit', v.prompt || v.talking);
    const word = v.talking ? 'Next' : 'Act';
    if (this.actWord.textContent !== word) this.actWord.textContent = word;
    flag(this.hop, 'gone', !v.walking);
    if (v.extra !== this.action) {
      this.action = v.extra;
      flag(this.extra, 'gone', !v.extra);
      if (v.extra) {
        this.extraKey.textContent = v.extra.key;
        this.extraWord.textContent = v.extra.label;
        this.extra.setAttribute('aria-label', `${v.extra.label} (${v.extra.key})`);
      }
    }
  }

  private readonly onDown = (e: PointerEvent) => {
    if (e.pointerType !== 'touch' || !this.free) return;
    if (this.walk === null && e.clientX < innerWidth * WALK_SIDE) {
      this.walk = e.pointerId;
      this.cx = e.clientX;
      this.cy = e.clientY;
      this.ring.classList.add('held');
      this.place(e.clientX, e.clientY);
      return;
    }
    if (this.looks.size > 1) return;
    this.looks.set(e.pointerId, { x: e.clientX, y: e.clientY });
    this.spread = this.gap();
  };

  private readonly onMove = (e: PointerEvent) => {
    if (e.pointerId === this.walk) return this.place(e.clientX, e.clientY);
    const at = this.looks.get(e.pointerId);
    if (!at) return;
    const dx = e.clientX - at.x;
    const dy = e.clientY - at.y;
    at.x = e.clientX;
    at.y = e.clientY;
    if (this.looks.size > 1) {
      const gap = this.gap();
      this.input.wheelBy((this.spread - gap) / PINCH);
      this.spread = gap;
      return;
    }
    this.root.classList.add('looked');
    this.input.turn(dx, dy, TURN / Math.min(innerWidth, innerHeight));
  };

  private readonly onUp = (e: PointerEvent) => {
    if (e.pointerId === this.walk) this.dropStick();
    else if (this.looks.delete(e.pointerId)) this.spread = this.gap();
  };

  /** The thumb's at (x, y): the ring follows it if it's far out, and the stick reads what's left. */
  private place(x: number, y: number): void {
    const far = Math.hypot(x - this.cx, y - this.cy) / STICK_R;
    if (far > FOLLOW_AT) {
      const k = 1 - FOLLOW_AT / far;
      this.cx += (x - this.cx) * k;
      this.cy += (y - this.cy) * k;
    }
    const dx = x - this.cx;
    const dy = y - this.cy;
    const s = stickAt(dx, dy, this.stick);
    this.input.stick.x = s.x;
    this.input.stick.y = s.y;
    this.input.stick.run = s.run;
    if (s.x || s.y) this.root.classList.add('walked');
    flag(this.ring, 'run', s.run);
    const out = Math.max(1, Math.hypot(dx, dy) / STICK_R);
    this.ring.style.transform = `translate(${this.cx - STICK_R}px, ${this.cy - STICK_R}px)`;
    this.knob.style.transform = `translate(${dx / out}px, ${dy / out}px)`;
  }

  private dropStick(): void {
    this.walk = null;
    const s = this.input.stick;
    s.x = s.y = 0;
    s.run = false;
    this.ring.classList.remove('held', 'run');
    this.ring.style.transform = this.knob.style.transform = '';
  }

  /** Lets go of everything (a card opened under your thumb, or a key was pressed). */
  private release(): void {
    this.dropStick();
    this.looks.clear();
  }

  /** How far apart the two looking fingers are. */
  private gap(): number {
    const [a, b] = this.looks.values();
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  dispose(): void {
    this.release();
    this.off();
    this.canvas.style.touchAction = '';
    this.canvas.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointermove', this.onMove);
    window.removeEventListener('pointerup', this.onUp);
    window.removeEventListener('pointercancel', this.onUp);
    this.root.remove();
  }
}

/**
 * Fires on the finger's way down: a browser makes no click from a second finger while the first holds
 * the stick. A click without a pointer (a screen reader, a switch) counts too.
 */
function onTap(target: HTMLElement, fire: () => void): void {
  target.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' && isTouch()) fire();
  });
  target.addEventListener('click', (e) => {
    if (e.detail === 0 && target instanceof HTMLButtonElement) fire();
  });
}

function flag(target: HTMLElement, name: string, on: boolean): void {
  if (target.classList.contains(name) !== on) target.classList.toggle(name, on);
}

function el(tag: string, className: string): HTMLElement {
  const e = document.createElement(tag);
  e.className = className;
  return e;
}

function text<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className: string,
  words: string,
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  e.className = className;
  e.textContent = words;
  return e;
}
