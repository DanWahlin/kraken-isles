import { ISLAND_LIST, type IslandId } from '../../islands/registry';

/** Where you are, musically: the title screen and open sea, ashore on an island, or the opening. */
export type IslandMusic = 'harbour' | IslandId | 'opening';

export interface MusicTrack {
  /** Its name and who made it, for the Logbook's Songbook. */
  readonly title: string;
  readonly by: string;
  /** Base name in public/audio (the player picks `.ogg` or `.m4a`). */
  readonly file: string;
  /** Integrated loudness of the encoded file, printed by tools/music/fetch.sh. */
  readonly lufs: number;
  /** Plays once and stops (a cue), instead of looping. */
  readonly once?: boolean;
  /** Seconds in where the next track may start crossfading in (the end of a phrase). */
  readonly handoff?: number;
}

/**
 * The tracks Dan picked (logged in ASSETS.md and ART_PROVENANCE.md, credited on the Credits screen):
 * the open sea's, each island's theme (its registry entry's `theme`), and the opening's.
 */
export const MUSIC_TRACKS: Readonly<Record<IslandMusic, MusicTrack>> = {
  // "Bamboo Tide", made for the game by Dan with Suno.
  harbour: { title: 'Bamboo Tide', by: 'Dan Wahlin, with Suno', file: 'music_bamboo_tide', lufs: -15.5 },
  ...(Object.fromEntries(ISLAND_LIST.map((e) => [e.id, e.theme])) as Record<IslandId, MusicTrack>),
  // "Island Reveal", made for the opening by Dan with Suno. It starts with the chest's latch; its
  // entrance (6.7 s) lands as the islands pop up, and the island's theme takes over at its phrase end.
  opening: {
    title: 'Island Reveal',
    by: 'Dan Wahlin, with Suno',
    file: 'music_island_reveal',
    lufs: -16.0,
    once: true,
    handoff: 27.6,
  },
};

/** What the music player can play: an island's track, the sea-battle track, or the ending's. */
export type MusicCue = IslandMusic | 'battle' | 'ending';

/**
 * "Brass of the Storm", made for the game by Dan with Suno: the sea-battle track (docs/specs/BATTLES.md).
 * It goes on the Credits screen when the battle ships in the game.
 */
export const BATTLE_TRACK: MusicTrack = {
  title: 'Brass of the Storm',
  by: 'Dan Wahlin, with Suno',
  file: 'music_brass_of_the_storm',
  lufs: -15.8,
};

/**
 * "The Long Light", made for the ending by Dan with Suno: a music box that grows to full orchestra and
 * comes back to the box (docs/specs/PHASE-3-islands-05-07.md §8). It plays once.
 */
export const ENDING_TRACK: MusicTrack = {
  title: 'The Long Light',
  by: 'Dan Wahlin, with Suno',
  file: 'music_the_long_light',
  lufs: -15.4,
  once: true,
};

/** The track for a cue. */
export function trackFor(cue: MusicCue): MusicTrack {
  return cue === 'battle' ? BATTLE_TRACK : cue === 'ending' ? ENDING_TRACK : MUSIC_TRACKS[cue];
}

/** Tracks Dan's keeping for islands still to come: not played yet, so not on the Credits screen. */
export const SPARE_TRACKS = {
  // "Reggae" by Pro Sensory (OpenGameArt, CC0): Anchorage's first track.
  reggae: { title: 'Reggae', by: 'Pro Sensory', file: 'music_reggae', lufs: -12.5 },
} as const satisfies Record<string, MusicTrack>;

/**
 * The loudness every track plays at going into the music bus: the level of the generated score the
 * Music slider and bus trim were tuned against, so the mix stays where Dan set it.
 */
const MUSIC_TARGET_LUFS = -13.7;

/** Linear gain that brings a track to the shared target loudness. */
export function trackGain(track: MusicTrack): number {
  return 10 ** ((MUSIC_TARGET_LUFS - track.lufs) / 20);
}
