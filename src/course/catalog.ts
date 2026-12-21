import COPILOT_APP from '../../courses/copilot-app/course.json';
import COPILOT_CLI from '../../courses/copilot-cli/course.json';
import type { StoryRule } from '../game/story';

/**
 * The course catalog (docs/specs/COURSE-PACKS.md §2): every course pack's `course.json`, read at build
 * time. This is all of a pack the title screen loads; the rest (chapters, quests, labels, boards,
 * market, lock) comes with the voyage (`src/course/load.ts`). A new course adds one line here.
 */

/** A chapter of the course's source (a folder in its repository). */
export interface CourseChapterMeta {
  /** The chapter's folder, e.g. "00-setup". */
  id: string;
  /** Its folder in the pack's snapshot (`public/course/<short>/`). */
  short: string;
  title: string;
}

/** An island this course uses: the chapter it teaches and what the chart and arrival say about it. */
export interface CourseIslandMeta {
  /** The game's island id (src/game/islands.ts, src/ui/chart/archipelago.ts). */
  island: string;
  chapter: string;
  /** The chart's chapter label: "00 · Setup". */
  label: string;
  /** The course's estimated minutes. */
  minutes: number;
  seal?: string;
  /** The change the captain can see on returning with this Seal. */
  homecoming?: string;
  topics: readonly string[];
  /** The arrival card's lines over the island's name. */
  arrival?: { eyebrow: string; line: string };
}

/** An island's lines the game asks for by id (COURSE-PACKS.md §5). */
export interface IslandHooks {
  /** Played over the landing shot before Wingman flies up (Juno's first look at an island). */
  landing?: readonly string[];
  /** Wingman's welcome, the first landfall; `@nav` and `@starfish` stand for the island's tips. */
  welcome: readonly string[];
  /** Wingman's welcome on a later landfall (Anchorage). */
  welcomeBack?: readonly string[];
  /** The tips the welcome points out: the task list and compass, then the island's starfish. */
  tips: { nav: string; starfish: string };
}

/** The battle's course part: what its waves are called, the question after each, and the win line. */
export interface BattleHooks {
  /** The course chapter it recaps ("00"). */
  chapter: string;
  won: string;
  /** The won line, voiced (battle 4 on). */
  wonLine?: string;
  /** Each wave's quiz, its raiders' names, and a crew line as it sails in (battle 4 on). */
  waves: readonly { quiz: string; raiders: readonly string[]; line?: string }[];
  /** A battle with the kraken in it (battle 3): its flagship and the crew's lines. */
  kraken?: KrakenHooks;
}

/**
 * The kraken's course part (docs/specs/BATTLES.md §2.0c): the raiders' flagship it takes, and the
 * crew's voiced lines (ids in `voice/lines.json`) at each of its beats.
 */
export interface KrakenHooks {
  /** The flagship's name board. */
  flagship: string;
  lines: {
    /** The lookout sees the evidence (bubbles, the shadow, the swirl) ahead. */
    evidence: string;
    /** The flagship sails on, straight over it. */
    flagship: string;
    /** It has taken her: why (the lesson). */
    taken: string;
    /** It's still down there: read the signs, steer clear, and lead raiders over them. */
    stays: string;
    /** The first tell in the fight. */
    tell: string;
    /** The first time an arm strikes your hull. */
    hit: string;
    /** The first raider it takes in the fight. */
    lured: string;
    /** It goes back down after the last raider. */
    retreat: string;
  };
}

/** Everything the game asks a course for by id rather than finding it in a script. */
export interface CourseHooks {
  /** Juno's briefing in the cabin, then her line once the chest is ready. */
  briefing: { lines: readonly string[]; chest: string };
  islands: Readonly<Record<string, IslandHooks>>;
  /** Wingman's last sailing line at the christening, and the one while Port Meridian is open. */
  sail: { line: string; meridianOpen?: string };
  /** NPC id → the voiced lines they say when they've no script (instead of a bark). */
  npcVoiced: Readonly<Record<string, readonly string[]>>;
  /** Set pieces' lines by name (the gondola ride's). */
  setPieces: Readonly<Record<string, string>>;
  /** Battle plan id → its course part. */
  battles: Readonly<Record<string, BattleHooks>>;
}

