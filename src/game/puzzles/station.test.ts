import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import sample from '../../../examples/trigonometry/topic.json';
import { coursePaths, readCoursePack } from '../../../tools/course-pack/read';
import { compile } from '../../../tools/topic/compile';
import { atlas, checkDraft } from '../../../tools/topic/topic';
import { coursePack, setActiveCourse } from '../../course/active';
import { usePublishedCourse } from '../../course/catalog';
import { SEAL_CUES } from '../../course/pack';
import {
  challengeQuiz,
  checkChallenge,
  checkStations,
  STATIONS,
  type Challenge,
} from '../../course/challenges';
import { grade } from '../../learn/grade';
import { Progress } from '../../learn/progress';
import { LearnStore } from '../../learn/store';
import { BEAM_ENDS } from '../../world/islands/sunspire/circuit';
import { RING_HOURS } from '../../world/islands/tidewheel/circuit';
import { Interactions } from '../interaction';
import { stationPuzzles } from './station';

const original = coursePack();
const root = mkdtempSync(join(tmpdir(), 'kraken-stations-'));
const draft: unknown = structuredClone(sample);
checkDraft(draft);
const { meta } = compile(draft, coursePaths(draft.brief.id, root).dir);
const pack = readCoursePack(meta.id, root);
beforeAll(() => {
  usePublishedCourse(meta, './');
  setActiveCourse(pack);
});
afterAll(() => {
  setActiveCourse(original);
  rmSync(root, { recursive: true, force: true });
});

function fixture() {
  const learn = new LearnStore(new Progress(null));
  const player = { x: 10, y: 5, z: -4, heading: 0 };
  const interactions = new Interactions();
  const host = {
    learn,
    player,
    interactions,
    audio: null,
    quests: () => learn.progress.data.quests,
    setQuest: (id: string, step: string) => learn.progress.setQuest(id, step),
    canAct: () => !learn.busy,
  };
  const undo = vi.fn();
  const adapter = {
    spot: player,
    shot: { x: 0, y: 9, z: 0, tx: 1, ty: 1, tz: 1 },
    turn: vi.fn(),
    solve: vi.fn(),
    fail: vi.fn(() => undo),
    close: vi.fn(),
  };
  const view = { frame: vi.fn(), reducedMotion: vi.fn(() => false) };
  const use = () => {
    interactions.update(player.x, player.y, player.z, 0);
    return interactions.fire();
  };
  return { learn, host, adapter, view, undo, use };
}

