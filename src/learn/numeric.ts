import type { NumericQuiz } from './types';

/** The field supplies the unit. A typed suffix must match it, including case. */
export function numericValue(q: NumericQuiz, value: string): number | null {
  if (
    typeof value !== 'string' ||
    !Number.isInteger(q.decimals) ||
    q.decimals < 0 ||
    q.decimals > 6 ||
    !q.unit.trim()
  )
    return null;
  // A decimal comma counts as a decimal point (many keyboards' decimal key types one).
  const match = /^([+-]?\d+(?:[.,](\d+))?)\s*(.*)$/.exec(value.trim());
  if (!match || (match[2]?.length ?? 0) !== q.decimals || (match[3] && match[3] !== q.unit)) return null;
  const n = Number(match[1].replace(',', '.'));
  // Don't round an overlong input onto a nearby answer when converting it to a JS number.
  return Math.abs(n) * 10 ** q.decimals <= Number.MAX_SAFE_INTEGER ? n : null;
}

export function numericCorrect(q: NumericQuiz, value: string): boolean {
  const n = numericValue(q, value);
  if (n === null || !Number.isFinite(q.answer) || !Number.isFinite(q.tolerance) || q.tolerance < 0)
    return false;
  if (q.tolerance === 0) return n === q.answer;
  // Include the endpoints even when subtraction rounds outwards (e.g. 1.1 - 1).
  const rounding = Number.EPSILON * Math.max(Math.abs(n), Math.abs(q.answer));
  return Math.abs(n - q.answer) <= q.tolerance + rounding;
}
