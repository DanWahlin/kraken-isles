import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import schema from '../../../courses/schemas/course.schema.json';
import { COURSE, usePublishedCourse, type CourseMeta } from '../../course/catalog';
import { DEFAULT_SETTINGS, type GameBridge, type UiState } from '../../ui/bridge';
import { StarfishLog } from '../../ui/learn/Starfish';
import { CourseSelect } from '../../ui/screens/CourseSelect';
import { CreditsScreen } from '../../ui/screens/CreditsScreen';
import { SettingsScreen } from '../../ui/screens/SettingsScreen';
import { validate } from '../../util/json-schema';
import { courseUrl } from '../content/index';
import { COURSE_HOME_URL } from '../course-board';
import { LearnStore } from '../store';
import { chapterUrl } from './chapters';
import {
  chapterResolvers,
  courseRef,
  loadCatalog,
  loadGlossary,
  resetCourseSource,
  resolveSection,
} from './source';

const base = 'https://example.test/lessons/';
const chapter = '00-lesson';
const source = {
  kind: 'bundled',
  license: 'CC0',
  copyright: 'The Academy',
  chapters: [{ id: chapter, short: 'ch00', title: 'Tides' }],
  appendices: ['tables'],
} as const;
const meta: CourseMeta = {
  id: 'navigation',
  title: 'Navigation',
  description: 'Navigate the shallows.',
  tagline: 'Follow the tide.',
  language: 'en',
  version: 1,
  source,
  voyage: 'route',
  voice: false,
  islands: [{ island: 'anchorage', chapter, label: '00 · Tides', minutes: 10, topics: ['High tide'] }],
  hooks: COURSE.hooks,
};

describe('a bundled course', () => {
  beforeAll(() => usePublishedCourse(meta, base));
  afterEach(() => {
    resetCourseSource();
    vi.unstubAllGlobals();
  });

  it('accepts bundled documents without conflating them with repository sources', () => {
    expect(validate(schema, meta)).toEqual([]);
    for (const extra of [{ kind: 'github' }, { repo: 'a/b' }, { ref: 'main' }])
      expect(validate(schema, { ...meta, source: { ...source, ...extra } })).not.toEqual([]);
  });

  it('reads only package documents, even with a pinned ref, and links to the same files', async () => {
    const read = vi.fn(
      async (url: string) =>
        new Response('## High tide\n\nWatch the shallows.', { status: url.startsWith(base) ? 200 : 404 }),
    );
    vi.stubGlobal('fetch', read);
    vi.stubGlobal('location', { search: '?course=abc1234' });
    const lesson = `${base}course/ch00/README.md`;
    const ref = { chapter, anchor: 'high-tide', hash: '123456abcdef' };
    expect(courseRef()).toBeNull();
    expect((await loadCatalog())[0]?.url).toBe(lesson);
    expect(await resolveSection(chapter, ref.anchor)).toMatchObject({
      origin: 'snapshot',
      section: { title: 'High tide' },
      href: `${lesson}#high-tide`,
    });
    expect(courseUrl(ref)).toBe(`${lesson}#high-tide`);
    expect(COURSE_HOME_URL).toBe(`${base}course/README.md`);
    expect((await loadGlossary()).origin).toBe('snapshot');
    expect(read.mock.calls.map((call) => call[0])).toEqual([lesson, `${base}course/GLOSSARY.md`]);
    const links = chapterResolvers(chapter, 'snapshot');
    expect(links.link('#high-tide')).toBe(`${lesson}#high-tide`);
    expect(links.link('../appendices/tables.md')).toBe(chapterUrl('appendix:tables'));
    expect(links.image('assets/map.webp')).toBe(`${base}course/ch00/map.webp`);
    expect(links.image('https://github.com/other/image.webp')).toBeNull();
  });

  it('does not offer GitHub checks or setup, and shares the package home', async () => {
    const store = new LearnStore();
    store.setGithubChecks(true);
    expect(store.getState().githubChecks).toBe(false);
    await expect(store.askFork('logbook')).resolves.toBeNull();
    await expect(store.askSetup('os', 'logbook')).resolves.toBe(false);
    store.openBadge('course');
    expect(store.getState().badge?.courseUrl).toBe(`${base}course/README.md`);
  });

  it('shows this course’s credits, settings and collectibles without unrelated course help', () => {
    const bridge = {
      setOs: vi.fn(),
      renderResolution: () => ({ scale: 1, width: 800, height: 600 }),
    } as unknown as GameBridge;
    const state = {
      settings: DEFAULT_SETTINGS,
      graphics: { tier: 'medium', autoTier: 'medium', maxRenderScale: 1 },
      hasSave: true,
      learn: {},
    } as UiState;
    const screens = [
      createElement(CourseSelect, { state, bridge }),
      createElement(CreditsScreen, { bridge }),
      createElement(SettingsScreen, { state, bridge }),
      createElement(StarfishLog, { found: [], here: 'anchorage' }),
    ]
      .map((element) => renderToStaticMarkup(element))
      .join('');
    expect(screens).toContain(`${base}course/README.md`);
    expect(screens).toContain('The Academy');
    expect(screens).toContain('Anchorage Cay');
    expect(screens).not.toMatch(/GitHub|Copilot|Your computer|Model Market|Port Meridian|undefined/);
  });
});
