/**
 * A course as the playtests see it (docs/specs/PLAYTESTS.md §6.2): its islands in voyage order, each
 * island's quests with their steps and compass targets, its puzzles (where each one is and the quest
 * it plays in), its battles, quizzes, trials and app tasks. Built from a pack the way the game
 * assembles it (tools/course-pack/read.ts), and it asks the game's own quest functions where the
 * compass points, so the playtests and the game can't disagree. Nothing here names a course, a quest
 * or a puzzle: every id comes from the pack.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { CourseMeta } from '../../../src/course/catalog';
import {
  assemblePack,
  type CoursePack,
  type PackFiles,
  type QuestDef,
  type QuestTarget,
} from '../../../src/course/pack';
import { mergePackPart } from '../../../src/course/split';
import { PUZZLE_ISLANDS } from '../../../src/course/puzzle-islands';
import { PUZZLE_STEPS } from '../../../src/course/puzzles';
import { SHIP_TARGET } from '../../../src/game/compass-goals';
import { firstOpenQuest, optionalTargets } from '../../../src/game/quest-list';
import type { QuestState } from '../../../src/game/story';
import { readCoursePack } from '../../course-pack/read';

export interface StepRef {
  island: string;
  quest: string;
  step: string;
  optional: boolean;
  /** Where the compass points for it, or null (a puzzle or a script moves it on). */
  target: QuestTarget | null;
}

export interface PuzzleRef {
  /** The pack's file name: the game's name for the puzzle (`PUZZLE_ISLANDS`). */
  name: string;
  /** The course's name for it (`id` in its file). */
  id: string;
  mechanic: string;
  /** The island the game builds it on, or null when no island has it. */
  island: string | null;
  /** The quest it plays in, or null (a side activity). */
  quest: string | null;
  disabled: boolean;
  /** A circuit's kind, from its file. */
  circuit: string | null;
  /** The quest steps its mechanic sets or waits on (`PUZZLE_STEPS`), as the course's quest calls them. */
  steps: readonly string[];
  /** The same steps by the game's name for each (`gate` → the course's step), so a solver reads the game's words. */
  stepNames: Readonly<Record<string, string>>;
  /** A circuit's laps: the quest step each one plays in, and the step it sets when its stations are done. */
  laps: readonly LapRef[];
  /** Another quest's step it runs as that lesson's practice (`lesson.practice`), like a stall a teacher sends you to. */
  practices: readonly PracticeRef[];
  /** The pack's puzzle file as it is: where a solver reads the right answers. */
  file: Readonly<Record<string, unknown>>;
}

export interface LapRef {
  id: string;
  quest: string;
  step: string;
  solved: string;
  /** The script that plays once the lap's stations are done. */
  close: string | null;
}

export interface PracticeRef {
  quest: string;
  /** The step the puzzle plays the practice in. */
  step: string;
  /** The step it sets when the practice is done (`lesson.practiced`): the quest's own NPC plays on from there. */
  done: string | null;
}

type LessonFile = { practice?: Record<string, string>; practiced?: Record<string, string> };

function practicesOf(file: unknown): PracticeRef[] {
  const l = (file as { lesson?: LessonFile }).lesson;
  return Object.entries(l?.practice ?? {}).map(([quest, step]) => ({
    quest,
    step,
    done: l?.practiced?.[quest] ?? null,
  }));
}

export interface IslandModel {
  id: string;
  chapter: string;
  label: string;
  /** The seal its trial gives (a route voyage opens the next island with it). */
  seal: string | null;
  quests: readonly QuestDef[];
  main: readonly QuestDef[];
  optional: readonly QuestDef[];
  targets: Readonly<Record<string, QuestTarget>>;
  /** The quest steps the island's scripts set. */
  scripted: readonly { quest: string; step: string }[];
}

/**
 * One circuit station's answers, read from its puzzle's file: the drive loop matches an open card to
 * it by title and options, so a persona can pick a wrong option first and still finish the lap.
 */
export interface StationRef {
  puzzle: string;
  lap: string;
  id: string;
  kind: string;
  title: string;
  /** The options that are right (a choice or a gate's call). */
  right: readonly string[];
  /** The options that are wrong. */
  wrong: readonly string[];
  /** A dial's positions in turning order, each with whether it's the right one. */
  positions: readonly { text: string; right: boolean }[];
  /** A tiles station's tiles that stick, and those that don't. */
  sticks: readonly string[];
  strays: readonly string[];
}

