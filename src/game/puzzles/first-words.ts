import { Vector3 } from 'three/webgpu';
import type { TerminalLine } from '../hud';
import type { ScriptStep } from '../script';
import type { HintTier, Puzzle, PuzzleHost, PuzzleTerminal } from './types';
import { sleep } from '../../util/math';
import type { PuzzleFile } from '../../course/pack';
import { fill, lineOf, puzzleContent, puzzleQuest, puzzleSteps, textOf } from '../../course/puzzles';
import { storyHolds } from '../story';

const FIRST_WORDS_ID = 'first-words';
type Pipe = 'tube' | 'hatch';

/** What the puzzle needs from the brigantine: its group and the two rail fittings. */
export interface FirstWordsShip {
  readonly group: { localToWorld(v: Vector3): Vector3; updateMatrixWorld(force?: boolean): void };
  readonly pipes: {
    readonly tube: { x: number; y: number; z: number };
    readonly hatch: { x: number; y: number; z: number };
    setHint(which: Pipe | null): void;
    play(which: Pipe): void;
  };
}

/** A readout: its title and lines (`{prompt}` is the prompt). */
interface Readout {
  title: string;
  lines: readonly TerminalLine[];
}

/**
 * A job Juno gives before the course's first prompt (a command to run, say), so the right fitting
 * isn't always the same one. `lines` are its voiced lines (`ok`, `wrong`); a pack without voice
 * gives `text` (the same keys) instead.
 */
interface FirstWordsJob {
  id: string;
  /** What you send (`{prompt}` style: shown in the orders readout and filled into the readouts). */
  send: string;
  right: Pipe;
  ok: Readout;
  wrong: Readout;
  lines?: { ok?: string; wrong?: string };
  text?: { ok?: string; wrong?: string };
}

/** `puzzles/first-words.json`: choose the right tool for each of Juno's jobs, then the course's first prompt. */
interface FirstWordsFile extends PuzzleFile {
  /** Jobs sent before the prompt, in order. */
  before?: readonly FirstWordsJob[];
  /** The quiz the choice answers. */
  quiz: string;
  /** The ship's two fittings: their label, the quiz option each one picks, and which is right. */
  tools: Readonly<Record<Pipe, { label: string; option: string; right?: boolean }>>;
  prompt: string;
  /** What the wrong fitting prints, and the crew's reply through the right one. */
  hatch: Readout;
  reply: Readout;
  /** Juno's lines once the crew answers: the expected output, the page, then on. */
  scripts: { reply: readonly ScriptStep[] };
}
const content = () => puzzleContent<FirstWordsFile>('first-words');
const T = (key: string) => textOf(content(), key);
const readout = (r: Readout, prompt = content().prompt): readonly TerminalLine[] =>
  r.lines.map((l) => ({ ...l, text: fill(l.text, { prompt }) }));
const jobs = (): readonly FirstWordsJob[] => content().before ?? [];

/**
 * First Words (POC §4.4), choose the tool: two fittings on the ship's rail, the brass speaking
 * tube (to the crew) and the iron hatch (to the engine room). Juno's jobs come first (`before`: a
 * command, whose fitting is the hatch), each sent through the fitting that carries it; then the
 * course's first prompt, whose fitting answers the course's quiz. A wrong fitting prints what the pack
 * says; the right one runs it, and for the prompt Juno reads back the expected output
 * (`puzzles/first-words.json`). The orders show by the rail until the last one's sent.
 */
