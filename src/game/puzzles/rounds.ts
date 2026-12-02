import type { PuzzleFile } from '../../course/pack';
import { fill, puzzleContent } from '../../course/puzzles';
import type { ChoiceAsk } from '../choice-card';
import type { HintTier, Puzzle } from './types';

/** One option in a round: its label, any labelled details, and what picking it shows. */
export interface RoundsOption {
  id: string;
  label: string;
  /** Labelled details drawn as a small card (a session's base branch, what's attached). */
  fields?: readonly { label: string; value: string }[];
  /** The one that fits. Every round has exactly one. */
  right?: boolean;
  /** What picking it shows: why it doesn't fit, or what the right one does. */
  says: string;
  /** The course section `says` follows (an anchor in the file's `chapter`). */
  section?: string;
}

/** One round: the order (or question), what it shows, and its options. */
export interface RoundsItem {
  order: string;
  /** Lines under the order (the values it names, or a pattern to compare). */
  detail?: readonly string[];
  /**
   * Rows of bars to compare, lined up by bar (a chart and a take: beats per bar). The row with
   * `play` is what the island plays as the round opens, so the round works with the sound on or off.
   */
  pattern?: readonly { label: string; bars: readonly number[]; play?: boolean }[];
  /** Keeps the options in the file's order (a tune's bars); otherwise they're shuffled. */
  ordered?: boolean;
  options: readonly RoundsOption[];
}

/**
 * A rounds puzzle (`"mechanic": "rounds"`): rounds on a choice card, each with one option that fits.
 * A wrong pick stays on the card, dimmed, with why it doesn't fit; the right one shows what it does,
 * and the player moves on when they've read it. Rook's dispatch board (which session is set up for
 * the order) and Lyra's re-take (which bar doesn't match, and the focused fix) are rounds. `text` has
 * `eyebrow`, `title`, `next`, `done`, `hint1`, `hint2` and `bridge` (where the same thing is in the
 * real tool, shown with the last round's result).
 */
export interface RoundsFile extends PuzzleFile {
  items: readonly RoundsItem[];
}

/** What rounds play on: a choice card (src/game/choice-card.ts). */
export interface RoundsCard {
  ask(a: ChoiceAsk): Promise<string>;
  message(text: string, tone: 'good' | 'bad' | 'info'): void;
  /** Holds the options while a round's pattern plays. */
  busy?(on: boolean): void;
}

export interface RoundsState {
  /** Rounds answered right. */
  done: number;
  /** Wrong picks, all rounds. */
  wrong: number;
  solved: boolean;
}

/**
 * Plays every round from the first one not yet done. Resolves true once each has been answered and
 * the last result read, false if the card was closed (the island went) on the way. `play` plays a
 * round's `pattern` row marked `play` (its first showing only), with the card's options held.
 */
export async function playRounds(
  card: RoundsCard,
  file: RoundsFile,
  values: Readonly<Record<string, string | number>>,
  state: RoundsState,
  play?: (beats: readonly number[]) => Promise<void>,
): Promise<boolean> {
  const t = (k: string) => fill(file.text?.[k] ?? '', values);
  const title = t('title');
  const total = file.items.length;
  for (let i = state.done; i < total; i++) {
    const item = file.items[i]!;
    const eyebrow = total > 1 ? `${t('eyebrow')} · ${i + 1}/${total}` : t('eyebrow');
    const tried = new Set<string>();
    let played = false;
    card.message('', 'info');
    for (;;) {
      const asked = card.ask({
        eyebrow,
        title,
        prompt: fill(item.order, values),
        detail: item.detail?.map((d) => fill(d, values)),
        pattern: item.pattern?.map((r) => ({ label: fill(r.label, values), bars: r.bars })),
        options: item.options.map((o) => ({
          id: o.id,
          label: fill(o.label, values),
          fields: o.fields?.map((f) => ({ label: fill(f.label, values), value: fill(f.value, values) })),
          tried: tried.has(o.id),
        })),
        ordered: item.ordered,
      });
      const beats = item.pattern?.find((r) => r.play)?.bars;
      if (beats && play && !played) {
        played = true;
        card.busy?.(true);
        await play(beats);
        card.busy?.(false);
      }
      const pick = await asked;
      if (!pick) return false;
      const o = item.options.find((x) => x.id === pick);
      if (!o) continue;
      if (o.right) {
        state.done = i + 1;
        card.message('', 'info');
        const last = i + 1 === total;
        const read = await card.ask({
          eyebrow,
          title,
          prompt: fill(o.says, values),
          detail: last && file.text?.bridge ? [t('bridge')] : undefined,
          options: [{ id: 'next', label: last ? t('done') : t('next') }],
        });
        if (!read) return false;
        break;
      }
      tried.add(o.id);
      state.wrong++;
      card.message(fill(o.says, values), 'bad');
    }
  }
  state.solved = true;
  return true;
}

/** A rounds puzzle's hint for a tier (the file's `hint1`, `hint2`), or null when it has none. */
export function roundsHint(file: RoundsFile, tier: HintTier): string | null {
  return file.text?.[tier === 1 ? 'hint1' : 'hint2'] ?? null;
}

/**
 * A rounds puzzle an island plays in a talk (its cue calls `run`): Wingman's hints are the file's
 * while its card is up. `state` outlives the puzzle when the island keeps it (a played round stays
 * played after a reload); `values` fills the file's `{names}`; `play` plays a round's pattern.
 */
export function createRoundsPuzzle(o: {
  id: string;
  /** The puzzle's file name in the pack (`puzzles/<name>.json`). */
  name: string;
  card: RoundsCard & { readonly open: boolean };
  state?: RoundsState;
  values?: () => Readonly<Record<string, string | number>>;
  play?: (beats: readonly number[]) => Promise<void>;
}): Puzzle & { run(): Promise<boolean> } {
  const state = o.state ?? { done: 0, wrong: 0, solved: false };
  let running = false;
  const file = () => puzzleContent<RoundsFile>(o.name);
  return {
    id: o.id,
    engaged: () => running && o.card.open,
    hint: (tier) => (running ? roundsHint(file(), tier) : null),
    hintKey: () => `${state.done}`,
    update: () => undefined,
    async run() {
      if (running || state.solved) return state.solved;
      running = true;
      try {
        return await playRounds(o.card, file(), o.values?.() ?? {}, state, o.play);
      } finally {
        running = false;
      }
    },
    debug: {
      state: () => ({ ...state, running }),
      solved: () => state.solved,
    },
    dispose: () => undefined,
  };
}
