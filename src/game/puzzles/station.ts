import { islandQuestList } from '../../course/active';
import { challengeId, challengeQuiz, checkChallenge, STATIONS } from '../../course/challenges';
import type { IslandId } from '../../islands/registry';
import { QUIZZES } from '../../learn/content/index';
import { orderSeed } from '../../learn/option-order';
import type { StationControl } from '../../learn/store';
import type { Puzzle, PuzzleHost } from './types';
import type { CameraShot } from '../follow-camera';
import type { IslandContentHost } from '../island-code';
import type { CircuitStage } from './circuit/puzzle';

/** How a station shows a solve: `restore` on a load (no reward beat), `snap` also with reduced motion. */
export interface StationSolve {
  restore: boolean;
  snap: boolean;
  /** The dial's answer position, or -1. */
  position: number;
}

export interface StationAdapter {
  spot: { x: number; y: number; z: number };
  /** The held camera shot while the card is open (skipped with reduced motion). */
  shot?: CameraShot | (() => CameraShot);
  open?(): void;
  turn?(index: number): void;
  /**
   * A wrong answer's response in the world. Returns its undo, which runs after a beat, before the
   * next answer, and when the card closes.
   */
  fail?(reduced: boolean): (() => void) | void;
  solve(at: StationSolve): void;
  close?(solved: boolean): void;
}

type StationHost = Pick<
  PuzzleHost,
  'learn' | 'audio' | 'interactions' | 'player' | 'quests' | 'setQuest' | 'canAct'
>;

/** The island's camera and motion setting, the same for every station. */
export interface StationView {
  frame(shot: CameraShot | null): void;
  reducedMotion(): boolean;
}

const FAIL_MS = 900;

/** A held shot from behind `from` (away from `to`), `back` m out and `up` m higher, looking at `to`. */
export function shotToward(
  from: { x: number; y: number; z: number },
  to: { x: number; y: number; z: number },
  back: number,
  up: number,
): CameraShot {
  const dx = from.x - to.x;
  const dz = from.z - to.z;
  const d = Math.hypot(dx, dz) || 1;
  return {
    x: from.x + (dx / d) * back,
    y: from.y + up,
    z: from.z + (dz / d) * back,
    tx: to.x,
    ty: to.y,
    tz: to.z,
  };
}

