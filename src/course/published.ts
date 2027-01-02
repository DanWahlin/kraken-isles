import courseSchema from '../../courses/schemas/course.schema.json';
import chapterSchema from '../../courses/schemas/chapter.schema.json';
import questsSchema from '../../courses/schemas/quests.schema.json';
import labelsSchema from '../../courses/schemas/labels.schema.json';
import boardsSchema from '../../courses/schemas/boards.schema.json';
import lockSchema from '../../courses/schemas/lock.schema.json';
import learningSchema from '../../courses/schemas/learning.schema.json';
import { isIslandId } from '../islands/registry';
import { validate, type JsonSchema } from '../util/json-schema';
import type { ChapterContent } from '../learn/types';
import { explorerProblem } from '../learn/explorer';
import { diagramProblem } from '../learn/diagram';
import type { LearningFile } from '../learn/learning';
import {
  addCatalogCourse,
  addOwnPackage,
  courseAssetBase,
  ownPackages,
  packageBase,
  PLAYABLE_IDS,
  usePublishedCourse,
  type CourseMeta,
} from './catalog';
import { chapterIndex, SEAL_CUES, type ChapterIndex, type IslandQuestsFile, type PackFiles } from './pack';
import { GAME_PUZZLES } from './puzzle-islands';
import { mergePackPart } from './split';
import { checkStations } from './challenges';

async function read(
  url: string,
  limit: number,
  priority: RequestPriority = 'auto',
  timeout = 20000,
): Promise<PackFiles> {
  const response = await fetch(url, {
    credentials: 'omit',
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    priority,
    signal: AbortSignal.timeout(timeout),
  });
  if (!response.ok || !response.body) throw new Error(`Package request failed (${response.status})`);
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let text = '';
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    limit -= value.byteLength;
    if (limit < 0) {
      await reader.cancel();
      throw new Error('Package file exceeds its size limit');
    }
    text += decoder.decode(value, { stream: true });
  }
  const data = JSON.parse(text + decoder.decode(), (key, v: unknown) => {
    if (['__proto__', 'prototype', 'constructor'].includes(key)) throw new Error('Invalid field name');
    return v;
  });
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new Error('Expected a package object');
  return data;
}

function check<T>(schema: JsonSchema, value: unknown, file: string): asserts value is T {
  const problem = validate(schema, value)[0];
  if (problem) throw new Error(`${file}: ${problem.path} ${problem.message}`);
}

/** Reads and checks a package's `course.json`, and scopes its id to the package's folder. */
async function readPackage(base: string, timeout?: number): Promise<CourseMeta> {
  const meta = await read(`${base}course.json`, 65536, 'auto', timeout);
  check<CourseMeta>(courseSchema, meta, 'course.json');
  const { source, islands, hooks } = meta;
  if (
    source.kind !== 'bundled' ||
    meta.voyage !== 'route' ||
    meta.legacySaves ||
    meta.migrations ||
    meta.practice ||
    meta.setup ||
    Object.keys(hooks.battles).length ||
    source.chapters.length !== islands.length ||
    new Set(islands.map((i) => i.island)).size !== islands.length ||
    new Set(islands.map((i) => i.chapter)).size !== islands.length ||
    new Set(islands.map((i) => i.seal)).size !== islands.length ||
    islands.some(
      ({ island, chapter, seal }, i) =>
        !seal || !isIslandId(island) || !hooks.islands[island] || source.chapters[i]?.id !== chapter,
    )
  )
    throw new Error('Invalid course route or unsupported package features');
  // A different publisher cannot claim a bundled course's saves by copying its id.
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(base));
  const scope = Array.from(new Uint8Array(digest, 0, 12), (b) => b.toString(16).padStart(2, '0')).join('');
  return { ...meta, id: `external-${scope}-${meta.id}-v${meta.version}` };
}

export async function openPackage(value: string): Promise<void> {
  const base = packageBase(value);
  usePublishedCourse(await readPackage(base), base);
}

