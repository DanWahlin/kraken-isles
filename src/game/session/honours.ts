import { courseIsland } from '../../course/catalog';
import { VOYAGE } from '../../islands/open';
import { HOME_ISLAND, islandEntry, type IslandId } from '../../islands/registry';
import type { LearnStore } from '../../learn/store';
import type { IslandStream } from '../../world/islands/island-stream';
import type { Brigantine } from '../../world/ship';
import type { Npc } from '../npcs';

type Board = Pick<IslandStream, 'stampBoard'>;

/** The save owns the Seals. Never hold on to a board or a character after its island leaves. */
export function createHonours(
  learn: LearnStore | null,
  cove: { sites: Board; islands: Partial<Record<IslandId, Board>>; ship: Pick<Brigantine, 'setHonours'> },
) {
  const earned = (id: IslandId) => {
    const entry = courseIsland(id);
    return entry?.seal && learn?.progress.has('seals', entry.seal) ? entry : null;
  };
  const stamp = (id: IslandId) => {
    if (!earned(id)) return;
    const owner = id === HOME_ISLAND ? cove.sites : cove.islands[id];
    owner?.stampBoard?.(islandEntry(id).sealPath);
  };
  let count = learn?.progress.data.seals.length;
  const embroider = () => cove.ship.setHonours(VOYAGE.filter((i) => earned(i.id)).map((i) => i.sealPath));
  if (count) embroider();
  const release = learn?.subscribe(() => {
    if (count === learn.progress.data.seals.length) return;
    count = learn.progress.data.seals.length;
    embroider();
    for (const entry of VOYAGE) stamp(entry.id);
  });

  return {
    stamp,
    dispose: () => release?.(),
    /** One islander at the quay welcomes the ship. Leave close greetings to the crowd itself. */
    returnTo(id: IslandId, player: { x: number; z: number }, cast: readonly Npc[]): string | null {
      const memory = earned(id)?.homecoming;
      if (!memory || !learn?.progress.has('arrivals', id)) return null;
      let nearest: Npc | undefined;
      let distance = 22;
      for (const n of cast) {
        if (n.talking || n.spec.clip !== 'idle' || n.spec.patrol || n.spec.orbit) continue;
        const d = Math.hypot(player.x - n.x, player.z - n.z);
        if (d < distance) {
          distance = d;
          nearest = n;
        }
      }
      if (nearest && distance > 5) nearest.character.greet();
      return `Welcome back, ${learn.progress.data.captainName || 'Captain'}. ${memory}`;
    },
  };
}
