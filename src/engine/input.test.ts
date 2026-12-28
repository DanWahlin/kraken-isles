import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { stickAt, STICK_R } from '../game/touch-controls';
import { DEFAULT_SENSITIVITY, Input } from './input';

vi.mock('../game/touch-controls.css', () => ({}));

describe('the on-screen controls’ input', () => {
  let input: Input;
  beforeEach(() => {
    vi.stubGlobal('window', new EventTarget());
    input = new Input(new EventTarget() as unknown as HTMLElement);
  });
  afterEach(() => {
    input.dispose();
    vi.unstubAllGlobals();
  });

  it('walks by the stick, at its pace, until it’s let go', () => {
    Object.assign(input.stick, { x: 0.3, y: 0.4, run: false });
    expect(input.poll()).toMatchObject({ moveX: 0.3, moveY: 0.4, run: false, stirring: true });
    Object.assign(input.stick, { x: 0, y: 1, run: true });
    expect(input.poll()).toMatchObject({ moveY: 1, run: true });
    Object.assign(input.stick, { x: 0, y: 0, run: false });
    expect(input.poll()).toMatchObject({ moveX: 0, moveY: 0, run: false, stirring: false });
  });

  it('presses a button for one poll, and holds the captain still while input’s off', () => {
    input.press('interact');
    input.press('jump');
    input.stick.y = 1;
    input.enabled = false;
    // E still moves a conversation on; the hop and the stick wait.
    expect(input.poll()).toMatchObject({ interact: true, jump: false, moveY: 0 });
    expect(input.poll().interact).toBe(false);
  });

  it('turns by a drag at its own rate, times the look speed', () => {
    input.mouseSensitivity = DEFAULT_SENSITIVITY * 2;
    input.turn(10, -5, 0.01);
    const s = input.poll();
    expect(s.lookX).toBeCloseTo(0.2);
    expect(s.lookY).toBeCloseTo(-0.1);
    expect(input.poll().lookX).toBe(0);
  });
});

describe('the thumb stick', () => {
  const at = (dx: number, dy: number) => ({ ...stickAt(dx, dy, { x: 0, y: 0, run: false }) });

  it('rests under a still thumb, walks by how far it’s pushed, and runs past the ring', () => {
    expect(Math.hypot(at(4, -4).x, at(4, -4).y)).toBe(0);
    const half = at(0, -STICK_R / 2);
    expect(half.y).toBeGreaterThan(0.3);
    expect(half.y).toBeLessThan(0.6);
    expect(at(0, -STICK_R)).toMatchObject({ y: 1, run: false });
    const far = at(STICK_R * 3, 0);
    expect(far).toMatchObject({ run: true });
    expect(Math.hypot(far.x, far.y)).toBeCloseTo(1);
  });
});