/** Bind one reviewed challenge to an existing interaction. Never construct a prop from package data. */
export function stationPuzzles(
  host: StationHost,
  view: StationView,
  island: IslandId,
  site: string,
  bind: () => StationAdapter,
): Puzzle[] {
  const quest = islandQuestList(island).find((q) => q.challenge?.site === site);
  const spec = quest?.challenge;
  if (!quest || !spec || !host.learn) return [];
  const learn = host.learn;
  const question = QUIZZES.get(spec.quiz);
  if (!question) throw new Error(`${site}: missing question ${spec.quiz}`);
  checkChallenge(island, spec, question);
  const id = challengeId(quest.id);
  const count = (spec.variants?.length ?? 0) + 1;
  const saved = learn.progress.data.puzzles[id];
  const kept = saved?.state?.[0];
  // The reading you saw first stays yours, unless a package update removed it.
  const variant =
    kept !== undefined && Number.isInteger(kept) && kept >= 0 && kept < count
      ? kept
      : orderSeed(id, learn.progress.data.created) % count;
  if (saved && kept !== variant) learn.progress.setPuzzle(id, { solved: saved.solved, state: [variant] });
  const quiz = challengeQuiz(spec, question, variant);
  const adapter = bind();
  const label = STATIONS[site].label;
  const dial = spec.mechanic === 'dial' && quiz.type === 'mc' ? quiz : null;
  const correct = dial ? dial.options.findIndex((o) => o.id === dial.answer) : -1;
  const start = dial
    ? (correct + 1 + (orderSeed(site, learn.progress.data.created) % (dial.options.length - 1))) %
      dial.options.length
    : 0;
  let disposed = false;
  let open = false;
  let framed = false;
  let undo: (() => void) | null = null;
  let undoTimer: ReturnType<typeof setTimeout> | null = null;
  const settle = (run: boolean) => {
    if (undoTimer) clearTimeout(undoTimer);
    undoTimer = null;
    const u = undo;
    undo = null;
    if (run) u?.();
  };
  let solved = ['done', 'solved'].includes(host.quests()[quest.id]);
  if (solved) adapter.solve({ restore: true, snap: true, position: correct });
  const waiting = () => !disposed && !solved && host.quests()[quest.id] === 'puzzle';
  const enabled = () => waiting() && !open && host.canAct();
  const control: StationControl = {
    label,
    guided: spec.difficulty === 'guided',
    verdict(ok) {
      if (!open || !waiting()) return;
      settle(true);
      if (!ok) {
        undo = adapter.fail?.(view.reducedMotion()) ?? null;
        if (undo) undoTimer = setTimeout(() => settle(true), FAIL_MS);
        host.audio?.sfx.oneShot('hatch_clank', adapter.spot, 0.6);
        return;
      }
      solved = true;
      learn.progress.setPuzzle(id, { solved: true, state: [variant] });
      host.setQuest(quest.id, 'solved');
      adapter.solve({ restore: false, snap: view.reducedMotion(), position: correct });
      host.audio?.sfx.oneShot('chime_solve', adapter.spot, 0.8);
    },
  };
  if (dial) {
    const turn = adapter.turn;
    if (!turn) throw new Error(`${site}: missing dial adapter`);
    control.dial = {
      start,
      turn(index) {
        if (open && waiting() && Number.isInteger(index) && index >= 0 && index < dial.options.length)
          turn(index);
      },
    };
  }
  async function play() {
    if (!enabled()) return;
    open = true;
    if (!learn.progress.data.puzzles[id]) learn.progress.setPuzzle(id, { solved: false, state: [variant] });
    try {
      if (adapter.shot && !view.reducedMotion()) {
        view.frame(typeof adapter.shot === 'function' ? adapter.shot() : adapter.shot);
        framed = true;
      }
      adapter.open?.();
      control.dial?.turn(start);
      await learn.askStation(quiz, control);
    } finally {
      if (!disposed) {
        settle(true);
        adapter.close?.(solved);
        if (framed) view.frame(null);
      }
      framed = false;
      open = false;
    }
  }
  const { x, y, z } = adapter.spot;
  host.interactions.add({
    id,
    x,
    y,
    z,
    radius: 2.6,
    bias: -1.2,
    enabled,
    label: () => quest.steps.puzzle,
    onInteract: () => void play(),
  });
  return [
    {
      id,
      label: quest.id,
      engaged: () => open || (waiting() && Math.hypot(host.player.x - x, host.player.z - z) < 7),
      hint: (tier) => quiz.hints?.[tier - 1] ?? null,
      hintKey: () => id,
      update: () => {},
      debug: { state: () => ({ open, solved, variant, site }) },
      dispose() {
        disposed = true;
        settle(false);
        host.interactions.remove(id);
        if (open && learn.getState().quiz?.station === control) learn.closeQuiz();
      },
    },
  ];
}

/** The native circuit owns the station's anchors, lights, camera and moving parts. */
export function circuitStation(
  host: IslandContentHost,
  island: IslandId,
  site: string,
  stage: CircuitStage,
): Puzzle[] {
  return stationPuzzles(host.puzzleHost, host, island, site, () => {
    const { place, positions } = STATIONS[site];
    if (!place) throw new Error(`${site}: missing circuit station`);
    const spot = stage.spot(place, 0);
    const at = { lap: 0, place, kind: positions ? 'dial' : 'choose' };
    return {
      spot,
      shot: spot.shot,
      open: () => stage.lamp(spot.lamp, 'running'),
      turn: positions && stage.dial ? (index) => stage.dial!(at, index, positions.length) : undefined,
      fail() {
        stage.lamp(spot.lamp, 'notReady');
        stage.station(at, 'fail');
      },
      solve({ restore, position }) {
        stage.lamp(spot.lamp, 'ready');
        if (!restore) stage.station(at, 'pass');
        stage.station({ ...at, place: '', position, restoring: restore }, 'done');
      },
      close(solved) {
        if (!solved) {
          stage.lamp(spot.lamp, 'dark');
          if (positions) stage.resetDial?.();
        }
      },
    };
  });
}
