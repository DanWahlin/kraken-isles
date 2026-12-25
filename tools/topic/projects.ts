import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import { checkBrief, checkDraft, hash, type Brief, type Draft } from './topic';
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
}

export const packageName = (draft: Draft) => `${draft.brief.id}-v${draft.brief.version}-${revision(draft)}`;
const PACKAGE = /^[a-z][a-z0-9-]{0,49}-v\d+-[0-9a-f]{16}$/;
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

function directories(folder: string, pattern: RegExp) {
  return existsSync(folder)
    ? readdirSync(folder, { withFileTypes: true })
        .filter((f) => f.isDirectory() && pattern.test(f.name))
        .map((f) => f.name)
    : [];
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
  const readBrief = (dir: string) => read<Brief>(join(dir, 'brief.json'));
  function current() {
    const brief = readBrief(workspace);
    const draft = read<Draft>(file('draft'));
    const stamp = hash(JSON.stringify([brief, draft])).slice(0, 24);
    return { brief, draft, stamp };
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
  function write(base: unknown, next: Document) {
    const old = guard(base);
    if (!next.brief || !Array.isArray(next.brief.route))
      throw new Refusal(400, 'A course needs an island list.');
    if (isDeepStrictEqual(next.brief, old.brief) && isDeepStrictEqual(next.draft, old.draft)) return;
    if (old.brief || old.draft) {
      mkdirSync(history, { recursive: true });
      save(join(history, `${Date.now()}-${randomUUID()}.json`), { brief: old.brief, draft: old.draft });
    }
    if (!isDeepStrictEqual(next.draft, old.draft)) {
      if (old.draft) save(file('draft.previous'), old.draft);
      if (next.draft) save(file('draft'), next.draft);
      else if (old.draft) unlinkSync(file('draft'));
    }
    if (!isDeepStrictEqual(next.brief, old.brief)) save(file('brief'), next.brief);
    for (const name of revisions().slice(50)) unlinkSync(join(history, name));
  }
  function restore(base: unknown, name: unknown) {
    if (typeof name !== 'string' || !revisions().includes(name))
      throw new Refusal(404, 'Saved version not found.');
    const snapshot = read<Document>(join(history, name));
    if (!snapshot) throw new Refusal(404, 'Saved version not found.');
    write(base, snapshot);
  }
  function create(doc: Document) {
    const key = randomUUID();
    mkdirSync(join(projects, key, 'packages'), { recursive: true });
    const fresh = project(root, key);
    fresh.write(fresh.current().stamp, doc);
    return key;
  }
  function state() {
    const { brief, draft, stamp } = current();
    const briefError = brief && problem(checkBrief, brief);
    const draftError = draft && problem(checkDraft, draft);
    const valid = draft && !draftError ? draft : null;
    const builds = directories(packages, PACKAGE)
      .map((name) => {
        const folder = join(packages, name);
        const meta = read<{ title: string; version: number }>(join(folder, 'course.json'));
        return {
          name,
          title: meta?.title ?? name,
          version: meta?.version,
          created: statSync(folder).mtimeMs,
        };
      })
      .sort((a, b) => b.created - a.created);
    const courses = ['home', ...directories(projects, PROJECT)]
      .flatMap((key) => {
        const dir = key === 'home' ? root : join(projects, key);
        const path = join(dir, 'brief.json');
        if (!existsSync(path)) return [];
        let b: Brief | null;
        try {
          b = readBrief(dir);
        } catch (error) {
          if (!(error instanceof Refusal)) throw error;
          b = null;
        }
        return [
          {
            key,
            name: b ? b.title || 'Untitled course' : 'Unreadable course',
            island: b?.route?.[0]?.island,
            count: b?.route?.length ?? 0,
            modified: Math.max(
              statSync(path).mtimeMs,
              statSync(join(dir, 'draft.json'), { throwIfNoEntry: false })?.mtimeMs ?? 0,
            ),
          },
        ];
      })
      .sort((a, b) => b.modified - a.modified);
    return {
      id,
      workspace,
      stamp,
      courses,
      brief,
      briefError,
      draft: !!draft,
      document: draft,
      draftError,
      stale: !!draft && !isDeepStrictEqual(brief, draft.brief),
      revision: valid ? revision(valid) : null,
      package: valid ? packageName(valid) : null,
      history: revisions(),
      packages: builds.map((b) => b.name),
      builds,
    };
  }
  return { id, packages, file, create, current, guard, write, restore, state };
}
export type ProjectState = ReturnType<ReturnType<typeof project>['state']>;
