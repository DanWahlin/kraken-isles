import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import sample from '../../examples/trigonometry/topic.json';
import { buildPackage, revision } from '../../tools/topic/build';
import { compile } from '../../tools/topic/compile';
import { assembleDraft, atlas, checkDraft, readCopilotResponse } from '../../tools/topic/topic';
import { LAST_COURSE_KEY, setLastCourse } from '../game/save-keys';
import { islandOpen, noteIslandStory } from '../islands/open';
import { coursePack } from './active';
import { COURSE, courseVoiceBase, packageBase } from './catalog';
import { activateCourse, loadIslandPart } from './load';
import { openPackage } from './published';

afterEach(() => vi.unstubAllGlobals());

describe('authoring and opening an independent course', () => {
  it('keeps the author’s brief and reads only the final complete AI message', () => {
    const draft: unknown = structuredClone(sample);
    checkDraft(draft);
    const content = JSON.stringify({ ...draft, brief: { id: 'not-the-approved-brief' } });
    const response = [
      { type: 'assistant.message', data: { content: 'One moment' } },
      { type: 'assistant.message', data: { content: '```json\n' + content + '\n```' } },
      { type: 'result', data: {} },
    ]
      .map((event) => JSON.stringify(event))
      .join('\n');
    expect(assembleDraft(draft.brief, readCopilotResponse(response))).toEqual(sample);
    expect(() => readCopilotResponse('')).toThrow('no course draft');
  });

  it('requires the planned goal, host, assessment and exact reviewed revision', () => {
    const draft: unknown = structuredClone(sample);
    checkDraft(draft);
    draft.lessons.at(-1)!.tasks[0].goal = 'extra';
    expect(() => checkDraft(draft)).toThrow('height');
    draft.lessons.at(-1)!.tasks[0].goal = 'height';
    draft.brief.route.at(-1)!.goals[0].site = 'crane';
    expect(() => checkDraft(draft)).toThrow('crane');
    draft.brief.route.at(-1)!.goals[0].site = 'the-lever';
    const question = draft.lessons[0].tasks[0].practice;
    if (question.type !== 'mc') throw new Error('Expected a choice question');
    question.answer = 'missing';
    expect(() => checkDraft(draft)).toThrow('answer key');
    const valid: unknown = structuredClone(sample);
    checkDraft(valid);
    const reviewed = revision(valid);
    valid.lessons[0].tasks[0].dialogue += ' Another line.';
    expect(() => buildPackage(valid, 'unused', reviewed, true)).toThrow('Review');
  });

  it('accepts an exact AI echo of a reading but does not approve changes to the brief', () => {
    const draft: unknown = structuredClone(sample);
    checkDraft(draft);
    const response = (variants: unknown) => {
      const copy = structuredClone(draft);
      Object.assign(copy.lessons.at(-1)!.tasks[0].practice, { variants });
      return assembleDraft(draft.brief, copy);
    };
    expect(response(draft.brief.route.at(-1)!.goals[0].puzzle!.variants)).toEqual(sample);
    expect(() => checkDraft(response([{ distance: 12, angle: 44 }]))).toThrow('variants');
  });

  it('rejects invalid package locations before making requests', () => {
    vi.stubGlobal('location', new URL('https://game.test/isles/'));
    expect(packageBase('./pilot')).toBe('https://game.test/isles/pilot/');
    for (const url of ['', 'data:,test', 'http://example.org', 'https://user@example.org', '/?token=a'])
      expect(() => packageBase(url)).toThrow();
  });

  it('introduces the course: its about from the brief, and why and the route in the briefing', () => {
    const root = mkdtempSync(join(tmpdir(), 'kraken-topics-'));
    try {
      const draft: unknown = structuredClone(sample);
      checkDraft(draft);
      const { brief } = draft;
      const { meta, lines } = compile(draft, root);
      expect(meta.about).toEqual({
        why: brief.why,
        learn: brief.route.flatMap((r) => r.goals.map((g) => g.objective)).slice(0, 6),
        audience: brief.audience,
      });
      const text = (id: string) => lines.find((l) => l.id === id)?.text;
      expect(meta.hooks.briefing.lines.map(text)).toEqual([
        draft.briefing,
        brief.why,
        "There are 8 islands on our chart: Anchorage Cay, Port Meridian, Thousand-Bough Isle, Keelhaven, Guildcrest, Sunspire Sands, Inkwell Bluffs, then Tidewheel Caldera. Finish an island's quests to earn its Seal.",
      ]);
      delete draft.brief.why;
      const plain = compile(draft, join(root, 'plain')).meta;
      expect(plain.about?.why).toBeUndefined();
      expect(plain.hooks.briefing.lines).toHaveLength(2);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  it('loads a reversed route, validates speech-free assets and loads each island on demand', async () => {
    const root = mkdtempSync(join(tmpdir(), 'kraken-topics-'));
    try {
      const out = join(root, 'package');
      const draft: unknown = structuredClone(sample);
      checkDraft(draft);
      const places = atlas.slice().reverse();
      const goal = draft.brief.route[0].goals[0];
      const lesson = draft.lessons[0];
      lesson.sections[3].figure = draft.lessons.at(-1)!.sections[0].figure;
      draft.brief.route = places.map(({ island, instructors }, i) => ({
        island,
        goals: [
          { activity: goal.activity, objective: goal.objective, id: `goal${i}`, npc: instructors[0].id },
        ],
      }));
      draft.lessons = places.map(({ island }, i) => ({
        ...lesson,
        island,
        tasks: [{ ...lesson.tasks[0], goal: `goal${i}` }],
      }));
      buildPackage(draft, out, revision(draft), false);
      expect(() => buildPackage(draft, out, revision(draft), false)).toThrow('already exists');
      const requests: string[] = [];
      let tamper: ((text: string) => string) | null = null;
      vi.stubGlobal('location', new URL('https://game.test/isles/'));
      const base = 'https://courses.test/survey/';
      vi.stubGlobal('fetch', async (url: string) => {
        expect(url.startsWith(base)).toBe(true);
        const file = url.slice(base.length);
        requests.push(file);
        const text = readFileSync(join(out, file), 'utf8');
        return new Response(tamper && file.startsWith('parts/') ? tamper(text) : text);
      });
      await openPackage(base);
      expect(requests).toEqual(['course.json']);
      expect(COURSE.id).not.toBe(draft.brief.id);
      expect(courseVoiceBase()).toBe(`${base}voice/`);
      const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
      setLastCourse(storage, COURSE.id);
      expect(storage.setItem).not.toHaveBeenCalledWith(LAST_COURSE_KEY, COURSE.id);
      const pack = await activateCourse(COURSE.id, { islands: [places[0].island] });
      expect(requests).toEqual(['course.json', 'core.json', `parts/${pack.chapters[0].chapter}.json`]);
      // A package plays only its island's own Seal and the cheer, not the game's other cues.
      tamper = (text) => text.replace('"cue":"celebrate"', '"cue":"tw-ending","certificateAfter":true');
      await expect(loadIslandPart(places[1].island)).rejects.toThrow('Unsupported script');
      tamper = null;
      requests.pop();
      expect(pack.chapters[1].pages).toEqual([]);
      expect(Object.keys(pack.puzzles)).toHaveLength(atlas.flatMap((p) => p.sites).length);
      expect(Object.values(pack.puzzles).every((p) => p.disabled)).toBe(true);
      const seals: string[] = [];
      for (const [i, { island }] of places.entries()) {
        noteIslandStory(() => false, seals);
        expect(islandOpen(island)).toBe(true);
        if (places[i + 1]) expect(islandOpen(places[i + 1].island)).toBe(false);
        await loadIslandPart(island);
        const chapter = coursePack().chapters[i];
        expect(chapter.quizzes).toHaveLength(2);
        expect(chapter.pages[3].figure?.station).toBe(80);
        expect(chapter.trials[0].items).toEqual([chapter.quizzes[1].id]);
        seals.push(chapter.trials[0].reward.seal);
      }
      expect(requests).toHaveLength(2 + places.length);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 30000);
});
