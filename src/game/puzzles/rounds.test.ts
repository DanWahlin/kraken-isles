import { describe, expect, it } from 'vitest';
import type { ChoiceAsk } from '../choice-card';
import { playRounds, type RoundsFile, type RoundsState } from './rounds';

const FILE: RoundsFile = {
  id: 'test.rounds',
  mechanic: 'rounds',
  items: [
    {
      order: 'Fix #{issue} on {branch}.',
      options: [
        { id: 'main', label: 'A', fields: [{ label: 'Base', value: 'main' }], says: 'Not on main.' },
        {
          id: 'fit',
          label: 'B',
          fields: [{ label: 'Base', value: '{branch}' }],
          right: true,
          says: 'Lands on {branch}.',
        },
      ],
    },
    {
      order: 'Where do its changes go?',
      options: [
        { id: 'base', label: 'Base', says: 'Only where it started.' },
        { id: 'own', label: 'Its own', right: true, says: 'Its own branch.' },
      ],
    },
  ],
  text: { eyebrow: 'Board', title: 'Send', next: 'Next', done: 'Done', bridge: 'In the app: the details.' },
};

/** A card that answers from a list and records what it was asked and told. */
function scripted(picks: string[]) {
  const asks: ChoiceAsk[] = [];
  const messages: [string, string][] = [];
  return {
    asks,
    messages,
    card: {
      ask: async (a: ChoiceAsk) => {
        asks.push(a);
        return picks.shift() ?? '';
      },
      message: (text: string, tone: string) => void messages.push([text, tone]),
    },
  };
}

const fresh = (): RoundsState => ({ done: 0, wrong: 0, solved: false });

describe('rounds', () => {
  it('keeps a wrong setup tried with its reason, and moves on only from the right one', async () => {
    const s = scripted(['main', 'fit', 'next', 'base', 'own', 'next']);
    const state = fresh();
    expect(await playRounds(s.card, FILE, { issue: 3, branch: 'practice' }, state)).toBe(true);
    expect(state).toEqual({ done: 2, wrong: 2, solved: true });
    expect(s.messages.filter(([, t]) => t === 'bad').map(([m]) => m)).toEqual([
      'Not on main.',
      'Only where it started.',
    ]);
    // The re-ask after the wrong pick keeps it, dimmed; values are filled in the order and the fields.
    expect(s.asks[0]!.prompt).toBe('Fix #3 on practice.');
    expect(s.asks[1]!.options.find((o) => o.id === 'main')?.tried).toBe(true);
    expect(s.asks[1]!.options.find((o) => o.id === 'fit')?.fields).toEqual([
      { label: 'Base', value: 'practice' },
    ]);
    // The right pick's result waits for the player; the bridge comes with the last one.
    expect(s.asks[2]!.prompt).toBe('Lands on practice.');
    expect(s.asks[2]!.detail).toBeUndefined();
    expect(s.asks.at(-1)!.detail).toEqual(['In the app: the details.']);
    expect(s.asks.at(-1)!.options).toEqual([{ id: 'next', label: 'Done' }]);
  });

  it('plays a round’s take once as it opens, with the options held, and keeps an ordered round in order', async () => {
    const file: RoundsFile = {
      id: 'test.beats',
      mechanic: 'rounds',
      items: [
        {
          order: 'Which bar?',
          pattern: [
            { label: 'Chart', bars: [4, 4, 4] },
            { label: 'Take', bars: [4, 3, 4], play: true },
          ],
          ordered: true,
          options: [
            { id: 'bar1', label: 'Bar 1', says: 'Four beats.' },
            { id: 'bar2', label: 'Bar 2', right: true, says: 'Three beats.' },
          ],
        },
      ],
    };
    const s = scripted(['bar1', 'bar2', 'next']);
    const busy: boolean[] = [];
    const played: (readonly number[])[] = [];
    const card = { ...s.card, busy: (on: boolean) => void busy.push(on) };
    expect(await playRounds(card, file, {}, fresh(), async (b) => void played.push(b))).toBe(true);
    expect(played).toEqual([[4, 3, 4]]);
    expect(busy).toEqual([true, false]);
    expect(s.asks[0]!.ordered).toBe(true);
    expect(s.asks[0]!.pattern).toEqual([
      { label: 'Chart', bars: [4, 4, 4] },
      { label: 'Take', bars: [4, 3, 4] },
    ]);
  });

  it('stops when the card closes, and picks up at the order it stopped on', async () => {
    const state = fresh();
    expect(await playRounds(scripted(['fit', 'next', '']).card, FILE, {}, state)).toBe(false);
    expect(state).toMatchObject({ done: 1, solved: false });
    const again = scripted(['own', 'next']);
    expect(await playRounds(again.card, FILE, {}, state)).toBe(true);
    expect(again.asks[0]!.prompt).toBe('Where do its changes go?');
    expect(state.solved).toBe(true);
  });
});
