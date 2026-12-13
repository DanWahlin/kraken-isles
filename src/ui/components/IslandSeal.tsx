import { islandEntry, isIslandId } from '../../islands/registry';

/** The same engraving as the town notice board and the certificate. The adjacent text names it. */
export function IslandSeal({ island, size }: { island: string; size: number }) {
  if (!isIslandId(island)) return null;
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 40 40"
      aria-hidden="true"
      style={{ verticalAlign: 'middle' }}
    >
      <path
        d={islandEntry(island).sealPath}
        stroke="currentColor"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  );
}
