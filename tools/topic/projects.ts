import {
  existsSync,
  lstatSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import { checkBrief, checkDraft, checkEditable, draftIssues, hash, type Brief, type Draft } from './topic';
import { revision } from './build';

export class Refusal extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export interface Document {
  brief: Brief;
  draft: Draft | null;
  reviewed?: string[];
}

/** Validate the editor's data shape, not release readiness. Unfinished text is valid here. */
export function editableDocument(brief: unknown, draft: unknown, reviewed: unknown = []): Document {
  let doc: Document;
  try {
    doc = checkEditable(brief, draft);
  } catch (error) {
    throw new Refusal(400, error instanceof Error ? error.message : 'Choose a course plan or draft.');
  }
  if (!Array.isArray(reviewed) || reviewed.some((id) => !doc.draft?.lessons.some((l) => l.island === id)))
    throw new Refusal(400, 'Unknown reviewed island.');
  if (reviewed.length) doc.reviewed = [...new Set(reviewed)];
  return doc;
}

export function readCourse(value: unknown): Document {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new Refusal(400, 'Choose a course plan, draft or Studio backup.');
  if ('source' in value && !('route' in value))
    throw new Refusal(400, 'This is the game manifest. Open topic.json from the same folder instead.');
  if (!('brief' in value)) return editableDocument(value, null);
  if ('draft' in value)
    return editableDocument(value.brief, value.draft, 'reviewed' in value ? value.reviewed : undefined);
  return editableDocument(value.brief, value);
}

export const packageName = (draft: Draft) => `${draft.brief.id}-v${draft.brief.version}-${revision(draft)}`;
const PACKAGE = /^[a-z][a-z0-9-]{0,49}-v\d+-[0-9a-f]{16}(?:-kokoro|-elevenlabs)?$/;
const PROJECT = /^[0-9a-f-]{36}$/;
const SNAPSHOT = /^\d+-[0-9a-f-]{36}\.json$/;

export function save(path: string, value: unknown) {
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(value, null, 2) + '\n');
  renameSync(temp, path);
}

function read<T>(path: string): T | null {
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    throw new Refusal(400, `Cannot read ${path}. Check the file before editing.`);
  }
}

