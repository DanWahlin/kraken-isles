import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import sample from '../../examples/trigonometry/topic.json';
import { buildPackage, revision } from '../../tools/topic/build';
import { checkDraft } from '../../tools/topic/topic';
import { LAST_COURSE_KEY, setLastCourse } from '../game/save-keys';
import type { GameBridge, UiState } from '../ui/bridge';
import { CourseSelect } from '../ui/screens/CourseSelect';
import {
  COURSE,
  courseAssetBase,
  DEFAULT_COURSE_ID,
  isDedicatedCourse,
  isPublishedCourse,
  PLAYABLE_COURSES,
  PLAYABLE_IDS,
  readCatalog,
} from './catalog';
import { openCatalog, openPackage } from './published';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const site = 'https://game.test/isles/';
const catalogUrl = `${site}catalog.json`;

function serve(files: Record<string, () => Response>) {
  vi.stubGlobal('location', new URL(site));
  vi.stubGlobal('fetch', async (url: string) => files[url]?.() ?? new Response('', { status: 404 }));
}

describe('the site’s course catalog', () => {
  it('lists nothing for a missing, non-JSON or invalid catalog', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    serve({});
    expect(await readCatalog(catalogUrl)).toEqual([]);
    // A dev server answers an unknown path with its index page.
    serve({ [catalogUrl]: () => new Response('<!doctype html>') });
    expect(await readCatalog(catalogUrl)).toEqual([]);
    serve({
      [catalogUrl]: () => new Response(JSON.stringify({ packages: [{ url: 'http://example.org/' }] })),
    });
    expect(await readCatalog(catalogUrl)).toEqual([]);
    const many = Array.from({ length: 17 }, (_, i) => ({ url: `./c${i}/` }));
    serve({ [catalogUrl]: () => new Response(JSON.stringify({ packages: many })) });
    expect(await readCatalog(catalogUrl)).toEqual([]);
  });

  it('adds each readable package after the built-in courses and keeps their default', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const root = mkdtempSync(join(tmpdir(), 'kraken-catalog-'));
    try {
      const out = join(root, 'package');
      const draft: unknown = structuredClone(sample);
      checkDraft(draft);
      buildPackage(draft, out, revision(draft), false);
      const good = `${site}trig/`;
      const files: Record<string, () => Response> = {
        [catalogUrl]: () =>
          new Response(JSON.stringify({ packages: [{ url: './trig' }, { url: 'https://missing.test/x/' }] })),
        [`${good}course.json`]: () => new Response(readFileSync(join(out, 'course.json'), 'utf8')),
      };
      serve(files);
      const builtIn = PLAYABLE_IDS.slice();
      const defaultCourse = DEFAULT_COURSE_ID;
      const urls = await readCatalog(catalogUrl);
      expect(urls).toEqual([good, 'https://missing.test/x/']);
      await openCatalog(urls);
      expect(PLAYABLE_IDS.slice(0, builtIn.length)).toEqual(builtIn);
      expect(PLAYABLE_IDS).toHaveLength(builtIn.length + 1);
      const id = PLAYABLE_IDS.at(-1)!;
      expect(id).toMatch(new RegExp(`^external-[0-9a-f]{24}-${draft.brief.id}-v`));
      expect(PLAYABLE_COURSES.at(-1)!.id).toBe(id);
      expect(DEFAULT_COURSE_ID).toBe(defaultCourse);
      expect(COURSE.id).toBe(defaultCourse);
      expect(courseAssetBase(id)).toBe(good);
      expect(isPublishedCourse(id) && !isDedicatedCourse(id)).toBe(true);
      expect(warn).toHaveBeenCalledWith(expect.stringContaining('missing.test'), expect.anything());

      // A catalog course is one of the picker's, so its voyage becomes the title's Continue.
      const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
      setLastCourse(storage, id);
      expect(storage.setItem).toHaveBeenCalledWith(LAST_COURSE_KEY, id);

      // Only a course with a saved voyage gets its own Continue; a new voyage starts on its card.
      const state = { course: defaultCourse, savedCourses: [id] } as unknown as UiState;
      const list = renderToStaticMarkup(createElement(CourseSelect, { state, bridge: {} as GameBridge }));
      expect(list).toContain(`data-continue="${id}"`);
      expect(list).not.toContain(`data-continue="${defaultCourse}"`);
      expect(list).toContain('Start or continue');

      // A second listing of the same folder is left out; a dedicated package can't join a catalog.
      await openCatalog([good]);
      expect(PLAYABLE_IDS).toHaveLength(builtIn.length + 1);
      await expect(openPackage(good)).rejects.toThrow('already registered');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