/** Adds the catalog's packages (`readCatalog`) to the course list; one that can't be read is left out. */
export async function openCatalog(urls: readonly string[], timeout = 8000): Promise<void> {
  await openListedPackages(urls, [], timeout);
}

/**
 * The packages the player added ("Add a course", kept as URLs in this browser) join the course list.
 * One that can't be read this visit stays on the list as unread, so the player can remove it.
 */
export async function openOwnPackages(urls: readonly string[], timeout = 8000): Promise<void> {
  await openListedPackages([], urls, timeout);
}

/**
 * Reads the catalog's packages and the player's own at the same time, within one `timeout`, then
 * lists them in order: the catalog's first (see `openCatalog`), then the player's (`openOwnPackages`).
 */
export async function openListedPackages(
  catalog: readonly string[],
  own: readonly string[],
  timeout = 8000,
): Promise<void> {
  const read = (urls: readonly string[]) =>
    Promise.allSettled(urls.map((base) => readPackage(base, timeout)));
  const [listed, added] = await Promise.all([read(catalog), read(own)]);
  for (const [i, result] of listed.entries()) {
    try {
      if (result.status === 'rejected') throw result.reason;
      addCatalogCourse(result.value, catalog[i]!);
    } catch (error) {
      console.warn(`Skipped catalog package ${catalog[i]}:`, error);
    }
  }
  for (const [i, result] of added.entries()) {
    const url = own[i]!;
    try {
      if (result.status === 'rejected') throw result.reason;
      addOwnPackage(url, result.value);
    } catch (error) {
      console.warn(`Couldn't open added package ${url}:`, error);
      addOwnPackage(url, null);
    }
  }
}

/** Why "Add a course" refused a URL: the player sees `message`. */
export class AddCourseError extends Error {}

/**
 * "Add a course": reads a package's `course.json` from the URL the player typed and lists it. Only the
 * URL is kept (by the caller); the package's files stay on its host and load from there.
 */
