import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { GameBridge, UiState } from '../bridge';
import { PausedScreen } from './PausedScreen';

const paused = (muted: boolean) =>
  renderToStaticMarkup(
    createElement(PausedScreen, {
      state: {
        battle: false,
        settings: { muted },
        learn: { seals: [], doubloons: 0, captainName: '', shipName: '' },
      } as unknown as UiState,
      bridge: { resume: () => {}, openChart: () => {} } as unknown as GameBridge,
    }),
  );

describe('the pause menu', () => {
  it('offers to turn sound back on when it is muted, for players without a keyboard', () => {
    expect(paused(true)).toContain('Unmute sound');
    expect(paused(false)).toContain('Mute sound');
    expect(paused(false)).not.toContain('Unmute sound');
  });
});