/** How a course brings older saves in line with today's ids (src/game/story.ts, src/learn/progress.ts). */
export interface CourseMigrations {
  /** Rules for an older save's quests, applied in order when a session starts. */
  quests?: readonly StoryRule[];
  /** Logbook ids (pages, glossary terms) the course renamed or split: old id → today's. */
  renamed?: Readonly<Record<string, readonly string[]>>;
  /** Quest id → the glossary terms it teaches that saves which finished it before never got. */
  taught?: Readonly<Record<string, readonly string[]>>;
}

export interface CourseMeta {
  id: string;
  version: number;
  title: string;
  /** The title screen's line under the game's name. */
  tagline: string;
  description: string;
  /** Its introduction: on its course card and the title's About this course screen. */
  about?: CourseAbout;
  language: string;
  /** A live repository (owner/name) with a snapshot, or just the pack's own documents. */
  source: ({ kind: 'github'; repo: string; ref: string } | { kind: 'bundled' }) & {
    license: string;
    copyright: string;
    chapters: readonly CourseChapterMeta[];
    /** The course's appendices in the snapshot (`appendices/<name>.md`), cited as `appendix:<name>`. */
    appendices?: readonly string[];
  };
  islands: readonly CourseIslandMeta[];
  /**
   * Whether the course's lines have voices (default true). A text-only course (`false`) shows each
   * line's caption for its reading time, and a press moves it on (COURSE-PACKS.md §5).
   */
  voice?: boolean;
  /**
   * The course's practice values (the player's own replace them once given: src/learn/setup.ts). A
   * course without a practice repository leaves them out.
   */
  practice?: { issue: number; issueTitle: string; branch: string; repoName: string };
  /** The "Your setup" forms' words (src/ui/learn/SetupForm.tsx), for a course that asks for them. */
  setup?: SetupCopy;
  hooks: CourseHooks;
  /**
   * Saves from before course packs (keys without a course) are this course's: moved to its keys
   * once, and an export code without a course is its (src/game/save-keys.ts).
   */
  legacySaves?: boolean;
  migrations?: CourseMigrations;
  /** Whether players can choose it (default true); an unlisted course is still being written. */
  listed?: boolean;
  /**
   * `route`: the islands open in the course's order, each on the previous island's Seal, and the ship
   * sails on to the next, with no Model Market, passage battles or message bottles. Every package has
   * it. Left out, each island's own gate opens it (src/islands/open.ts).
   */
  voyage?: 'route';
  /**
   * Wingman's spaced recap (src/learn/recap.ts): short questions from quizzes the player has already
   * met, when they land on an island or come back to the voyage. Left out, there's no recap.
   */
  recap?: RecapSettings;
}

/** What a course is for, before the player starts it. */
export interface CourseAbout {
  /** Why the subject is worth learning. */
  why?: string;
  /** What the player will be able to do by the end (1-6 short outcomes). */
  learn: readonly string[];
  /** Who it's for and what they need first. */
  audience?: string;
}

/** The quiz kinds a recap can ask: the short ones. */
export type RecapQuizType = 'mc' | 'scenario' | 'multi';

export interface RecapSettings {
  /** How many questions a recap asks (1-3). */
  questions: number;
  /** Which quiz kinds it may ask (default: all three). */
  types?: readonly RecapQuizType[];
  /** Quizzes it never asks (one that only makes sense where it's set). */
  exclude?: readonly string[];
  /** The least time between two recaps, in minutes (default 20). */
  minGapMinutes?: number;
  /** Doubloons for each question answered right first time; starfish for a recap with every answer right. */
  reward?: { doubloons?: number; starfish?: number };
}

/** One "Your setup" form: its kicker (and the Logbook's note), titles, intro, and what it's used for. */
export interface SetupFormCopy {
  label: string;
  /** The title from the Logbook (a change). */
  title: string;
  /** The title the first time it's asked. */
  ask: string;
  intro: string;
  uses: string;
  field?: string;
  read: string;
  hint?: string;
  /** Where its words come from: a field's key → its course section (the content check reads them). */
  cites?: Readonly<Record<string, { chapter: string; anchor: string; hash: string }>>;
}

export interface SetupCopy {
  /** `shortcut`: a course shortcut that differs by computer, shown with the player's keys (none: not shown). */
  os: SetupFormCopy & { shortcut?: string; note: string };
  issue: SetupFormCopy;
  branch: SetupFormCopy & {
    /** The field's placeholder: what a session's working branch looks like. */
    example?: string;
    /** Shown when the player types the practice branch: the session's base branch, not its own. */
    base?: string;
    /** The Skip button's label when a script asks. */
    skip?: string;
  };
  model: SetupFormCopy & {
    choices: Readonly<Record<'auto' | 'current' | 'other', { label: string; note: string }>>;
    name: string;
    /** How captions name the pick: none yet, Auto, your current one, or one you picked (unnamed). */
    names: Readonly<Record<'none' | 'auto' | 'current' | 'other', string>>;
  };
}

