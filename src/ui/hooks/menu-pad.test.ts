import { describe, expect, it } from 'vitest';
import { titleMenuPad } from './menu-pad';

describe('the title menu on a gamepad', () => {
  it('drives the menus a player moves through with the d-pad, A and B', () => {
    for (const screen of ['title', 'captain', 'paused', 'chart', 'controls', 'credits', 'about'])
      expect(titleMenuPad(screen), screen).toBe(true);
  });

  it('leaves the pad to the game while playing, and to screens that read it themselves', () => {
    for (const screen of ['playing', 'settings', 'course', 'voyage-loading'])
      expect(titleMenuPad(screen), screen).toBe(false);
  });
});
