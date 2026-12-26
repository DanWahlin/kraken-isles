import { MUSIC_TRACKS, type IslandMusic } from '../audio/music/tracks';
import { ISLANDS } from '../game/islands';
import { storyOf, whenHolds } from '../game/story';
import { isIslandId, type IslandId } from '../islands/registry';
import type { Progress } from './progress';
import { chartedIslands } from './store';

/** One line of the Logbook's Songbook: an island of the course and its theme. */
export interface SongbookEntry {
  island: IslandId;
  /** What the music player plays for it. */
  cue: IslandMusic;
  /** The island's name. */
  place: string;
  title: string;
  by: string;
  learned: boolean;
}

/**
 * The course's islands' themes, in the order you sail them. A song is learned with its story's
 * `songLearned` (Lyra's scene there), or by landing there in a course whose story doesn't name it.
 * It's read from the save each time, so an earlier voyage's songs are in at once.
 */
export function songbook({ data }: Pick<Progress, 'data'>): SongbookEntry[] {
  return chartedIslands().flatMap(({ island }) => {
    if (!isIslandId(island)) return [];
    const { name, music: cue } = ISLANDS[island];
    const { title, by } = MUSIC_TRACKS[cue];
    const learnedBy = storyOf(island)?.conditions.songLearned;
    const learned = learnedBy ? whenHolds(learnedBy, data.quests) : data.arrivals.includes(island);
    return [{ island, cue, place: name, title, by, learned }];
  });
}
