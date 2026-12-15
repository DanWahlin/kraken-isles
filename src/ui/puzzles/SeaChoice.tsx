import { useEffect, useRef, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import { PadEdges, standardPad } from '../../game/puzzles/pad-edges';
import { Bold } from '../components/Bold';
import { Rich } from '../components/Rich';
import { inlinePlain } from '../../learn/inline-markup';
import { isTyping } from '../typing';
import './sea-choice.css';

/** A line without its `**bold**` and `code` marks (for screen readers). */
const plain = inlinePlain;

/** One choice on the card. `tried` marks a wrong pick already made (it stays, dimmed). */
export interface SeaChoiceOption {
  id: string;
  label: string;
  /** A second, smaller line (the course's own words for a mode, say). */
  sub?: string;
  /** Labelled values drawn as a small card (a session's details, a log line), `code` and `**bold**` kept. */
  fields?: readonly { label: string; value: string }[];
  tried?: boolean;
}

/** A row of bars to compare (Lyra's chart, her take): each bar is its count of beats. */
export interface SeaChoicePatternRow {
  label: string;
  bars: readonly number[];
}

/** A bar read aloud: its number and its beats (the dots are hidden from screen readers). */
const beatsText = (i: number, n: number) => `bar ${i + 1}, ${n} beat${n === 1 ? '' : 's'}`;

/**
 * What the at-sea choice card shows (P1.2 The Three Helms): Rhea's order cards, the next heading at
 * an Interactive mark, and the Plan review's options. It sits beside the session panel and never
 * covers the sea ahead.
 */
export interface SeaChoiceView {
  open: boolean;
  eyebrow: string;
  title: string;
  /** A line under the title (where a circuit's station is in the app), `**bold**` for the app's names. */
  sub?: string;
  /** The order or question. */
  prompt: string;
  /** Lines listed under the prompt (the plan under review). */
  detail: readonly string[];
  /** Rows of bars to compare, lined up by bar. */
  pattern?: readonly SeaChoicePatternRow[];
  options: readonly SeaChoiceOption[];
  message: { text: string; tone: 'good' | 'bad' | 'info' } | null;
  /** The option the gamepad's on. */
  focus: number;
  /** Rhea's talking: the buttons wait. */
  busy: boolean;
  /** The game's reduced-motion setting: the card doesn't rise in. */
  reduced: boolean;
}

export interface SeaChoiceStore {
  get(): SeaChoiceView;
  subscribe(fn: () => void): () => void;
  choose(id: string): void;
  setFocus(i: number): void;
  /** A learning overlay (the Logbook, the fork form) is up: it has the keys and the pad. */
  blocked(): boolean;
}

function SeaChoice({ store }: { store: SeaChoiceStore }) {
  const v = useSyncExternalStore(store.subscribe, store.get);
  const pad = useRef(new PadEdges());
  const said = useRef<HTMLParagraphElement>(null);
  // A short screen scrolls the card: a new message (why a pick doesn't fit) scrolls into view.
  useEffect(() => {
    if (v.message?.text) said.current?.scrollIntoView({ block: 'nearest' });
  }, [v.message?.text]);
  // Number keys pick an option (the walker's keys stay with the ship, which the crew has).
  useEffect(() => {
    if (!v.open) return;
    const key = (e: KeyboardEvent) => {
      // A digit typed in the fork form (or pressed in the Logbook) isn't a pick.
      if (isTyping(e) || store.blocked()) return;
      const n = /^Digit\d$/.test(e.code) ? Number(e.code.slice(5)) : Number(e.key);
      const s = store.get();
      if (n >= 1 && n <= s.options.length) {
        e.preventDefault();
        e.stopImmediatePropagation();
        if (!e.repeat && !s.busy) store.choose(s.options[n - 1]!.id);
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [v.open, store]);
  // The gamepad: the d-pad moves between options and A picks one.
  useEffect(() => {
    if (!v.open) return;
    let raf = 0;
    // The press that opened the card mustn't also pick: the first look only notes what's held.
    const edges = pad.current;
    edges.arm();
    const tick = () => {
      raf = requestAnimationFrame(tick);
      const gp = standardPad();
      if (!gp || !edges.look(gp, store.blocked())) return;
      const edge = (i: number) => edges.edge(gp, i);
      const s = store.get();
      const n = s.options.length;
      if (edge(13) || edge(15)) store.setFocus((s.focus + 1) % n);
      if (edge(12) || edge(14)) store.setFocus((s.focus + n - 1) % n);
      if (edge(0) && !s.busy) store.choose(s.options[s.focus]!.id);
    };
    tick();
    return () => cancelAnimationFrame(raf);
  }, [v.open, store]);
  useEffect(() => {
    document.body.classList.toggle('ci-sc-open', v.open);
    return () => document.body.classList.remove('ci-sc-open');
  }, [v.open]);
  if (!v.open) return null;
  return (
    <div className={`ci-sc${v.reduced ? ' is-reduced' : ''}`} role="dialog" aria-label={v.title}>
      <section className="ci-sc-panel">
        <header className="ci-sc-head">
          <p className="ci-sc-eyebrow">{v.eyebrow}</p>
          <h2>{v.title}</h2>
          {v.sub ? (
            <p className="ci-sc-sub">
              <Bold text={v.sub} />
            </p>
          ) : null}
        </header>
        {v.prompt ? (
          <p className="ci-sc-prompt">
            <Rich text={v.prompt} />
          </p>
        ) : null}
        {v.detail.length ? (
          <ol className="ci-sc-detail" aria-live="polite">
            {v.detail.map((line) => (
              <li key={line}>
                <Rich text={line} />
              </li>
            ))}
          </ol>
        ) : null}
        {v.pattern?.length ? (
          <table className="ci-sc-pattern">
            <tbody>
              {v.pattern.map((r) => (
                <tr key={r.label}>
                  <th scope="row">{r.label}</th>
                  {r.bars.map((n, i) => (
                    <td key={i}>
                      <small aria-hidden="true">{i + 1}</small>
                      <span aria-hidden="true">{'●'.repeat(n)}</span>
                      <span className="ci-sc-sr">{beatsText(i, n)}</span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        ) : null}
        <ol className="ci-sc-options">
          {v.options.map((o, i) => (
            <li key={o.id}>
              <button
                type="button"
                className={`${i === v.focus ? 'is-focus' : ''}${o.tried ? ' is-tried' : ''}`}
                disabled={v.busy}
                data-choice={o.id}
                aria-label={plain(
                  `${o.label}${o.sub ? `: ${o.sub}` : ''}${(o.fields ?? []).map((f) => `, ${f.label} ${f.value}`).join('')}${o.tried ? ' (tried)' : ''}`,
                )}
                onClick={() => store.choose(o.id)}
                onFocus={() => store.setFocus(i)}
              >
                <kbd aria-hidden="true">{i + 1}</kbd>
                <span className="ci-sc-text">
                  <b>
                    <Rich text={o.label} />
                  </b>
                  {o.sub ? <small>{o.sub}</small> : null}
                  {o.fields?.length ? (
                    <dl className="ci-sc-fields">
                      {o.fields.map((f) => (
                        <div key={f.label}>
                          <dt>{f.label}</dt>
                          <dd>
                            <Rich text={f.value} />
                          </dd>
                        </div>
                      ))}
                    </dl>
                  ) : null}
                </span>
              </button>
            </li>
          ))}
        </ol>
        <p ref={said} className={`ci-sc-message is-${v.message?.tone ?? 'info'}`}>
          <Rich text={v.message?.text ?? ''} />
        </p>
        {v.options.length ? (
          <p className="ci-sc-help" aria-hidden="true">
            Press <kbd>1</kbd>
            {v.options.length > 1 ? (
              <>
                –<kbd>{v.options.length}</kbd>
              </>
            ) : null}{' '}
            or tap a choice
          </p>
        ) : null}
        <div className="ci-sc-live" role="status" aria-live="polite">
          {plain(v.message?.text ?? v.prompt)}
        </div>
      </section>
    </div>
  );
}

export function mountSeaChoice(store: SeaChoiceStore): () => void {
  const el = document.createElement('div');
  el.className = 'ci-sc-root';
  document.body.appendChild(el);
  const root = createRoot(el);
  root.render(<SeaChoice store={store} />);
  return () => {
    root.unmount();
    el.remove();
  };
}
