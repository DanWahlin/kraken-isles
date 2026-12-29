/**
 * A phone held upright: the game is played sideways, so index.html covers it with "Turn your phone
 * sideways" (by this same query, before any code loads) and the game holds until it's turned. iOS
 * doesn't let a page lock its rotation. A tablet, or a narrow window on a computer, isn't one.
 */
export const UPRIGHT_PHONE =
  '(orientation: portrait) and (max-width: 600px) and (hover: none) and (pointer: coarse)';

/** Calls `fn` now and each time the phone is turned. */
export function watchUpright(fn: (upright: boolean) => void): void {
  const query = matchMedia(UPRIGHT_PHONE);
  query.addEventListener('change', () => fn(query.matches));
  fn(query.matches);
}