/** A pack's course.json, less its `$schema` (for editors). */
function meta(file: object): CourseMeta {
  return Object.fromEntries(Object.entries(file).filter(([k]) => k !== '$schema')) as unknown as CourseMeta;
}

/** Every course, in the picker's order. A new course adds one line here. */
export let COURSES: readonly CourseMeta[] = [meta(COPILOT_APP), meta(COPILOT_CLI)];

/**
 * The courses players can choose: the listed ones, or every course with `?courses=all` (for a course
 * still being written). The course list and Continue read this; Credits and tools read `COURSES`
 * (an unlisted course's snapshot still ships in the build, so it keeps its credit).
 */
export let PLAYABLE_COURSES: readonly CourseMeta[] =
  typeof location !== 'undefined' && new URLSearchParams(location.search).get('courses') === 'all'
    ? COURSES
    : COURSES.filter((c) => c.listed !== false);

export let PLAYABLE_IDS: readonly string[] = PLAYABLE_COURSES.map((c) => c.id);

/** The course to start with when none is chosen yet: the first players can choose. */
export let DEFAULT_COURSE_ID: string = (PLAYABLE_COURSES[0] ?? COURSES[0]!).id;

/** The course saves from before course packs belong to (`"legacySaves": true`), if any. */
export const LEGACY_COURSE: string | null = COURSES.find((c) => c.legacySaves)?.id ?? null;

/**
 * The course the player's in: the one picked at the title (or the last one played), set before its
 * pack loads, and kept by the pack's activation (src/course/active.ts). A live binding: read it when
 * you need it, not into a constant at module load.
 */
export let COURSE: CourseMeta = COURSES[0]!;

export function courseMeta(id: string): CourseMeta | null {
  return COURSES.find((c) => c.id === id) ?? null;
}

const selected: ((c: CourseMeta) => void)[] = [];

/**
 * Runs `build` with the current course now and whenever another is selected: for what a module keeps
 * from `course.json` (the chart's islands, the cabin's lines), so it follows the picker.
 */
export function onCourseSelected(build: (c: CourseMeta) => void): void {
  selected.push(build);
  build(COURSE);
}

/** Makes a course the current one (an unknown id keeps the default). */
export function selectCourse(id: string): CourseMeta {
  const next = courseMeta(id) ?? courseMeta(DEFAULT_COURSE_ID)!;
  if (next !== COURSE) {
    COURSE = next;
    for (const b of selected) b(next);
  }
  return COURSE;
}

/** Whether a course's lines have voices (a text-only course's don't). */
export const courseVoiced = (c: CourseMeta = COURSE): boolean => c.voice !== false;

/** Published packages (course id → folder URL): the site's catalog, or one `?package=` course. */
const published = new Map<string, string>();
let dedicated: string | undefined;

export function isPublishedCourse(id: string): boolean {
  return published.has(id);
}

/** Whether a course has the page to itself (`?package=`): it doesn't change the picker's Continue. */
export function isDedicatedCourse(id: string): boolean {
  return dedicated === id;
}

function register(course: CourseMeta, base: string): void {
  if (dedicated || courseMeta(course.id)) throw new Error('Course already registered');
  published.set(course.id, base);
  COURSES = [...COURSES, course];
}

/** A package URL opens a dedicated title. The normal URL keeps the built-in picker and saves. */
export function usePublishedCourse(course: CourseMeta, base: string): void {
  if (published.size) throw new Error('Course already registered');
  register(course, base);
  dedicated = course.id;
  PLAYABLE_COURSES = [course];
  PLAYABLE_IDS = [course.id];
  DEFAULT_COURSE_ID = course.id;
  selectCourse(course.id);
}

/** A package from the site's catalog (`catalog.json`): listed after the built-in courses. */
export function addCatalogCourse(course: CourseMeta, base: string): void {
  register(course, base);
  PLAYABLE_COURSES = [...PLAYABLE_COURSES, course];
  PLAYABLE_IDS = PLAYABLE_COURSES.map((c) => c.id);
}

/** A package the player added by its URL ("Add a course"): the course's id, or null if it couldn't be read. */
export interface OwnPackage {
  url: string;
  id: string | null;
}

