export function createProgressWatch(
  seconds: number,
): (observation: {
  t: number;
  step: string;
  milestone: string;
  target?: string;
  distance?: number;
}) => boolean;

export function createQuizMemory(): (question: {
  key: string;
  type: 'multi' | 'ordering';
  rows: { label: string; selected?: boolean; mark?: string | null }[];
  verdict?: string;
}) => number | 'check' | undefined;

export function nextTile(board: {
  gates: string[];
  wheels: string[];
  cells: { label: string; index: number }[][];
}): number | 'open' | undefined;
