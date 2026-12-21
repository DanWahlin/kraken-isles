import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import sample from '../../examples/trigonometry/topic.json';
import { buildPackage, revision } from '../../tools/topic/build';
import { checkDraft } from '../../tools/topic/topic';
import { courseAssetBase, ownPackages, PLAYABLE_IDS, removeOwnPackage } from './catalog';
import { AddCourseError, addPackage, openListedPackages, openOwnPackages } from './published';

// The catalog's state is global: this file adds and removes its own packages (docs/specs/COURSE-PACKS.md §8).

const site = 'https://game.test/isles/';
const host = 'https://topics.test/trig/';
let courseJson = '';
let root = '';

beforeAll(() => {
  root = mkdtempSync(join(tmpdir(), 'kraken-own-'));
  const out = join(root, 'package');
  const draft: unknown = structuredClone(sample);
  checkDraft(draft);
  buildPackage(draft, out, revision(draft), false);
  courseJson = readFileSync(join(out, 'course.json'), 'utf8');
});

afterAll(() => rmSync(root, { recursive: true, force: true }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function serve(files: Record<string, string>) {
  vi.stubGlobal('location', new URL(site));
  vi.stubGlobal('fetch', async (url: string) =>
    url in files ? new Response(files[url]) : new Response('', { status: 404 }),
  );
}

describe('"Add a course" by URL', () => {
  it('refuses a link that isn’t a full http(s) address', async () => {
    serve({});
    for (const typed of [
      '',
      'topics.test/trig/',
      './trig/',
      'ftp://topics.test/trig/',
      'javascript:alert(1)',
    ]) {
      await expect(addPackage(typed)).rejects.toBeInstanceOf(AddCourseError);
    }
    expect(ownPackages()).toEqual([]);
  });

  it('says so when the package can’t be read (missing, or its host doesn’t share it)', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    serve({});
    await expect(addPackage(host)).rejects.toThrow("Couldn't open that course");
    expect(ownPackages()).toEqual([]);
  });

  it('lists a readable package from its folder, once, and takes it off again', async () => {
    serve({ [`${host}course.json`]: courseJson });
    const before = PLAYABLE_IDS.length;
    const { base, course } = await addPackage(`  ${host.slice(0, -1)}  `);
    expect(base).toBe(host);
    expect(PLAYABLE_IDS).toHaveLength(before + 1);
    expect(PLAYABLE_IDS.at(-1)).toBe(course.id);
    expect(courseAssetBase(course.id)).toBe(host);
    expect(ownPackages()).toEqual([{ url: host, id: course.id }]);

    await expect(addPackage(host)).rejects.toThrow('already on your list');

    removeOwnPackage(host);
    expect(ownPackages()).toEqual([]);
    expect(PLAYABLE_IDS).toHaveLength(before);
    expect(PLAYABLE_IDS).not.toContain(course.id);
    // Removed, it can be added again.
    await addPackage(host);
    removeOwnPackage(host);
  });

  it('keeps an added package that can’t be read this visit, so the player can remove it', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    serve({ [`${host}course.json`]: courseJson });
    const before = PLAYABLE_IDS.length;
    const gone = 'https://gone.test/topic/';
    await openOwnPackages([host, gone]);
    expect(ownPackages()).toEqual([
      { url: host, id: PLAYABLE_IDS.at(-1) },
      { url: gone, id: null },
    ]);
    expect(PLAYABLE_IDS).toHaveLength(before + 1);
    removeOwnPackage(gone);
    removeOwnPackage(host);
    expect(ownPackages()).toEqual([]);
    expect(PLAYABLE_IDS).toHaveLength(before);
  });

  it('refuses a package that doesn’t say its islands open as a route', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { voyage, ...rest } = JSON.parse(courseJson) as { voyage?: string };
    expect(voyage).toBe('route');
    serve({ [`${host}course.json`]: JSON.stringify(rest) });
    await expect(addPackage(host)).rejects.toBeInstanceOf(AddCourseError);
    expect(ownPackages()).toEqual([]);
  });

  it('reads the catalog’s packages and the player’s at the same time, within one deadline', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('location', new URL(site));
    const asked: string[] = [];
    // A host that never answers: only the shared deadline ends the wait.
    vi.stubGlobal('fetch', (url: string, init?: RequestInit) => {
      asked.push(url);
      return new Promise<Response>((_, reject) =>
        init?.signal?.addEventListener('abort', () => reject(init.signal!.reason)),
      );
    });
    const before = PLAYABLE_IDS.length;
    const started = performance.now();
    await openListedPackages(['https://slow.test/a/'], [host], 50);
    expect(performance.now() - started).toBeLessThan(1000);
    expect(asked).toEqual(['https://slow.test/a/course.json', `${host}course.json`]);
    expect(PLAYABLE_IDS).toHaveLength(before);
    expect(ownPackages()).toEqual([{ url: host, id: null }]);
    removeOwnPackage(host);
  });
});