export interface ChestRef {
  id: string;
  chapter: string;
  kind: 'chest' | 'bottle';
}

export interface BattleModel {
  name: string;
  chapter: string;
  waves: readonly { quiz: string; raiders: readonly string[] }[];
  /** The kraken comes in this battle (a `kraken` part in its hooks). */
  kraken: boolean;
}

export interface CourseModel {
  id: string;
  listed: boolean;
  islands: readonly IslandModel[];
  puzzles: readonly PuzzleRef[];
  /** Every station of every circuit the course plays. */
  stations: readonly StationRef[];
  /** The course's chests, by chapter. */
  chests: readonly ChestRef[];
  battles: readonly BattleModel[];
  /** Chapter id → its quiz ids. */
  quizzes: Readonly<Record<string, readonly string[]>>;
  /** Chapter id → its trials. */
  trials: Readonly<Record<string, readonly { id: string; items: readonly string[] }[]>>;
  /** The course's app tasks, each with the quest it belongs to (null: a chapter-wide task). */
  appTasks: readonly { id: string; chapter: string; quest: string | null }[];
  island(id: string): IslandModel;
  /** The steps of a quest in the pack's order (`done` last). */
  steps(quest: QuestDef): string[];
  /** The main quest and step you're on, or null once the island's main quests are done. */
  current(island: string, q: QuestState): { id: string; step: string } | null;
  /** Where the gold marker points: the current step's target, null with no target, or the ship. */
  mainTarget(island: string, q: QuestState): QuestTarget | null;
  /** Where the paler markers point: the optional quests you've started. */
  optionalTargets(island: string, q: QuestState): QuestTarget[];
  /** Every step of every quest but `done`, island by island in voyage order. */
  allSteps(): StepRef[];
  /** The puzzles on an island that the course plays. */
  puzzlesOn(island: string): PuzzleRef[];
}

