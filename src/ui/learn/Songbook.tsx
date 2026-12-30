import { useState } from 'react';
import type { IslandMusic, MusicCue } from '../../audio/music/tracks';
import { songbook } from '../../learn/songbook';
import type { LearnStore } from '../../learn/store';

/** What the Songbook plays its songs with (the game's music, in src/boot/main.ts). */
export interface SongSource {
  /** The song that's on, or null. */
  playing(): MusicCue | null;
  /** Plays a song from its start; null goes back to the music of where you are. */
  play(song: IslandMusic | null): void;
  /** No music can be heard: it's muted, or a slider is at zero. */
  silent(): boolean;
}

/** The Logbook's Songbook tab: each island's song, to play once you've learned it. */
export function SongbookView({ store, songs }: { store: LearnStore; songs: SongSource }) {
  const [on, setOn] = useState(songs.playing);
  const play = (song: IslandMusic | null) => {
    songs.play(song);
    setOn(song);
  };
  return (
    <div className="ci-songbook">
      <p className="ci-songbook-intro">
        Lyra’s songs from each island. A song you start keeps playing after you close the Logbook, until you
        stop it or set sail.
      </p>
      {songs.silent() && (
        <p className="ci-songbook-intro" role="status">
          Your music’s off, so you won’t hear these. You can turn it up in Settings.
        </p>
      )}
      <ul>
        {songbook(store.progress).map((s) => (
          <li key={s.island} className={s.learned ? '' : 'locked'} data-song={s.island}>
            <span>
              <strong>{s.learned ? s.title : 'Not learned yet'}</strong>
              <small>{s.learned ? `${s.place} · ${s.by}` : `You’ll hear this one at ${s.place}.`}</small>
            </span>
            {s.learned && (
              <button
                type="button"
                className={`ci-btn ${on === s.cue ? 'primary' : 'ghost'}`}
                aria-pressed={on === s.cue}
                aria-label={`${on === s.cue ? 'Stop' : 'Play'} ${s.title}`}
                onClick={() => play(on === s.cue ? null : s.cue)}
              >
                {on === s.cue ? '■ Stop' : '▶ Play'}
              </button>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