export function createFirstWords(host: PuzzleHost, ship: FirstWordsShip, docked: () => boolean): Puzzle {
  const tube = new Vector3();
  const hatch = new Vector3();
  let running = false;
  let hinted: Pipe | null = null;
  let lines: readonly TerminalLine[] | null = null;
  let title = '';
  let wasActive = false;
  /** Seconds the crew's reply has stayed up since the quest finished (it clears after a minute). */
  let replyAge = 0;
  /** Juno's jobs sent through the right fitting (the prompt's turn once it's `jobs().length`). */
  let job = 0;

  const quest = puzzleQuest('first-words');
  const { pipes } = puzzleSteps('first-words');
  const active = () => host.quests()[quest] === pipes;
  const locate = () => {
    ship.group.updateMatrixWorld();
    ship.group.localToWorld(tube.set(ship.pipes.tube.x, ship.pipes.tube.y, ship.pipes.tube.z));
    ship.group.localToWorld(hatch.set(ship.pipes.hatch.x, ship.pipes.hatch.y, ship.pipes.hatch.z));
  };
  locate();

  const setHint = (which: Pipe | null) => {
    hinted = which;
    ship.pipes.setHint(which);
  };
  const canUse = () => host.canAct() && active() && docked() && !running;

  const at = (v: Vector3, id: Pipe, label: string) =>
    host.interactions.add({
      id: `pipe:${id}`,
      label: () => label,
      get x() {
        return v.x;
      },
      // The fittings sit at chest height; the prompt checks feet height within 3 m.
      get y() {
        return v.y - 1;
      },
      get z() {
        return v.z;
      },
      // From the pier edge to the rail fittings is ~2.2 m (the hull lies off the fender piles).
      radius: 2.6,
      enabled: canUse,
      onInteract: () => void speak(id),
    });
  at(tube, 'tube', content().tools.tube.label);
  at(hatch, 'hatch', content().tools.hatch.label);

  /** Juno's line for a job's outcome: voiced when the pack has it, else its text. */
  const jobBeat = (j: FirstWordsJob, k: 'ok' | 'wrong') => {
    const id = j.lines?.[k];
    const text = j.text?.[k];
    return host.beat(id ? [{ say: id }] : text ? [{ text, speaker: 'Juno' }] : [], 'Juno');
  };

  async function sendJob(j: FirstWordsJob, which: Pipe): Promise<void> {
    ship.pipes.play(which);
    const right = which === j.right;
    host.audio?.sfx.oneShot(
      which === 'hatch' ? 'hatch_clank' : 'tube_voice',
      which === 'hatch' ? hatch : tube,
      0.9,
    );
    await sleep(right ? 900 : 700);
    const r = right ? j.ok : j.wrong;
    title = r.title;
    lines = readout(r, j.send);
    if (right) {
      job++;
      setHint(null);
      host.audio?.sfx.oneShot('chime_solve', undefined, 0.5);
    }
    await jobBeat(j, right ? 'ok' : 'wrong');
    // Done with that one: the orders come back with the next one marked.
    if (right) lines = null;
  }

  async function speak(which: Pipe): Promise<void> {
    if (running) return;
    running = true;
    const c = content();
    const j = jobs()[job];
    if (j) {
      await sendJob(j, which);
      running = false;
      return;
    }
    const g = host.learn?.answerInWorld(c.quiz, { type: 'scenario', option: c.tools[which].option });
    ship.pipes.play(which);
    if (!c.tools[which].right) {
      host.audio?.sfx.oneShot('hatch_clank', hatch, 0.9);
      title = c.hatch.title;
      lines = readout(c.hatch);
      await sleep(900);
      await host.beat([{ say: lineOf(c, g && !g.correct ? 'hatchWrong' : 'hatch') }], 'Juno');
      running = false;
      return;
    }
    setHint(null);
    host.audio?.sfx.oneShot('tube_voice', tube, 0.9);
    await sleep(1300);
    title = c.reply.title;
    lines = readout(c.reply);
    host.audio?.sfx.oneShot('chime_solve', undefined, 0.7);
    const ok = await host.beat(c.scripts.reply, 'Juno');
    running = false;
    if (!ok) host.hud.toast(T('finishWithJuno'), 3.5);
  }

  /** Juno's orders by the rail: each job and then the prompt, the next one marked. */
  const orders = (): PuzzleTerminal => {
    const list = [...jobs().map((j) => j.send), content().prompt];
    return {
      title: T('orders'),
      lines: list.map((text, i) => ({
        text: `${i < job ? '✓' : i === job ? '▸' : '·'} ${text}`,
        tone: i < job ? 'ok' : i === job ? 'cmd' : undefined,
      })),
    };
  };

  const near = (r = 6) => {
    const p = host.player;
    return Math.hypot(p.x - tube.x, p.z - tube.z) < r;
  };

  return {
    id: FIRST_WORDS_ID,
    engaged: () => active() && near(),
    hintKey: () => `${job}:${hinted ?? '-'}`,
    hint(tier: HintTier) {
      if (!active()) return null;
      const j = jobs()[job];
      const right: Pipe = j?.right ?? 'tube';
      const k = j ? 'job.' : '';
      if (tier === 1) return T(`${k}hint1`);
      if (tier === 2) {
        setHint(right);
        return T(`${k}hint2`);
      }
      if (running || !docked()) return null;
      void speak(right);
      return T(`${k}hint3`);
    },
    update(dt: number) {
      locate();
      const on = active();
      if (on !== wasActive) {
        wasActive = on;
        if (!on) setHint(null);
        if (!on && host.quests()[quest] !== 'done') lines = null;
      }
      // The reply lingers a minute by the tube, but not over the christening once the Trial's passed.
      if (lines && host.quests()[quest] === 'done') {
        replyAge += dt;
        if (replyAge > 60 || storyHolds('anchorage', 'sealed', host.quests())) lines = null;
      }
    },
    terminal(): PuzzleTerminal | null {
      const q = host.quests()[quest];
      if (!near(5) || (q !== pipes && q !== 'done')) return null;
      if (lines) return { title, lines };
      return q === pipes && jobs().length ? orders() : null;
    },
    debug: {
      state: () => ({
        quest: host.quests()[quest] ?? null,
        running,
        job,
        right: jobs()[job]?.right ?? 'tube',
        hinted,
        title,
        lines: lines?.length ?? 0,
      }),
      speak: (which: Pipe) => speak(which),
      /** Where to stand on the pier to face each fitting, so tests can press E like a player. */
      spots: () => {
        locate();
        return {
          tube: { x: tube.x, y: tube.y, z: tube.z },
          hatch: { x: hatch.x, y: hatch.y, z: hatch.z },
        };
      },
    },
    dispose() {
      host.interactions.remove('pipe:tube');
      host.interactions.remove('pipe:hatch');
    },
  };
}

/** Strips the markdown the quiz card uses (`code`, **bold**) for a subtitle line. */