/** The player's own packages this visit, in the order they were added. */
const own = new Map<string, string | null>();

/** Lists a package the player added (`course` null: it's kept, but couldn't be read this visit). */
export function addOwnPackage(base: string, course: CourseMeta | null): void {
  if (course) addCatalogCourse(course, base);
  own.set(base, course?.id ?? null);
}

export function ownPackages(): OwnPackage[] {
  return [...own].map(([url, id]) => ({ url, id }));
}

/** Takes a package the player added off the course list (its saves stay, so adding it again resumes). */
export function removeOwnPackage(base: string): void {
  if (!own.has(base)) return;
  const id = own.get(base);
  own.delete(base);
  if (!id) return;
  published.delete(id);
  COURSES = COURSES.filter((c) => c.id !== id);
  PLAYABLE_COURSES = PLAYABLE_COURSES.filter((c) => c.id !== id);
  PLAYABLE_IDS = PLAYABLE_COURSES.map((c) => c.id);
}

/**
 * Where a course's own files are served: its snapshot (`course/…`) and voice (`voice/…`), from the
 * pack's `public/` folder (`coursePackAssets` in vite.config.ts). Through `BASE_URL`, so it works from
 * a sub-path (GitHub Pages).
 */
export function courseAssetBase(id: string = COURSE.id): string {
  const base = published.get(id);
  if (base) return base;
  return `${import.meta.env?.BASE_URL || '/'}courses/${id}/`;
}

/** The course's voice lines (`<id>.webm`/`.m4a`, timings and `manifest.json`). */
export function courseVoiceBase(id: string = COURSE.id): string {
  return `${courseAssetBase(id)}voice/`;
}

/** An island's hooks (empty for an island the course doesn't voice). */
export function islandHooks(island: string, c: CourseMeta = COURSE): IslandHooks {
  return c.hooks.islands[island] ?? { welcome: [], tips: { nav: '', starfish: '' } };
}

/** A welcome with its `@nav` and `@starfish` tips put in (or left out, `withTips: false`). */
export function welcomeLines(island: string, withTips = true, c: CourseMeta = COURSE): string[] {
  const h = islandHooks(island, c);
  return h.welcome.flatMap((id) =>
    id === '@nav'
      ? withTips
        ? [h.tips.nav]
        : []
      : id === '@starfish'
        ? withTips
          ? [h.tips.starfish]
          : []
        : [id],
  );
}

/** The island's entry in the course, if the course uses it. */
/** Whether the course is a route voyage (`voyage: "route"`): see `CourseMeta.voyage`. */
export function routeVoyage(c: CourseMeta = COURSE): boolean {
  return c.voyage === 'route';
}

export function courseIsland(island: string, c: CourseMeta = COURSE): CourseIslandMeta | null {
  return c.islands.find((i) => i.island === island) ?? null;
}

/** Packages supply data, never modules, arbitrary asset roots or executable expressions. */
export function packageBase(value: string): string {
  if (!value.trim()) throw new Error('Missing package URL');
  const url = new URL(value, location.href);
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (
    (url.protocol !== 'https:' && !(local && url.protocol === 'http:')) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error('Use an HTTPS folder URL or a local preview URL');
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return url.href;
}

/** The most packages a catalog may list. */
const CATALOG_MAX = 16;

/**
 * The site's course catalog (`catalog.json` beside the game: `{ "packages": [{ "url": "…" }] }`):
 * the package folders it lists, each resolved against the catalog's own URL. A missing or invalid
 * catalog lists nothing, so the built-in courses always play.
 */
export async function readCatalog(url: string, timeout = 8000): Promise<string[]> {
  try {
    const response = await fetch(url, {
      credentials: 'omit',
      redirect: 'error',
      referrerPolicy: 'no-referrer',
      signal: AbortSignal.timeout(timeout),
    });
    if (response.status === 404) return [];
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const text = await response.text();
    if (text.length > 16384) throw new Error('Catalog is too large');
    const { packages } = JSON.parse(text) as { packages?: unknown };
    if (!Array.isArray(packages) || packages.length > CATALOG_MAX) throw new Error('Invalid packages list');
    const at = new URL(url, location.href);
    return packages.map((p: unknown) => {
      const href = (p as { url?: unknown } | null)?.url;
      if (typeof href !== 'string') throw new Error('Each package needs a url');
      return packageBase(new URL(href, at).href);
    });
  } catch (error) {
    console.warn('No course catalog:', error);
    return [];
  }
}
