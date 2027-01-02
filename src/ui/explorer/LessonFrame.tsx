import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { Explorer, StoryStep } from '../../learn/explorer';
import type { SeasonStep } from '../../learn/seasons';
import { usePadFocus } from '../hooks/pad-focus';
import { useStory, type Narration } from './transport';
import styles from './explorer.css?inline';

const modes = {
  cable: ['Watch', 'Measure', 'Explore', 'Solve', 'Try it', 'Prove it'],
  seasons: ['Watch', 'Explore', 'Try it', 'Prove it'],
} as const;
type Mode = (typeof modes)[keyof typeof modes][number];

export function Progress({ label, index, total }: { label: string; index: number; total: number }) {
  return (
    <div className="cx-progress">
      <small>{label}</small>
      <div aria-hidden="true">
        {Array.from({ length: total }, (_, i) => (
          <i key={i} data-current={i === index} />
        ))}
      </div>
    </div>
  );
}

function Caption({
  step,
  beat,
  reveal,
  preview,
}: {
  step: StoryStep | SeasonStep;
  beat: number;
  reveal: number;
  preview: boolean;
}) {
  const { say, cue } = step;
  const beats = 'beats' in step ? step.beats : undefined;
  const phrase = beats?.[beat - 1] ?? cue;
  const next =
    step.focus === 'measure' ? beats?.[beat] : step.focus === 'answer' && !reveal ? cue : undefined;
  const text = next && !preview ? say.slice(0, say.toLowerCase().indexOf(next.toLowerCase())) : say;
  const at = phrase ? text.toLowerCase().indexOf(phrase.toLowerCase()) : -1;
  if (!phrase || at < 0) return <p>{text}</p>;
  return (
    <p>
      {text.slice(0, at)}
      <mark className={(beats ? beat : reveal) > 0 ? 'cx-spoken' : ''}>
        {text.slice(at, at + phrase.length)}
      </mark>
      {text.slice(at + phrase.length)}
    </p>
  );
}

export interface PlayerProps<T extends Explorer> {
  lesson: T;
  narrate?: Narration;
  reduced?: boolean;
  volume?: number;
  initial?: number;
  close: () => void;
}

