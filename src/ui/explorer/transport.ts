import { useEffect, useRef, useState } from 'react';
import { cueIndex, type NarratedStep } from '../../learn/explorer';
import { readingTime } from '../../audio/voice/reading';
import type { VoiceWordTiming } from '../../audio/voice/player';

export type Narration = (
  index: number,
  step: NarratedStep,
) => Promise<{ url: string; words: readonly VoiceWordTiming[] }>;

/** Drive every visual cue from the recording, not a second clock that drifts during buffering. */
export function useStory<T extends NarratedStep & { beats?: string[] }>(
  steps: T[],
  narrate: Narration | undefined,
  volume: number,
  initial: number,
  finished: () => void,
) {
  const [index, select] = useState(initial);
  const [playing, play] = useState(false);
  const [restart, replay] = useState(0);
  const [speed, rate] = useState(1);
  const [muted, mute] = useState(false);
  const [time, seek] = useState(0);
  const [length, duration] = useState(0);
  const [cue, mark] = useState(0);
  const [beats, setBeats] = useState<number[]>([]);
  const [waiting, wait] = useState(false);
  const [error, fail] = useState('');
  const audio = useRef<HTMLAudioElement | null>(null);
  const mix = useRef({ volume, speed, muted });
  const clock = useRef(0);
  const step = steps[index];
  const done = useRef(finished);
  done.current = finished;
  const next = (to: number, auto = false) => {
    audio.current?.pause();
    clock.current = 0;
    seek(0);
    duration(0);
    mark(0);
    setBeats([]);
    fail('');
    select(to);
    replay((n) => n + 1);
    play(auto);
  };
  useEffect(() => {
    mix.current = { volume, speed, muted };
    if (audio.current) {
      audio.current.volume = muted ? 0 : volume;
      audio.current.playbackRate = speed;
    }
  }, [muted, volume, speed]);
  useEffect(() => {
    if (!playing) return;
    let cancelled = false,
      frame = 0;
    const player = new Audio();
    audio.current = player;
    const hide = () => {
      if (document.hidden) play(false);
    };
    document.addEventListener('visibilitychange', hide);
    let previous = -1;
    function update(t: number) {
      clock.current = t;
      if (Math.abs(previous - t) >= 0.033) {
        seek(t);
        previous = t;
      }
    }
    function end() {
      if (cancelled) return;
      play(false);
      if (step.hold || index === steps.length - 1) {
        seek(clock.current);
        if (!step.hold) done.current();
      } else next(index + 1, true);
    }
    async function start() {
      const fallback = readingTime(step.say);
      function schedule(total: number, words?: readonly VoiceWordTiming[]) {
        const count = step.say.trim().split(/\s+/).length;
        const start = (phrase?: string) => {
          const index = cueIndex(step, phrase);
          return words?.[index]?.start ?? (total * index) / count;
        };
        duration(total);
        mark(start(step.cue));
        setBeats(step.beats?.map(start) ?? []);
        wait(false);
      }
      wait(true);
      try {
        if (!narrate) return captions();
        const clip = await narrate(index, step);
        if (cancelled) return;
        player.src = clip.url;
        player.volume = mix.current.muted ? 0 : mix.current.volume;
        player.playbackRate = mix.current.speed;
        player.currentTime = clock.current;
        player.onended = () => {
          update(Number.isFinite(player.duration) ? player.duration : fallback);
          end();
        };
        await player.play();
        if (cancelled) return;
        const total = Number.isFinite(player.duration) ? player.duration : fallback;
        schedule(total, clip.words);
        const sync = () => {
          if (cancelled || player.ended) return;
          update(player.currentTime);
          frame = requestAnimationFrame(sync);
        };
        player.onerror = () => {
          fail('Audio stopped. Replay this step or read its caption.');
          play(false);
        };
        sync();
      } catch (error) {
        if (cancelled) return;
        console.warn('Concept Explorer narration unavailable', error);
        fail('Narration unavailable. Playing with captions.');
        captions();
      }
      function captions() {
        schedule(fallback);
        let previousTime = performance.now();
        const tick = (now: number) => {
          if (cancelled) return;
          const t = Math.min(
            fallback,
            clock.current + (Math.max(0, now - previousTime) * mix.current.speed) / 1000,
          );
          previousTime = now;
          update(t);
          if (t >= fallback) end();
          else frame = requestAnimationFrame(tick);
        };
        frame = requestAnimationFrame(tick);
      }
    }
    void start();
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', hide);
      cancelAnimationFrame(frame);
      player.onended = null;
      player.onerror = null;
      player.pause();
      player.removeAttribute('src');
      player.load();
      audio.current = null;
    };
  }, [index, step, narrate, playing, restart]);
  const ended = length > 0 && time >= length - 0.01;
  let beat = !length && !playing ? (step.beats?.length ?? 0) : 0;
  while (beat < beats.length && beats[beat] <= time) beat++;
  return {
    index,
    restart,
    step,
    playing,
    waiting: waiting && playing,
    speed,
    rate,
    muted,
    mute,
    time,
    length,
    error,
    ended,
    beat,
    beatElapsed: length && beat ? time - beats[beat - 1] : Infinity,
    cueProgress: length ? Math.max(0, Math.min(1, (time - cue) / Math.max(0.001, length - cue))) : 0,
    progress: length ? Math.min(1, time / length) : 0,
    reveal: length
      ? Math.min(1, Math.max(0, (time - cue) / Math.max(0.1, Math.min(1.5, length - cue))))
      : playing
        ? 0
        : 1,
    pause: () => play(false),
    toggle: () => {
      if (ended) next(index, true);
      else play(!playing);
    },
    next,
    scrub: (fraction: number) => {
      if (!length) return;
      const at = fraction * length;
      if (audio.current) audio.current.currentTime = at;
      clock.current = at;
      seek(at);
      play(false);
    },
  };
}
