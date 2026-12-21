import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { coursePack, setActiveCourse } from '../course/active';
import { selectCourse, usePublishedCourse, type CourseMeta } from '../course/catalog';
import type { IslandQuests } from '../course/pack';
import { GAME_PUZZLES } from '../course/puzzles';
import { TIERS } from '../engine/quality';
import { islandOpen, nextPortOpen, noteIslandStory, routeDestination } from '../islands/open';
import { ISLAND_LIST, type IslandId } from '../islands/registry';
import { artPoint } from '../opening/chart-map';
import { createCrane } from '../world/sites/crane';
import { installCanvasStub, kit } from '../world/sites/site-test-support';
import { pendingBattle } from './battles';
import { buildChart } from './chart';
import { compassGoals, SHIP_TARGET } from './compass-goals';
import { currentQuest, npcScript } from './cove-quests';
import { guildcrestNpcScript } from './guildcrest-quests';
import { INKWELL_QUESTS } from './inkwell-quests';
import { ISLANDS, openIslands } from './islands';
import { keelhavenNpcScript } from './keelhaven-quests';
import { meridianNpcScript } from './meridian-quests';
import { storyHolds } from './story';
import { SUNSPIRE_QUESTS } from './sunspire-quests';
import { thousandBoughNpcScript } from './thousand-bough-quests';
import { TIDEWHEEL_QUESTS } from './tidewheel-quests';

const original = coursePack();
const meta: CourseMeta = {
  ...original.meta,
  id: 'route-test',
  source: { ...original.meta.source, kind: 'bundled' },
  voyage: 'route',
  hooks: { ...original.meta.hooks, battles: {}, setPieces: {}, islands: {}, npcVoiced: {} },
};
const games = new Map(await Promise.all(ISLAND_LIST.map(async (e) => [e.id, await e.code()] as const)));
const scripts = {
  anchorage: npcScript,
  meridian: meridianNpcScript,
  'thousand-bough': thousandBoughNpcScript,
  keelhaven: keelhavenNpcScript,
  guildcrest: guildcrestNpcScript,
  sunspire: SUNSPIRE_QUESTS.npcScript,
  inkwell: INKWELL_QUESTS.npcScript,
  tidewheel: TIDEWHEEL_QUESTS.npcScript,
};

beforeAll(() => {
  usePublishedCourse(meta, './');
  selectCourse(original.id);
  installCanvasStub();
});
afterEach(() => setActiveCourse(original));

function start(route: IslandId[], stubs: boolean) {
  const quests: Record<string, IslandQuests> = {};
  meta.islands = route.map((island, i) => {
    const chapter = `lesson${i}`;
    const id = `${chapter}.0`;
    const npc = games.get(island)!.cast(new Proxy({}, { get: () => ({ x: 0, z: 0 }) }))[0]!;
    quests[island] = {
      island,
      tracker: { chapter, goal: 'Meet your guide', next: 'Done', nextSail: 'Sail on' },
      quests: [{ id, task: 'Talk', title: 'Lesson', steps: { start: 'Talk', done: 'Done' } }],
      targets: { [`${id}:start`]: { ids: [`npc:${npc.id}`], label: npc.name } },
      scripts: { lesson: [{ trial: `${chapter}.trial` }, { quest: id, step: 'done' }] },
      beats: [{ npc: npc.id, script: 'lesson', when: { [id]: [null, 'start'] } }],
      story: { conditions: { sealed: { [id]: 'done' } }, events: {} },
      barks: {},
    };
    return { island, chapter, label: chapter, minutes: 5, topics: [], seal: `Seal ${i}` };
  });
  const puzzles = stubs
    ? Object.fromEntries(
        Object.entries(GAME_PUZZLES).map(([id, mechanic]) => [id, { id, mechanic, disabled: true }]),
      )
    : {};
  setActiveCourse({ ...original, id: meta.id, meta, quests, puzzles, chapters: [], index: [] });
  noteIslandStory(() => false, []);
}

describe('a bundled lesson voyage', () => {
  it('starts at its only port, without a home chapter or any puzzle files', () => {
    start(['meridian'], false);
    expect(currentQuest({})).toBeNull();
    expect(npcScript('nell', {})).toBeNull();
    expect(islandOpen('anchorage')).toBe(false);
    expect(buildChart({}, null).islands).toMatchObject([{ id: 'meridian', status: 'current' }]);
    expect(artPoint('anchorage')).not.toEqual(artPoint('meridian'));
    const crane = createCrane({ kit: kit(), tier: TIERS.lite });
    crane.update(1 / 60, 0);
    crane.dispose();
  });

  it('uses the preceding Seal, not registry gates or dev mode, for sailing, chart and return visits', () => {
    const route = [...ISLAND_LIST].reverse().map((port) => port.id);
    start(route, true);
    const q: Record<string, string> = {};
    const seals: string[] = [];
    for (const [i, island] of route.entries()) {
      expect(routeDestination()).toBe(island);
      expect(openIslands().map((p) => p.id)).toEqual(route.slice(0, i + 1));
      const quests = games.get(island)!.quests;
      const target = compassGoals(quests, q).main!;
      expect(target.ids[0]).toMatch(/^npc:/);
      const npc = target.ids[0]!.slice(4);
      expect(scripts[island](npc, q)?.steps[0]).toEqual({ trial: `lesson${i}.trial` });
      q[`lesson${i}.0`] = 'done';
      expect(storyHolds(island, 'sealed', q)).toBe(true);
      expect(compassGoals(quests, q).main).toEqual(SHIP_TARGET);
      noteIslandStory(() => true, seals);
      expect(nextPortOpen(island)).toBe(false);
      seals.push(`Seal ${i}`);
      expect(nextPortOpen(island)).toBe(i < route.length - 1);
      expect(pendingBattle(island, q, new Set(), ISLANDS)).toBeNull();
    }
    // At the title the saved Seals, not the last session's gates, determine travel status.
    const chart = buildChart({}, null, route[0], ['Seal 0']);
    expect(chart.islands.map((p) => p.id)).toEqual(route);
    expect(chart.islands.map((p) => p.status)).toEqual(['current', 'visited', ...Array(6).fill('locked')]);
  });
});
