import { describe, expect, it, vi } from 'vitest';
import { createChest } from './chest';

// The glow's canvas: a stand-in context is enough (nothing draws in a test).
const ctx = new Proxy({}, { get: () => () => ({ addColorStop: () => undefined }) });
vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0, getContext: () => ctx }) });

describe('createChest', () => {
  it('still opens when a frame steps back in time (the first frame after a hidden tab)', async () => {
    const chest = createChest();
    let opened = false;
    void chest.open().then(() => (opened = true));
    chest.update(-0.01, 0);
    for (let i = 0; i < 20; i++) chest.update(0.05, i * 0.05);
    await Promise.resolve();
    expect(opened).toBe(true);
    chest.dispose();
  });
});
