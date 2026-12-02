import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { GameBridge, UiState } from '../bridge';
import { VoyageLoading } from './VoyageLoading';

const opening = (progress: UiState['progress']) =>
  renderToStaticMarkup(
    createElement(VoyageLoading, {
      state: { progress } as UiState,
      bridge: {} as GameBridge,
    }),
  );

describe('the voyage opening status', () => {
  it('shows a preparation message during the initial dark transition', () => {
    const html = opening({ value: 0.02, message: 'Weighing anchor', cinematic: true });

    expect(html).toContain('Preparing your voyage…');
    expect(html).toContain('ci-opening-hold show');
  });

  it('shows the current load step and percentage while waiting for the island', () => {
    const html = opening({
      value: 0.42,
      message: 'Streaming the harbor',
      cinematic: true,
      holding: true,
    });

    expect(html).toContain('Streaming the harbor… 42%');
  });

  it('does not cover the opening with a status after loading starts', () => {
    const html = opening({ value: 0.06, message: 'Loading Test Cove essentials', cinematic: true });

    expect(html).not.toContain('Preparing your voyage');
    expect(html).not.toContain('ci-opening-hold show');
  });
});