export async function addPackage(
  value: string,
  timeout = 10000,
): Promise<{ base: string; course: CourseMeta }> {
  let base: string;
  try {
    const typed = value.trim();
    if (!/^https?:\/\//i.test(typed)) throw new Error('Not a full URL');
    base = packageBase(typed);
  } catch {
    throw new AddCourseError(
      "That link doesn't look right. Use the https:// address of the package's folder.",
    );
  }
  if (ownPackages().some((p) => p.url === base))
    throw new AddCourseError('That course is already on your list.');
  let course: CourseMeta;
  try {
    course = await readPackage(base, timeout);
  } catch (error) {
    console.warn(`Couldn't open package ${base}:`, error);
    throw new AddCourseError(
      "Couldn't open that course. Check the link, and that its host lets other sites read its files.",
    );
  }
  if (PLAYABLE_IDS.includes(course.id)) throw new AddCourseError('That course is already on your list.');
  addOwnPackage(base, course);
  return { base, course };
}

const shared = {
  'labels.json': labelsSchema,
  'boards.json': boardsSchema,
  'lock.json': lockSchema,
  'learning.json': learningSchema,
};

export async function loadPublishedCore(meta: CourseMeta, base = courseAssetBase(meta.id)) {
  const core = await read(`${base}core.json`, 512 * 1024);
  const expected = new Set(Object.keys(shared));
  for (const [path, schema] of Object.entries(shared)) check(schema, core[path], path);
  if ((core['learning.json'] as LearningFile).appTasks.length) throw new Error('Unsupported app tasks');
  const parts: Record<string, string> = {};
  for (const { island, chapter, seal } of meta.islands) {
    const path = `chapters/${chapter}.json`;
    const quests = `quests/${island}.json`;
    expected.add(path);
    expected.add(quests);
    const { index, ...data } = core[path] as Partial<ChapterContent> & { index: ChapterIndex };
    check(chapterSchema, { quizzes: [], pages: [], ...data }, path);
    const q = core[quests] as Partial<IslandQuestsFile>;
    check(questsSchema, { scripts: {}, targets: {}, barks: {}, ...q }, quests);
    if (
      q.island !== island ||
      !q.story ||
      index.chapter !== chapter ||
      !Array.isArray(index.pages) ||
      !Array.isArray(index.quizzes) ||
      q.scripts ||
      q.targets ||
      q.beats ||
      q.barks ||
      q.quests?.some((d) => d.link) ||
      data.chapter !== chapter ||
      data.images?.length ||
      data.quizzes ||
      data.pages ||
      data.trials?.length !== 1 ||
      data.trials[0].reward.seal !== seal ||
      !data.trials[0].items.every((id) => index.quizzes.some((q) => q.id === id))
    )
      throw new Error(`Invalid index for ${chapter}`);
    parts[chapter] = `${base}parts/${chapter}.json`;
  }
  for (const key of Object.keys(core)) {
    if (expected.has(key)) continue;
    const name = /^puzzles\/([\w-]+)\.json$/.exec(key)?.[1];
    const puzzle = core[key] as { disabled?: boolean; mechanic?: string };
    if (
      !name ||
      !Object.hasOwn(GAME_PUZZLES, name) ||
      puzzle.disabled !== true ||
      puzzle.mechanic !== GAME_PUZZLES[name]
    )
      throw new Error(`Unsupported package file: ${key}`);
  }
  return { core, parts };
}

/** Check every part of a local import before adding it to the player's list. */
export async function checkImportedPackage(base: string) {
  const meta = await readPackage(base);
  const { core, parts } = await loadPublishedCore(meta, base);
  for (const [chapter, url] of Object.entries(parts))
    await loadPublishedPart(meta, chapter, core, url, 'auto');
  return meta;
}

export async function loadPublishedPart(
  meta: CourseMeta,
  chapter: string,
  files: PackFiles,
  url: string,
  priority: RequestPriority,
): Promise<PackFiles> {
  const part = await read(url, 256 * 1024, priority);
  const path = `chapters/${chapter}.json`;
  const island = meta.islands.find((i) => i.chapter === chapter)!.island;
  const quests = `quests/${island}.json`;
  const fields: Record<string, string[]> = {
    [path]: ['quizzes', 'pages', 'voiced', 'cited'],
    [quests]: ['targets', 'scripts', 'beats', 'barks'],
  };
  for (const [key, data] of Object.entries(part)) {
    if (
      !Object.hasOwn(fields, key) ||
      !data ||
      typeof data !== 'object' ||
      Object.keys(data).some((field) => !fields[key].includes(field))
    )
      throw new Error(`Invalid part for ${chapter}`);
  }
  const merged = mergePackPart(files, part);
  const { index, ...content } = merged[path] as ChapterContent & { index: ChapterIndex };
  check(chapterSchema, content, path);
  for (const page of content.pages) {
    const issue =
      (page.explorer && explorerProblem(page.explorer)) || (page.diagram && diagramProblem(page.diagram));
    if (issue) throw new Error(`${page.id}: ${issue}`);
  }
  const q = merged[quests];
  check<IslandQuestsFile>(questsSchema, q, quests);
  checkStations(q, content.quizzes);
  const allowed = new Set(['say', 'page', 'file', 'term', 'quest', 'quiz', 'trial']);
  // Of the game's cues, only the island's own Seal moment and the cheer.
  const cues = new Set([SEAL_CUES[island], 'celebrate']);
  const supported = (step: object) =>
    'cue' in step
      ? Object.keys(step).length === 1 && cues.has(step.cue as string)
      : Object.keys(step).some((k) => allowed.has(k));
  for (const steps of Object.values(q.scripts)) {
    if (!steps.every(supported)) throw new Error(`Unsupported script in ${chapter}`);
  }
  if (JSON.stringify(index) !== JSON.stringify(chapterIndex(content)))
    throw new Error(`Stale part: ${chapter}`);
  return part;
}
