/**
 * Whether the player's fingers are on the screen: `:root.touch` (the styles), `isTouch()` (words that
 * name a control), and `onTouchMode` (the on-screen controls). It starts from the device, then follows
 * what's used last: a tap turns it on, a mouse, a key or a pad button turns it off, so a tablet with a
 * keyboard gets whichever it needs.
 */
let on = false;
const subs = new Set<(on: boolean) => void>();

export const isTouch = (): boolean => on;

export function setTouch(next: boolean): void {
  if (next === on) return;
  on = next;
  if (typeof document !== 'undefined') document.documentElement.classList.toggle('touch', next);
  for (const fn of subs) fn(next);
}

export function onTouchMode(fn: (on: boolean) => void): () => void {
  subs.add(fn);
  return () => void subs.delete(fn);
}

/** The words for how you're playing: `keys` with a keyboard or a pad, `fingers` on a touch screen. */
export const byTouch = (keys: string, fingers: string): string => (on ? fingers : keys);

/** Follows the device from now on. Returns the stop. */
export function watchTouch(): () => void {
  const pointer = (e: PointerEvent) => setTouch(e.pointerType === 'touch');
  const key = (e: KeyboardEvent) => {
    // An on-screen keyboard types into a field too: that isn't a keyboard to play with.
    const t = e.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || !e.isTrusted) return;
    setTouch(false);
  };
  window.addEventListener('pointerdown', pointer, true);
  window.addEventListener('keydown', key, true);
  setTouch(matchMedia('(hover: none) and (pointer: coarse)').matches);
  return () => {
    window.removeEventListener('pointerdown', pointer, true);
    window.removeEventListener('keydown', key, true);
  };
}

/**
 * A button that fires on the finger's way down: a browser makes no click from a second finger while
 * the first holds the stick. The click that follows a lone finger's tap is the same press; a mouse's,
 * a key's or a screen reader's fires as ever.
 */
export function onTap(target: HTMLElement, fire: () => void): void {
  let tapped = false;
  target.addEventListener('pointerdown', (e) => {
    tapped = e.pointerType === 'touch';
    if (tapped) fire();
  });
  target.addEventListener('click', (e) => {
    if (e.detail === 0 || !tapped) fire();
  });
}
