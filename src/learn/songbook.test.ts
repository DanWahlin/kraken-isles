import { afterEach, describe, expect, it } from 'vitest';
import { coursePack, setActiveCourse } from '../course/active';
import { songbook } from './songbook';

type Data = Parameters<typeof songbook>[0]['data'];
const save = (quests: Record<string, string>, arrivals: string[] = []) => ({
  data: { quests, arrivals } as unknown as Data,
});
const learned = (s: ReturnType<typeof save>) => songbook(s).flatMap((e) => (e.learned ? [e.island] : []));
const pack = coursePack();

describe('the Songbook', () => {
  afterEach(() => setActiveCourse(pack));

  it('learns each island’s song with Lyra’s scene there, not by landing', () => {
    const all = songbook(save({}, ['anchorage', 'keelhaven']));
    expect(all).toHaveLength(8);
    expect(all.filter((e) => e.learned)).toEqual([]);
    // Each of the eight has a scene that can be finished.
    for (const { island } of all) {
      const when = pack.quests[island]!.story!.conditions.songLearned!;
      expect(learned(save(when as Record<string, string>)), island).toEqual([island]);
    }
  });

  it('learns a song by landing where the course’s story doesn’t name it', () => {
    const conditions = { ...pack.quests.anchorage!.story!.conditions };
    delete conditions.songLearned;
    const anchorage = { ...pack.quests.anchorage!, story: { ...pack.quests.anchorage!.story!, conditions } };
    setActiveCourse({ ...pack, quests: { ...pack.quests, anchorage } });
    expect(learned(save({}))).toEqual([]);
    expect(learned(save({}, ['anchorage']))).toEqual(['anchorage']);
  });
});
