import type { ChartIsland } from '../bridge';
import { chapterParts } from './archipelago';
import { statusLabel } from './ArchipelagoMap';
import { courseIsland } from '../../course/catalog';
import { IslandSeal } from '../components/IslandSeal';

/** The chart's side card for one island: what the chapter teaches and whether you can go there. */
export function IslandCard({
  island,
  islands,
  seals = [],
  onOpen,
  onTravel = null,
}: {
  island: ChartIsland;
  islands: readonly ChartIsland[];
  /** Seals the captain has earned. */
  seals?: readonly string[];
  onOpen: () => void;
  /** Fast travel to a charted island you're not on (null from the title, with no voyage yet). */
  onTravel?: (() => void) | null;
}) {
  const { num, title } = chapterParts(island.chapter);
  const index = islands.findIndex((i) => i.id === island.id);
  const before = index > 0 ? islands[index - 1]! : null;
  const prev = before ? chapterParts(before.chapter).num : null;
  const prevSealed = !!before?.seal && seals.includes(before.seal);
  const earned = island.seal && seals.includes(island.seal);
  return (
    <aside className={`ci-island-card ${island.status}`} aria-live="polite">
      <header>
        <span className="num" aria-hidden="true">
          {earned ? <IslandSeal island={island.id} size={30} /> : num}
        </span>
        <div>
          <p className="eyebrow">
            Chapter {num} · ~{island.minutes} min
          </p>
          <h3>{island.name}</h3>
        </div>
      </header>
      <p className="topic">{title}</p>
      <span className={`status ${island.status}`}>{statusLabel(island.status)}</span>
      {earned && <strong className="ci-earned-seal">{island.seal} earned</strong>}
      <p className="blurb">{(earned && courseIsland(island.id)?.homecoming) || island.blurb}</p>
      <h4>What you’ll learn</h4>
      <ul>
        {island.topics.map((t) => (
          <li key={t}>{t}</li>
        ))}
      </ul>
      {island.status === 'locked' ? (
        <p className="hint">
          {prevSealed
            ? `You’ve earned the ${before!.seal}. These waters are still being charted, so check back soon.`
            : prev
              ? `Finish Chapter ${prev} to set a course here.`
              : 'Not charted yet.'}
        </p>
      ) : island.status === 'visited' && onTravel ? (
        <button onClick={onTravel}>Travel to {island.name}</button>
      ) : island.id === 'anchorage' ? (
        <button onClick={onOpen}>Open island chart</button>
      ) : null}
    </aside>
  );
}