export function courseModel(pack: CoursePack): CourseModel {
  const islands: IslandModel[] = pack.meta.islands.map((i) => {
    const file = pack.quests[i.island];
    const quests = file?.quests ?? [];
    return {
      id: i.island,
      chapter: i.chapter,
      label: i.label,
      seal: i.seal ?? null,
      quests,
      main: quests.filter((d) => !d.optional),
      optional: quests.filter((d) => d.optional),
      targets: file?.targets ?? {},
      scripted: Object.values(file?.scripts ?? {}).flatMap((steps) =>
        steps.flatMap((s) => ('quest' in s && 'step' in s ? [{ quest: s.quest, step: s.step }] : [])),
      ),
    };
  });
  const byId = new Map(islands.map((i) => [i.id, i]));
  const island = (id: string): IslandModel => {
    const i = byId.get(id);
    if (!i) throw new Error(`the course has no island "${id}" (it has ${[...byId.keys()].join(', ')})`);
    return i;
  };
  const steps = (d: QuestDef) => [...Object.keys(d.steps).filter((s) => s !== 'done'), 'done'];

  const puzzles: PuzzleRef[] = Object.entries(pack.puzzles).map(([name, p]) => ({
    name,
    id: p.id,
    mechanic: p.mechanic,
    island: PUZZLE_ISLANDS[name] ?? null,
    quest: p.quest ?? null,
    disabled: !!p.disabled,
    circuit: (p as { circuit?: string }).circuit ?? null,
    steps: (PUZZLE_STEPS[name] ?? []).map((s) => p.steps?.[s] ?? s),
    stepNames: Object.fromEntries((PUZZLE_STEPS[name] ?? []).map((s) => [s, p.steps?.[s] ?? s])),
    laps: ((p as { laps?: Partial<LapRef>[] }).laps ?? []).map((l) => ({
      id: l.id ?? '',
      quest: l.quest ?? p.quest ?? '',
      step: l.step ?? '',
      solved: l.solved ?? 'solved',
      close: l.close ?? null,
    })),
    practices: practicesOf(p),
    file: p as unknown as Record<string, unknown>,
  }));

  // A battle names its chapter by its number ("00"); the chapters' files by their full id.
  const chapterOf = (n: string) =>
    pack.index.find((c) => c.chapter === n || c.chapter.startsWith(`${n}-`))?.chapter;
  const battles: BattleModel[] = Object.entries(pack.meta.hooks.battles ?? {}).map(([name, b]) => ({
    name,
    chapter: chapterOf(b.chapter) ?? b.chapter,
    waves: b.waves.map((w) => ({ quiz: w.quiz, raiders: [...w.raiders] })),
    kraken: !!(b as { kraken?: unknown }).kraken,
  }));

  return {
    id: pack.id,
    listed: pack.meta.listed !== false,
    islands,
    puzzles,
    stations: puzzles.filter((p) => p.circuit && !p.disabled).flatMap(circuitStations),
    chests: pack.chapters.flatMap((c) =>
      c.chests.map(
        (x) => ({ id: x.id, chapter: c.chapter, kind: x.kind === 'bottle' ? 'bottle' : 'chest' }) as const,
      ),
    ),
    battles,
    quizzes: Object.fromEntries(pack.index.map((c) => [c.chapter, c.quizzes.map((q) => q.id)])),
    trials: Object.fromEntries(
      pack.chapters.map((c) => [c.chapter, (c.trials ?? []).map((t) => ({ id: t.id, items: [...t.items] }))]),
    ),
    appTasks: pack.learning.appTasks.map((t) => ({ id: t.id, chapter: t.chapter, quest: t.quest ?? null })),
    island,
    steps,
    current: (id, q) => {
      const c = firstOpenQuest(island(id).main, q);
      return c ? { id: c.id, step: c.step } : null;
    },
    mainTarget(id, q) {
      const i = island(id);
      const c = firstOpenQuest(i.main, q);
      return c ? (i.targets[`${c.id}:${c.step}`] ?? null) : SHIP_TARGET;
    },
    optionalTargets: (id, q) => optionalTargets(island(id).quests, island(id).targets, q),
    allSteps: () =>
      islands.flatMap((i) =>
        i.quests.flatMap((d) =>
          steps(d)
            .filter((s) => s !== 'done')
            .map((step) => ({
              island: i.id,
              quest: d.id,
              step,
              optional: !!d.optional,
              target: i.targets[`${d.id}:${step}`] ?? null,
            })),
        ),
      ),
    puzzlesOn: (id) => puzzles.filter((p) => p.island === id && !p.disabled),
  };
}

/** A course's model, read from disk (`courses/<id>/`). */
export function readCourse(id: string, root?: string): CourseModel {
  return courseModel(readCoursePack(id, root));
}

/** A built course package's model (`npm run topic -- build`): its core with every part merged in. */
export function readPackage(dir: string): { meta: CourseMeta; model: CourseModel } {
  const json = (file: string) => JSON.parse(readFileSync(join(dir, file), 'utf8')) as Record<string, unknown>;
  const meta = json('course.json') as unknown as CourseMeta;
  let files = json('core.json') as PackFiles;
  for (const { chapter } of meta.islands)
    files = mergePackPart(files, json(`parts/${chapter}.json`)) as PackFiles;
  return { meta, model: courseModel(assemblePack(meta, files)) };
}

type StationFile = {
  id: string;
  kind: string;
  title: string;
  options?: { id: string; right?: boolean }[];
  positions?: { text: string; right?: boolean }[];
  tiles?: { id: string; sticks: boolean }[];
};

function circuitStations(p: PuzzleRef): StationRef[] {
  const laps = (p.file as { laps?: { id: string; stations: StationFile[] }[] }).laps ?? [];
  return laps.flatMap((lap) =>
    lap.stations.map((s) => ({
      puzzle: p.name,
      lap: lap.id,
      id: s.id,
      kind: s.kind,
      title: s.title,
      right: (s.options ?? []).filter((o) => o.right).map((o) => o.id),
      wrong: (s.options ?? []).filter((o) => !o.right).map((o) => o.id),
      positions: (s.positions ?? []).map((o) => ({ text: o.text, right: !!o.right })),
      sticks: (s.tiles ?? []).filter((t) => t.sticks).map((t) => t.id),
      strays: (s.tiles ?? []).filter((t) => !t.sticks).map((t) => t.id),
    })),
  );
}