describe('the portable puzzle factory', () => {
  it('binds all stations to instructors, and each dial to the actual world stops', () => {
    for (const island of atlas) {
      expect(island.stations.length).toBeGreaterThan(0);
      for (const station of island.stations)
        expect(island.instructors.map((n) => n.id)).toContain(station.npc);
    }
    expect(STATIONS['mirror-beams'].positions).toEqual(BEAM_ENDS.map((b) => b.id));
    expect(STATIONS['gears-and-bells'].positions).toEqual(RING_HOURS.map(String));
  });

  it('speaks on the way back from a station and plays the island’s Seal once its trial is passed', () => {
    for (const [i, { island }] of meta.islands.entries()) {
      const { scripts, beats } = pack.quests[island]!;
      for (const beat of beats) {
        if (!beat.script?.endsWith('.return')) continue;
        const first = scripts[beat.script]![0]!;
        expect(first).toHaveProperty('say');
        expect(pack.chapters[i].voiced).toHaveProperty((first as { say: string }).say);
      }
      const last = Object.values(scripts).find((s) => s.some((step) => 'trial' in step))!;
      const after = last.slice(last.findIndex((step) => 'trial' in step));
      expect(after).toContainEqual({ cue: SEAL_CUES[island] });
    }
    // The cues the hand-written course plays after its trials, so a renamed one fails here.
    const app = readCoursePack('copilot-app');
    for (const [island, cue] of Object.entries(SEAL_CUES))
      expect(JSON.stringify(app.quests[island]!.scripts)).toContain(`"cue":"${cue}"`);
  });

  it('gives every resident you can walk up to something to say', () => {
    for (const { island } of meta.islands) {
      const { barks, beats } = pack.quests[island]!;
      const place = atlas.find((p) => p.island === island)!;
      expect(place.residents.length).toBeGreaterThan(place.instructors.length);
      for (const { id } of place.residents)
        expect(barks[id]?.length || beats.some((b) => b.npc === id), id).toBeTruthy();
    }
  });

  it('requires a real practice step and a way back to a working instructor', () => {
    const file = structuredClone(pack.quests.anchorage);
    const quizzes = pack.chapters[0].quizzes;
    checkStations(file, quizzes);
    expect(() => checkStations({ ...file, targets: {} }, quizzes)).toThrow('target');
    expect(() => checkStations({ ...file, beats: [] }, quizzes)).toThrow('target');
    expect(() => checkStations(file, [])).toThrow('quiz');
  });

  it('computes the solution for every reading and refuses an incorrect author key', () => {
    const quiz = pack.chapters.at(-1)!.quizzes[0];
    const spec = pack.quests.tidewheel.quests[0].challenge!;
    if (quiz.type !== 'numeric') throw new Error('Missing numeric question');
    for (const [i, value] of ['26.5', '23.0', '25.4'].entries()) {
      const q = challengeQuiz(spec, quiz, i);
      expect(grade(q, { type: 'numeric', value }).correct).toBe(true);
      expect(grade(q, { type: 'numeric', value: '1.0' }).correct).toBe(false);
    }
    expect(() => checkChallenge('tidewheel', spec, { ...quiz, answer: 42 })).toThrow('first reading');
    const cable = challengeQuiz({ ...spec, rule: 'cable-length', difficulty: 'expert' }, quiz, 0);
    expect(grade(cable, { type: 'numeric', value: '35.4' }).correct).toBe(true);
    expect(cable.figure).toBeUndefined();
    expect(cable.hints).toBeUndefined();
    expect(cable.prompt).toContain('25 m');
  });

  it('does not advance on a miss or exit, awards once and restores without replaying the task', async () => {
    const { learn, host, adapter, view, undo, use } = fixture();
    const quest = pack.quests.anchorage.quests.find((q) => q.challenge?.site === 'lighthouse')!.id;
    const create = () => stationPuzzles(host, view, 'anchorage', 'lighthouse', () => adapter)[0];
    const p = create();
    expect(use()).toBe(false);
    host.setQuest(quest, 'puzzle');
    expect(use()).toBe(true);
    expect(view.frame).toHaveBeenLastCalledWith(adapter.shot);
    expect(learn.getState().quiz?.hint).toBeTruthy();
    learn.submit({ type: 'mc', option: 'o0' });
    expect(adapter.fail).toHaveBeenCalledWith(false);
    expect(adapter.solve).not.toHaveBeenCalled();
    learn.closeQuiz();
    await Promise.resolve();
    expect(undo).toHaveBeenCalledOnce();
    expect(view.frame).toHaveBeenLastCalledWith(null);
    expect(host.quests()[quest]).toBe('puzzle');
    view.reducedMotion.mockReturnValue(true);
    view.frame.mockClear();
    expect(use()).toBe(true);
    learn.submit({ type: 'mc', option: 'o1' });
    learn.submit({ type: 'mc', option: 'o1' });
    expect(adapter.solve).toHaveBeenCalledExactlyOnceWith({ restore: false, snap: true, position: -1 });
    expect(view.frame).not.toHaveBeenCalled();
    expect(host.quests()[quest]).toBe('solved');
    expect(learn.progress.data.puzzles[p.id].solved).toBe(true);
    expect(learn.progress.data.seals).toEqual([]);
    const coins = learn.progress.data.doubloons;
    p.dispose();
    expect(host.interactions.matching([p.id])).toEqual([]);
    const restored = create();
    expect(adapter.solve).toHaveBeenLastCalledWith({ restore: true, snap: true, position: -1 });
    expect(use()).toBe(false);
    expect(learn.progress.data.doubloons).toBe(coins);
    restored.dispose();
  });

  it('starts off target, rejects incompatible sites and drops dial callbacks on unload', async () => {
    const { host, adapter, view, learn, use } = fixture();
    const q = pack.quests.tidewheel.quests.find((q) => q.challenge?.site === 'gears-and-bells')!;
    const spec = q.challenge!;
    const dial = pack.chapters.at(-1)!.quizzes.find((x) => x.id === spec.quiz)!;
    if (dial.type !== 'mc') throw new Error('Missing dial');
    expect(() => checkChallenge('tidewheel', { ...spec, site: 'the-lever' }, dial)).toThrow('no dial');
    expect(() => checkChallenge('tidewheel', spec, { ...dial, options: dial.options.slice(1) })).toThrow(
      'dial options',
    );
    host.setQuest(q.id, 'puzzle');
    const [p] = stationPuzzles(host, view, 'tidewheel', spec.site, () => adapter);
    expect(use()).toBe(true);
    const control = learn.getState().quiz!.station!.dial!;
    expect(dial.options[control.start].id).not.toBe(dial.answer);
    control.turn(2);
    expect(adapter.turn).toHaveBeenLastCalledWith(2);
    p.dispose();
    await Promise.resolve();
    control.turn(4);
    expect(adapter.turn).toHaveBeenCalledTimes(2);
    expect(learn.getState().quiz).toBeNull();
    expect(host.quests()[q.id]).toBe('puzzle');
  });

  it('keeps the reading you were given, and replaces one a package update removed', () => {
    const { host, view, adapter, learn } = fixture();
    const q = pack.quests.tidewheel.quests[0];
    const id = `station:${q.id}`;
    const debug = () => stationPuzzles(host, view, 'tidewheel', q.challenge!.site, () => adapter)[0];
    learn.progress.setPuzzle(id, { solved: false, state: [2] });
    const kept = debug();
    expect(kept.debug?.state()).toMatchObject({ variant: 2 });
    kept.dispose();
    learn.progress.setPuzzle(id, { solved: true, state: [9] });
    const replaced = debug();
    const variant = (replaced.debug?.state() as { variant: number }).variant;
    expect(variant).toBeLessThan(3);
    expect(learn.progress.data.puzzles[id]).toEqual({ solved: true, state: [variant] });
    replaced.dispose();
  });

  it('refuses a fixed reading in the words when each voyage gets its own', () => {
    const quiz = pack.chapters.at(-1)!.quizzes[0];
    const spec = pack.quests.tidewheel.quests[0].challenge!;
    if (quiz.type !== 'numeric' || !quiz.figure) throw new Error('Missing numeric question');
    const { distance, angle } = quiz.figure;
    expect(() => checkChallenge('tidewheel', spec, { ...quiz, prompt: `Sight ${distance} m out.` })).toThrow(
      'reading',
    );
    expect(() =>
      checkChallenge('tidewheel', spec, {
        ...quiz,
        hints: [quiz.hints![0], quiz.hints![1], `Take tan ${spec.variants![0].angle}°.`],
      }),
    ).toThrow('reading');
    checkChallenge('tidewheel', spec, { ...quiz, prompt: `Sight ${distance}0 m or ${angle}.5° out.` });
    checkChallenge(
      'tidewheel',
      { ...spec, variants: undefined },
      { ...quiz, prompt: `Sight ${distance} m.` },
    );
  });

  it('takes a dial finish from the station data', () => {
    const base = pack.chapters[0].quizzes[0];
    const stops = STATIONS['mirror-beams'].positions!;
    const spec: Challenge = { site: 'mirror-beams', quiz: base.id, mechanic: 'dial', difficulty: 'standard' };
    const dial = { ...base, type: 'mc' as const, options: stops.map((id) => ({ id, text: id })) };
    checkChallenge('sunspire', spec, { ...dial, answer: STATIONS['mirror-beams'].finish! });
    expect(() => checkChallenge('sunspire', spec, { ...dial, answer: 'sea' })).toThrow('only spire');
  });

  it('validates subject-neutral matching, classification and sequence controls', () => {
    const quiz = pack.chapters[0].quizzes[0];
    const spec: Challenge = { site: 'crane', quiz: quiz.id, mechanic: 'sequence', difficulty: 'standard' };
    const items = [
      { id: 'a', text: 'North' },
      { id: 'b', text: 'South' },
    ];
    checkChallenge('anchorage', spec, { ...quiz, type: 'ordering', items });
    checkChallenge(
      'anchorage',
      { ...spec, mechanic: 'match' },
      { ...quiz, type: 'matching', pairs: items.map((left, i) => ({ left, right: items[1 - i] })) },
    );
    checkChallenge(
      'anchorage',
      { ...spec, mechanic: 'classify' },
      { ...quiz, type: 'multi', options: items, answers: ['a'] },
    );
    expect(() =>
      checkChallenge('anchorage', spec, { ...quiz, type: 'ordering', items: [items[0], items[0]] }),
    ).toThrow('ambiguous');
  });
});
