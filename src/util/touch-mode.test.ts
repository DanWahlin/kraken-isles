import { describe, expect, it, vi } from 'vitest';
import { onTap } from './touch-mode';

function button() {
  const target = new EventTarget();
  const fire = vi.fn();
  onTap(target as HTMLElement, fire);
  const send = (type: string, props: object) => target.dispatchEvent(Object.assign(new Event(type), props));
  return {
    fire,
    press: (pointerType: string) => send('pointerdown', { pointerType }),
    click: (detail: number) => send('click', { detail }),
  };
}

describe('onTap', () => {
  it('fires as a finger lands, and not again for the click it makes', () => {
    const b = button();
    b.press('touch');
    expect(b.fire).toHaveBeenCalledTimes(1);
    b.click(1);
    expect(b.fire).toHaveBeenCalledTimes(1);
  });
  it('fires for each press of a second finger, which makes no click', () => {
    const b = button();
    b.press('touch');
    b.press('touch');
    expect(b.fire).toHaveBeenCalledTimes(2);
  });
  it("fires on a mouse's click, and on a key's or a screen reader's even after a finger", () => {
    const b = button();
    b.press('mouse');
    expect(b.fire).not.toHaveBeenCalled();
    b.click(1);
    b.press('touch');
    b.click(0);
    expect(b.fire).toHaveBeenCalledTimes(3);
  });
});
