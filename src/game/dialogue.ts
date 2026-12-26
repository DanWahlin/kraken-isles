import type { IslesAudio } from '../audio';
import type { Hud, SubtitleLine } from './hud';

type LineHook = (line: SubtitleLine | null) => void;

/**
 * The longest a line's caption waits for its voice to load (a slow connection). Past it the caption
 * shows on its own for its usual time, and the voice is left out rather than starting late.
 */
export const VOICE_WAIT_MS = 4000;

/**
 * Plays a run of voiced lines with synced subtitles. The subtitle highlight runs on its own
 * timers from the manifest word timings, so it works before audio is unlocked (and in headless
 * shots). The voice plays alongside when audio is available: the run's lines load as it starts, and
 * each caption waits (up to VOICE_WAIT_MS) for its voice, so they start together. Interact skips to
 * the next line.
 */
export class Dialogue {
  active = false;
  private timers: number[] = [];
  private wake: (() => void) | null = null;
  private token = 0;
  /** A held line's last word ends then (performance.now() ms); a skip before it waits for it. */
  private holdUntil = 0;
  private skipped = false;
  /** The game's paused: the line on now ends, and no other starts. */
  private held = false;
  private release: (() => void) | null = null;

  constructor(
    private readonly hud: Hud,
    private readonly audio: IslesAudio | null,
    private readonly onLine: LineHook | null = null,
  ) {}

  /**
   * `onLine` hears each line as it starts (Wingman heads back to the shoulder on his last). `hold`: a
   * card opens after the run, so a skip waits for the last line's last word (the question it asks).
   */
  async play(ids: readonly string[], onLine?: (id: string) => void, hold = false): Promise<void> {
    const token = ++this.token;
    this.release?.();
    this.active = true;
    this.preload(ids);
    for (const id of ids) {
      if (token !== this.token) return;
      const line = this.hud.line(id);
      if (!line) continue;
      const voiced = await this.voiceFor(id, token);
      await this.resumed();
      if (token !== this.token) return;
      onLine?.(id);
      this.onLine?.(line);
      this.hud.showLine(id, -1);
      line.words.forEach((w, i) => {
        this.timers.push(window.setTimeout(() => this.hud.showSpoken(id, i), w.start * 1000));
      });
      if (voiced) void this.audio?.playVoice(id).catch(() => undefined);
      const last = hold && id === ids[ids.length - 1] ? (line.words[line.words.length - 1]?.end ?? 0) : 0;
      this.holdUntil = last > 0 ? performance.now() + last * 1000 : 0;
      this.skipped = false;
      await new Promise<void>((resolve) => {
        this.wake = resolve;
        this.timers.push(window.setTimeout(resolve, (line.duration + 0.55) * 1000));
        // A skip pressed before the last word moves on as that word ends.
        if (last > 0)
          this.timers.push(
            window.setTimeout(() => {
              if (this.skipped) resolve();
            }, last * 1000),
          );
      });
      this.holdUntil = 0;
      // A newer run took over (it owns the timers and the voice now): leave them to it.
      if (token !== this.token) return;
      this.clearTimers();
      this.onLine?.(null);
      this.audio?.stopVoice();
    }
    await this.resumed();
    if (token !== this.token) return;
    this.active = false;
    this.hud.hideSubtitle();
  }

  /** Starts loading lines that are coming up (a conversation's, an island's welcome). */
  preload(ids: readonly string[]): void {
    this.audio?.preloadVoice(ids.filter((id) => !this.hud.line(id)?.pending));
  }

  /** Waits for a line's voice (up to VOICE_WAIT_MS, or a press); true if it can play with its caption. */
  private async voiceFor(id: string, token: number): Promise<boolean> {
    const audio = this.audio;
    // A pending line has no voice yet: its caption shows at once.
    if (!audio || this.hud.line(id)?.pending) return false;
    if (audio.voiceReady(id)) return true;
    await new Promise<void>((resolve) => {
      this.wake = resolve;
      this.timers.push(window.setTimeout(resolve, VOICE_WAIT_MS));
      void audio.prepareVoice(id).then(() => resolve());
    });
    if (token === this.token) this.clearTimers();
    return audio.voiceReady(id);
  }

  /** Skips the current line (a held line, once its last word ends). */
  next(): void {
    if (this.holdUntil > performance.now()) {
      this.skipped = true;
      return;
    }
    this.wake?.();
  }

  /** Shows an unvoiced line with a reading-pace duration; interact skips it. */
  async say(speaker: string, text: string): Promise<void> {
    const token = ++this.token;
    this.release?.();
    this.active = true;
    await this.resumed();
    if (token !== this.token) return;
    const seconds = Math.min(9, 1.4 + text.split(/\s+/).length * 0.3);
    this.hud.showText(speaker, text, seconds + 1);
    await new Promise<void>((resolve) => {
      this.wake = resolve;
      this.timers.push(window.setTimeout(resolve, seconds * 1000));
    });
    if (token !== this.token) return;
    this.clearTimers();
    this.onLine?.(null);
    await this.resumed();
    if (token !== this.token) return;
    this.active = false;
    this.hud.hideSubtitle();
  }

  /** The pause menu: holds the talk after its current line, so no card opens over the menu. */
  hold(on: boolean): void {
    this.held = on;
    if (!on) this.release?.();
  }

  /** Waits out a pause (or a cancel, or a newer run: the caller checks its token). */
  private async resumed(): Promise<void> {
    if (!this.held) return;
    await new Promise<void>((resolve) => {
      this.release = () => {
        this.release = null;
        resolve();
      };
    });
  }

  cancel(): void {
    // The voice is shared (the opening's cabin talk uses it too), so only stop a line this started.
    const speaking = this.active;
    this.token++;
    this.holdUntil = 0;
    const wake = this.wake;
    this.clearTimers();
    wake?.();
    this.release?.();
    this.onLine?.(null);
    if (speaking) this.audio?.stopVoice();
    this.active = false;
    this.hud.hideSubtitle();
  }

  private clearTimers(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers = [];
    this.wake = null;
  }
}