export function problem<T>(check: (value: unknown) => asserts value is T, value: unknown) {
  try {
    check(value);
    return null;
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
}

export function draftStatus(draft: Draft | null) {
  const draftError = draft && problem(checkDraft, draft);
  const issues = draft && draftError ? draftIssues(draft) : [];
  if (draftError && !issues.length) issues.push({ island: 0, tab: 'Lesson', field: '', message: draftError });
  return { draftError, issues, revision: draft && !draftError ? revision(draft) : null };
}

function directories(folder: string, pattern: RegExp) {
  return lstatSync(folder, { throwIfNoEntry: false })?.isDirectory()
    ? readdirSync(folder, { withFileTypes: true })
        .filter((f) => f.isDirectory() && pattern.test(f.name))
        .map((f) => f.name)
    : [];
}

function readDocument(dir: string) {
  const plan = read(join(dir, 'brief.json'));
  const draft = read(join(dir, 'draft.json'));
  if (plan === null && draft === null) return null;
  return editableDocument(plan, draft, read(join(dir, 'reviewed.json')) ?? []);
}

function buildDetails(packages: string, name: string, draft: Draft | null) {
  const folder = join(packages, name);
  const meta = read<{ title: string; version: number; voice?: boolean }>(join(folder, 'course.json'));
  const title = typeof meta?.title === 'string' ? meta.title : undefined;
  // Compare against the saved title without changing the approved draft or its package.
  const titleOnly = !!(
    draft &&
    title &&
    title !== draft.brief.title &&
    name.startsWith(packageName({ ...draft, brief: { ...draft.brief, title } }))
  );
  return { title, titleOnly, version: meta?.version, voice: meta?.voice };
}

function courseCard(dir: string, key: string) {
  const path = join(dir, 'brief.json');
  const plan = statSync(path, { throwIfNoEntry: false });
  if (!plan) return [];
  let doc: Document | null = null;
  try {
    doc = readDocument(dir);
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
  }
  const { brief, draft, reviewed = [] } = doc ?? {};
  const packages = join(dir, 'packages');
  const builds = directories(packages, PACKAGE);
  const latest = builds.sort(
    (a, b) => statSync(join(packages, b)).mtimeMs - statSync(join(packages, a)).mtimeMs,
  )[0];
  const current = draft && isDeepStrictEqual(draft.brief, brief) ? draft : null;
  const currentBuild = !!(current && latest?.startsWith(packageName(current)));
  let previous;
  let buildError = false;
  if (latest && !currentBuild) {
    try {
      previous = buildDetails(packages, latest, current);
    } catch (error) {
      if (!(error instanceof Refusal)) throw error;
      buildError = true;
    }
  }
  const invalid = new Set(current ? draftIssues(current).map((issue) => issue.island) : []);
  return [
    {
      key,
      name: brief ? brief.title || 'Untitled course' : 'Unreadable course',
      island: brief?.route?.[0]?.island,
      count: brief?.route?.length ?? 0,
      minutes: draft?.lessons.reduce((n, l) => n + l.minutes, 0) ?? 0,
      complete: current ? current.lessons.length - invalid.size : 0,
      reviewed: current ? reviewed.length : 0,
      latest,
      hasProposal: existsSync(join(dir, 'agent-changes.json')),
      currentBuild,
      buildError,
      playTitle: previous?.title ?? (currentBuild ? brief?.title : undefined),
      titleOnly: previous?.titleOnly ?? false,
      modified: Math.max(
        plan.mtimeMs,
        ...['draft.json', 'reviewed.json', 'agent-changes.json'].map(
          (file) => statSync(join(dir, file), { throwIfNoEntry: false })?.mtimeMs ?? 0,
        ),
      ),
    },
  ];
}

function library(folder: string) {
  return directories(folder, PROJECT).flatMap((key) => courseCard(join(folder, key), key));
}

function ensureFolder(dir: string) {
  if (!existsSync(dir)) mkdirSync(dir);
  if (!lstatSync(dir).isDirectory()) throw new Refusal(409, 'Expected a local Studio folder.');
}

// The original course shares the workspace root with every other project. Move only Studio files.
function moveOriginal(root: string, destination: string) {
  const files = [
    'brief.json',
    'draft.json',
    'draft.approved.json',
    'draft.previous.json',
    'reviewed.json',
    'agent-changes.json',
    'benchmark.json',
    'evaluations',
  ];
  const snapshots = join(root, 'history');
  if (lstatSync(snapshots, { throwIfNoEntry: false })?.isDirectory())
    for (const name of readdirSync(snapshots)) if (SNAPSHOT.test(name)) files.push(join('history', name));
  for (const name of directories(join(root, 'packages'), PACKAGE)) files.push(join('packages', name));
  mkdirSync(destination);
  const moved: string[] = [];
  try {
    mkdirSync(join(destination, 'packages'));
    mkdirSync(join(destination, 'history'));
    for (const file of files) {
      if (!existsSync(join(root, file))) continue;
      renameSync(join(root, file), join(destination, file));
      moved.push(file);
    }
  } catch (error) {
    for (const file of moved.reverse()) renameSync(join(destination, file), join(root, file));
    throw error;
  }
}

export function changeTrash(
  root: string,
  action: 'trash' | 'restore' | 'delete',
  key: string,
  modified: unknown,
) {
  const projects = join(root, 'projects');
  const trash = join(root, '.trash');
  const from = action === 'trash' ? projects : trash;
  const original = action === 'trash' && key === 'home';
  if (!original && !directories(from, PROJECT).includes(key)) throw new Refusal(404, 'Course not found.');
  const source = original ? root : join(from, key);
  const [card] = courseCard(source, key);
  if (!card || card.modified !== modified)
    throw new Refusal(409, 'The course changed. Refresh the library and try again.');
  if (action === 'delete') {
    rmSync(source, { recursive: true });
    return;
  }
  const to = action === 'trash' ? trash : projects;
  ensureFolder(to);
  const destination = join(to, original ? randomUUID() : key);
  if (lstatSync(destination, { throwIfNoEntry: false }))
    throw new Refusal(409, 'Another course already uses this folder.');
  if (original) moveOriginal(root, destination);
  else renameSync(source, destination);
}

/** An existing workspace stays in place. Further projects have opaque folder names, not user-supplied paths. */
export function project(root: string, id: string) {
  const projects = join(root, 'projects');
  if (id !== 'home' && !directories(projects, PROJECT).includes(id))
    throw new Refusal(404, 'Course not found.');
  const workspace = id === 'home' ? root : join(projects, id);
  const packages = join(workspace, 'packages');
  const history = join(workspace, 'history');
  const file = (name: string) => join(workspace, `${name}.json`);
  function current(doc = readDocument(workspace)) {
    const { brief = null, draft = null, reviewed = [] } = doc ?? {};
    const stamp = hash(JSON.stringify([brief, draft, reviewed])).slice(0, 24);
    return { brief, draft, stamp, reviewed, stale: !!draft && !isDeepStrictEqual(brief, draft.brief) };
  }
  function revisions() {
    return existsSync(history)
      ? readdirSync(history)
          .filter((name) => SNAPSHOT.test(name))
          .sort()
          .reverse()
      : [];
  }
  function guard(base: unknown) {
    const now = current();
    if (base !== now.stamp)
      throw new Refusal(
        409,
        'This course changed in another tab. Download your edits or save a copy before reloading.',
      );
    return now;
  }
  function write(base: unknown, input: { brief: unknown; draft: unknown; reviewed?: unknown }) {
    const old = guard(base);
    const next = editableDocument(input.brief, input.draft, input.reviewed);
    const reviewed = next.reviewed ?? [];
    const planChanged = !isDeepStrictEqual(next.brief, old.brief);
    const draftChanged = !isDeepStrictEqual(next.draft, old.draft);
    const marksChanged = !isDeepStrictEqual(reviewed, old.reviewed);
    if (!planChanged && !draftChanged && !marksChanged) return;
    if (old.brief || old.draft) {
      mkdirSync(history, { recursive: true });
      save(join(history, `${Date.now()}-${randomUUID()}.json`), {
        brief: old.brief,
        draft: old.draft,
        reviewed: old.reviewed,
      });
    }
    if (draftChanged) {
      if (old.draft) save(file('draft.previous'), old.draft);
      if (next.draft) save(file('draft'), next.draft);
      else if (old.draft) unlinkSync(file('draft'));
    }
    if (planChanged) save(file('brief'), next.brief);
    if (marksChanged) save(file('reviewed'), reviewed);
    for (const name of revisions().slice(50)) unlinkSync(join(history, name));
  }
  function restore(base: unknown, name: unknown) {
    write(base, snapshot(name));
  }
  function snapshot(name: unknown) {
    if (typeof name !== 'string' || !revisions().includes(name))
      throw new Refusal(404, 'Saved version not found.');
    const snapshot = read<Document>(join(history, name));
    if (!snapshot) throw new Refusal(404, 'Saved version not found.');
    return snapshot;
  }
  function create(doc: Document) {
    const key = randomUUID();
    ensureFolder(projects);
    mkdirSync(join(projects, key, 'packages'), { recursive: true });
    const fresh = project(root, key);
    try {
      fresh.write(fresh.current().stamp, doc);
    } catch (error) {
      rmSync(join(projects, key), { recursive: true, force: true });
      throw error;
    }
    return key;
  }
  function buildFolder(name: unknown) {
    if (typeof name !== 'string' || !PACKAGE.test(name) || !directories(packages, PACKAGE).includes(name))
      throw new Refusal(404, 'Build the package first.');
    return join(packages, name);
  }
  function courses() {
    return [...courseCard(root, 'home'), ...library(projects)].sort((a, b) => b.modified - a.modified);
  }
  function state(view: 'editor' | 'library' | 'all' = 'editor') {
    // Opening the library must not depend on a readable legacy project in its root.
    const libraryOnly = view === 'library';
    const { brief, draft, stamp, reviewed, stale } = libraryOnly ? current(null) : current();
    const briefError = brief && problem(checkBrief, brief);
    const status = draftStatus(draft);
    const builds = (libraryOnly ? [] : directories(packages, PACKAGE))
      .map((name) => {
        const meta = buildDetails(packages, name, stale ? null : draft);
        return {
          name,
          title: meta.title ?? name,
          titleOnly: meta.titleOnly,
          version: meta.version,
          audio: name.endsWith('-kokoro')
            ? 'Kokoro'
            : name.endsWith('-elevenlabs')
              ? 'ElevenLabs'
              : meta.voice
                ? 'Recorded voices'
                : 'Captions',
          created: statSync(join(packages, name)).mtimeMs,
        };
      })
      .sort((a, b) => b.created - a.created);
    return {
      id,
      workspace,
      stamp,
      courses: view === 'editor' ? [] : courses(),
      trash: view === 'editor' ? [] : library(join(root, '.trash')),
      brief,
      briefError,
      document: draft,
      draftError: status.draftError,
      issues: status.issues,
      reviewed,
      stale,
      revision: stale ? null : status.revision,
      package: !stale && draft && status.revision ? packageName(draft) : null,
      history: libraryOnly ? [] : revisions(),
      packages: builds.map((b) => b.name),
      builds,
    };
  }
  return {
    id,
    workspace,
    packages,
    file,
    create,
    current,
    guard,
    write,
    restore,
    snapshot,
    state,
    buildFolder,
    courses,
  };
}
export type ProjectState = ReturnType<ReturnType<typeof project>['state']>;