export function ChoiceCheck({
  player,
  item,
  answer,
  options,
  feedback,
  children,
}: {
  player: ReturnType<typeof useLesson>;
  item: { prompt: string; hint: string; explain: string };
  answer: string;
  options: readonly { key: string; label: string }[];
  feedback: (key: string, label: string) => string;
  children?: ReactNode;
}) {
  const [wrong, miss] = useState<{ key: string; label: string }>();
  const { solved, solve, finish, nextCheck, mode } = player;
  return (
    <>
      <h2>{item.prompt}</h2>
      {children}
      <div className="cx-options">
        {options.map(({ key, label }) => (
          <button
            key={key}
            disabled={solved}
            className={
              solved && key === answer ? 'cx-correct' : !solved && wrong?.key === key ? 'cx-wrong' : ''
            }
            onClick={() => {
              if (key === answer) solve(true);
              else miss({ key, label });
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <p role="status">
        {solved
          ? item.explain
          : wrong
            ? `${feedback(wrong.key, wrong.label)} ${item.hint}`
            : mode === 'Try it'
              ? item.hint
              : 'Predict first. Use the scene to decide.'}
      </p>
      {solved && (
        <button className="cx-gold" onClick={nextCheck}>
          {finish ? 'Explore again' : 'Next challenge →'}
        </button>
      )}
    </>
  );
}

export function useLesson<T extends StoryStep | SeasonStep>(
  {
    lesson,
    narrate,
    reduced = false,
    volume = 1,
    initial = 0,
    close,
  }: Omit<PlayerProps<Explorer>, 'lesson'> & {
    lesson: { model: Explorer['model']; title: string; steps: T[]; checks: readonly unknown[] };
  },
  reset: () => void,
) {
  const [mode, modeTo] = useState<Mode>('Watch');
  const [quiz, ask] = useState(0);
  const [solved, solve] = useState(false);
  const [motion, animate] = useState(!reduced && !matchMedia('(prefers-reduced-motion: reduce)').matches);
  const story = useStory(lesson.steps, narrate, volume, initial, () => changeMode('Explore'));

  const watch = mode === 'Watch';
  const testing = mode === 'Try it' || mode === 'Prove it';
  const guidedCount = Math.ceil(lesson.checks.length / 2);
  const finish = testing && quiz === lesson.checks.length - 1;
  function nextCheck() {
    if (finish) return changeMode('Explore');
    if (quiz + 1 === guidedCount) return changeMode('Prove it');
    solve(false);
    ask(quiz + 1);
  }
  function changeMode(to: Mode) {
    story.pause();
    solve(false);
    reset();
    modeTo(to);
    if (to === 'Try it' || to === 'Prove it') ask(to === 'Try it' ? 0 : guidedCount);
  }
  function jump(i: number, auto = false) {
    reset();
    story.next(i, auto);
  }
  const last = story.index === lesson.steps.length - 1;
  const advance = () => (last ? changeMode('Explore') : jump(story.index + 1, story.playing || story.ended));

  return {
    lesson,
    narrate,
    reduced,
    volume,
    close,
    mode,
    watch,
    testing,
    quiz,
    finish,
    solved,
    solve,
    nextCheck,
    changeMode,
    jump,
    last,
    advance,
    motion,
    animate,
    story,
  };
}

export function LessonFrame({
  player,
  scene,
  children,
  analog,
  beforePlay,
}: {
  player: ReturnType<typeof useLesson>;
  scene: ReactNode;
  children: ReactNode;
  analog: (pad: Gamepad, seconds: number) => void;
  beforePlay?: () => void;
}) {
  const {
    lesson,
    close,
    mode,
    watch,
    story,
    changeMode,
    jump,
    advance,
    last,
    narrate,
    volume,
    motion,
    animate,
    reduced,
  } = player;
  const { step, beat } = story;
  const dialog = useRef<HTMLDialogElement>(null);
  const closeRef = useRef(close);
  closeRef.current = close;

  usePadFocus(dialog, close, false, analog);
  useLayoutEffect(() => {
    const el = dialog.current!;
    const prior = document.activeElement;
    el.showModal();
    // A correct answer disables its focused button. Keep Esc and game hotkeys inside the dialog.
    const isolate = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeRef.current();
      } else if (!el.contains(event.target as Node)) event.stopPropagation();
    };
    window.addEventListener('keydown', isolate, true);
    return () => {
      window.removeEventListener('keydown', isolate, true);
      el.close();
      if (prior instanceof HTMLElement && prior.isConnected) prior.focus();
    };
  }, []);

  return createPortal(
    <dialog
      className="cx"
      ref={dialog}
      aria-label={lesson.title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <style>{styles}</style>
      <header>
        <div>
          <small>Concept Explorer</small>
          <h1>{lesson.title}</h1>
        </div>
        <button aria-label="Close explorer" onClick={close}>
          ×
        </button>
      </header>
      <nav aria-label="Learning modes">
        {modes[lesson.model].map((name, i) => (
          <button
            key={name}
            aria-pressed={mode === name}
            onClick={() => {
              if (name !== mode) changeMode(name);
            }}
          >
            <span>0{i + 1}</span>
            {name}
          </button>
        ))}
      </nav>
      <div className="cx-body">
        <div className="cx-left">{scene}</div>
        <section>
          {watch ? (
            <>
              <div className="cx-scroll">
                <Progress
                  label={`Story · ${story.index + 1} of ${lesson.steps.length}`}
                  index={story.index}
                  total={lesson.steps.length}
                />
                <h2>{step.title}</h2>
                <Caption
                  step={step}
                  beat={beat}
                  reveal={story.reveal}
                  preview={!story.length && !story.playing}
                />

                {children}
                {story.ended && step.hold && (
                  <button className="cx-gold" onClick={advance}>
                    {last ? 'Explore →' : 'Continue story →'}
                  </button>
                )}
                {story.error && <p role="status">{story.error}</p>}
                {story.waiting && <p role="status">Preparing narration…</p>}
              </div>
              <div className="cx-transport">
                <input
                  type="range"
                  aria-label="Step position"
                  min="0"
                  max="100"
                  value={Math.round(100 * story.progress)}
                  disabled={!story.length}
                  onChange={(e) => story.scrub(Number(e.target.value) / 100)}
                />
                <div>
                  <button
                    disabled={!story.index}
                    aria-label="Previous step"
                    onClick={() => jump(story.index - 1, story.playing)}
                  >
                    ‹
                  </button>
                  <button
                    className="cx-gold"
                    onClick={() => {
                      beforePlay?.();
                      story.toggle();
                    }}
                  >
                    {story.playing
                      ? 'Pause'
                      : story.ended
                        ? 'Replay'
                        : story.time
                          ? 'Resume'
                          : narrate
                            ? '▶ Play story'
                            : '▶ Play captions'}
                  </button>
                  <button aria-label="Next step" onClick={advance}>
                    ›
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="cx-scroll">{children}</div>
          )}
        </section>
      </div>
      <footer>
        {watch ? (
          <select
            aria-label="Story step"
            value={story.index}
            onChange={(e) => jump(Number(e.target.value), story.playing)}
          >
            {lesson.steps.map((s, i) => (
              <option key={i} value={i}>
                {i + 1}. {s.title}
              </option>
            ))}
          </select>
        ) : (
          <button
            onClick={() => {
              changeMode('Watch');
              jump(0, true);
            }}
          >
            Show me again
          </button>
        )}
        {watch && (
          <button aria-label="Replay step" onClick={() => jump(story.index, true)}>
            ↺
          </button>
        )}
        {watch && (
          <select
            aria-label="Playback speed"
            value={story.speed}
            onChange={(e) => story.rate(Number(e.target.value))}
          >
            {[0.75, 1, 1.25, 1.5].map((value) => (
              <option key={value} value={value}>
                {value}×
              </option>
            ))}
          </select>
        )}
        {watch && narrate && (
          <button
            disabled={!volume}
            aria-pressed={!story.muted && !!volume}
            onClick={() => story.mute(!story.muted)}
          >
            {story.muted || !volume ? 'Muted' : 'Voice on'}
          </button>
        )}
        <button aria-pressed={motion} disabled={reduced} onClick={() => animate(!motion)}>
          {motion ? 'Motion on' : 'Still steps'}
        </button>
      </footer>
    </dialog>,
    document.body,
  );
}
