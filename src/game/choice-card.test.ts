import { describe, expect, it } from 'vitest';
import { createChoiceCard } from './choice-card';

describe('createChoiceCard', () => {
  it('waits only while an ask is open, not while a pick message shows', async () => {
    const card = createChoiceCard({ blocked: () => false, reduced: () => false });
    expect(card.waiting).toBe(false);
    const picked = card.ask({ eyebrow: 'E', title: 'T', prompt: 'P', options: [{ id: 'a', label: 'A' }] });
    expect(card.waiting).toBe(true);
    card.choose('a');
    await expect(picked).resolves.toBe('a');
    card.message('Right.', 'good');
    expect(card.open).toBe(true);
    expect(card.waiting).toBe(false);
    card.choose('a');
    void card.ask({ eyebrow: 'E', title: 'T', prompt: 'P', options: [{ id: 'a', label: 'A' }] });
    card.close();
    expect(card.waiting).toBe(false);
  });

  it('holds the modal on while an ask waits, and lets it go on a pick or a close', async () => {
    const modal: boolean[] = [];
    const card = createChoiceCard({
      blocked: () => false,
      reduced: () => false,
      modal: (on) => void modal.push(on),
    });
    const ask = () => card.ask({ eyebrow: 'E', title: 'T', prompt: 'P', options: [{ id: 'a', label: 'A' }] });
    const picked = ask();
    expect(modal).toEqual([true]);
    card.choose('a');
    await picked;
    expect(modal).toEqual([true, false]);
    const closed = ask();
    card.close();
    await expect(closed).resolves.toBe('');
    expect(modal).toEqual([true, false, true, false]);
    expect(card.debugView()).toMatchObject({ open: false, waiting: false });
  });
});
