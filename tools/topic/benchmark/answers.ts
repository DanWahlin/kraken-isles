import { z } from 'zod';

const text = z.string().trim().min(1);

/** How a new problem is marked. Each type works for any subject. */
export const answerSchema = z.discriminatedUnion('type', [
  z
    .strictObject({
      type: z.literal('number'),
      value: z.number().finite(),
      /** Absolute tolerance. Default: the response rounds to `value` at its decimal places. */
      tolerance: z.number().nonnegative().optional(),
      unit: text.optional(),
      /** More accepted spellings of `unit`. Common units already include their names. */
      aliases: z.array(text).optional(),
      /** Refuse a bare number when `unit` is set. */
      requireUnit: z.boolean().optional(),
    })
    .describe('A number, optionally with a unit. Scientific notation is accepted.'),
  z
    .strictObject({
      type: z.literal('choice'),
      options: z.array(text).min(2).max(8),
      correct: text,
    })
    .describe('One option, shown to the learner. The response is the exact option text.'),
  z
    .strictObject({ type: z.literal('text'), accept: z.array(text).min(1) })
    .describe('A short answer that must equal one accepted form, ignoring case and spacing.'),
  z
    .strictObject({
      type: z.literal('rubric'),
      criteria: z
        .array(z.strictObject({ label: text, any: z.array(text).min(1) }))
        .min(1)
        .max(6),
      /** Criteria required. Default: all. */
      pass: z.number().int().positive().optional(),
      /** Misconception phrases. Any match marks the response wrong. */
      reject: z.array(text).optional(),
    })
    .describe(
      'A short explanation. Each criterion is met when the response contains one of its phrases. Approximate: review every rubric result.',
    ),
]);
export type Answer = z.infer<typeof answerSchema>;

export function checkAnswer(answer: Answer) {
  const options = answer.type === 'choice' ? answer.options.map(normalize) : [];
  if (answer.type === 'choice' && new Set(options).size !== options.length)
    throw new Error('Choice options must differ.');
  if (answer.type === 'choice' && !options.includes(normalize(answer.correct)))
    throw new Error(`The correct choice is not an option: ${answer.correct}`);
  if (answer.type === 'rubric' && (answer.pass ?? 0) > answer.criteria.length)
    throw new Error('A rubric cannot require more criteria than it has.');
}

/** Case, spacing, minus signs and a closing full stop do not change a short answer. */
export function normalize(s: string) {
  return s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[−–—]/g, '-')
    .replace(/\s+/g, ' ')
    .replace(/\s*,\s*/g, ',')
    .trim()
    .replace(/\.$/, '')
    .trim();
}

// Accepted names of common units. A benchmark can add more with `aliases`.
const UNIT_NAMES: string[][] = [
  ['°', 'deg', 'degree', 'degrees'],
  ['%', 'percent', 'per cent'],
  ['m', 'meter', 'meters', 'metre', 'metres'],
  ['cm', 'centimeter', 'centimeters', 'centimetre', 'centimetres'],
  ['mm', 'millimeter', 'millimeters', 'millimetre', 'millimetres'],
  ['km', 'kilometer', 'kilometers', 'kilometre', 'kilometres'],
  ['s', 'sec', 'second', 'seconds'],
  ['min', 'mins', 'minute', 'minutes'],
  ['h', 'hr', 'hrs', 'hour', 'hours'],
  ['d', 'day', 'days'],
  ['g', 'gram', 'grams'],
  ['kg', 'kilogram', 'kilograms'],
  ['l', 'liter', 'liters', 'litre', 'litres'],
  ['ml', 'milliliter', 'milliliters', 'millilitre', 'millilitres'],
  ['rad', 'radian', 'radians'],
  ['au', 'astronomical unit', 'astronomical units'],
];
const unitNames = (unit: string, aliases: string[] = []) => {
  const names = [unit, ...aliases].map(normalize);
  for (const group of UNIT_NAMES) if (group.some((u) => names.includes(u))) names.push(...group);
  return new Set(names);
};

const NUMBER =
  /^(?:≈|~|about|approximately|approx\.?)?\s*([-+]?(?:\d{1,3}(?:,\d{3})+|\d+)(?:\.\d+)?|[-+]?\.\d+)(?:\s*e\s*([-+]?\d+)|\s*[×x*]\s*10\s*\^\s*([-+]?\d+))?\s*(.*)$/i;

/** A number and the words after it, or null. */
export function readNumber(response: string) {
  const match = NUMBER.exec(normalize(response).replace(/^=\s*/, ''));
  if (!match) return null;
  const [, digits, e1, e2, rest] = match;
  const exponent = Number(e1 ?? e2 ?? 0);
  return { value: Number(digits.replaceAll(',', '')) * 10 ** exponent, unit: rest.trim() };
}

// Decimal places as written, also for exponent forms such as 6.67e-11.
const decimals = (n: number) => {
  const [mantissa, exponent = '0'] = String(n).toLowerCase().split('e');
  return Math.min(100, Math.max(0, (mantissa.split('.')[1] ?? '').length - Number(exponent)));
};
const rounded = (n: number, places: number) => Number(n.toFixed(places));
// Light stemming, so "face", "faces", "faced" and "facing" share a stem, but "speed" and "spring" stay whole.
const stem = (word: string) => {
  let w = word;
  if (w.endsWith('ies') && w.length > 4) w = `${w.slice(0, -3)}y`;
  else if (/(?:[sxz]|ch|sh)es$/.test(w)) w = w.slice(0, -2);
  else if (/[^s]s$/.test(w) && w.length > 3) w = w.slice(0, -1);
  const root = w.replace(/(?:ing|ed)$/, '');
  if (root !== w && !w.endsWith('eed') && root.length >= 2 && /[aeiouy]/.test(root))
    w = /([b-df-hj-km-np-rtv-y])\1$/.test(root) ? root.slice(0, -1) : root;
  return w.length > 2 ? w.replace(/e$/, '') : w;
};
const words = (s: string) =>
  ` ${normalize(s)
    .replace(/[^\p{L}\p{N}°%+-]+/gu, ' ')
    .trim()
    .split(' ')
    .map(stem)
    .join(' ')} `;
const contains = (haystack: string, phrase: string) => haystack.includes(words(phrase));

export interface Mark {
  correct: boolean;
  /** Why a response was refused, or which rubric criteria it met. */
  note?: string;
}

export function markAnswer(answer: Answer, response: string): Mark {
  switch (answer.type) {
    case 'number': {
      const read = readNumber(response);
      if (!read) return { correct: false, note: 'No number found.' };
      if (/\d/.test(read.unit)) return { correct: false, note: 'More than one number.' };
      if (answer.unit && read.unit && !unitNames(answer.unit, answer.aliases).has(read.unit))
        return { correct: false, note: `Unit "${read.unit}" is not ${answer.unit}.` };
      if (answer.unit && answer.requireUnit && !read.unit) return { correct: false, note: 'Missing unit.' };
      if (!answer.unit && read.unit && read.unit.split(' ').length > 3)
        return { correct: false, note: 'Give only the number.' };
      const close =
        answer.tolerance !== undefined
          ? Math.abs(read.value - answer.value) <= answer.tolerance + 1e-12
          : rounded(read.value, decimals(answer.value)) === rounded(answer.value, decimals(answer.value));
      return { correct: close };
    }
    case 'choice':
      return { correct: normalize(response) === normalize(answer.correct) };
    case 'text':
      return { correct: answer.accept.some((a) => normalize(a) === normalize(response)) };
    case 'rubric': {
      const said = words(response);
      const rejected = (answer.reject ?? []).filter((p) => contains(said, p));
      const met = answer.criteria.filter((c) => c.any.some((p) => contains(said, p))).map((c) => c.label);
      const missed = answer.criteria.map((c) => c.label).filter((l) => !met.includes(l));
      const needed = answer.pass ?? answer.criteria.length;
      const note = [
        met.length && `Met: ${met.join('; ')}.`,
        missed.length && `Missed: ${missed.join('; ')}.`,
        rejected.length && `Misconception: ${rejected.join('; ')}.`,
      ]
        .filter(Boolean)
        .join(' ');
      return { correct: !rejected.length && met.length >= needed, note };
    }
  }
}

/** The expected response for an instructor. */
export function describeAnswer(answer: Answer) {
  switch (answer.type) {
    case 'number':
      return `${answer.value}${answer.unit ? ` ${answer.unit}` : ''}${answer.tolerance !== undefined ? ` ± ${answer.tolerance}` : ''}`;
    case 'choice':
      return answer.correct;
    case 'text':
      return answer.accept.join(' or ');
    case 'rubric':
      return `${answer.pass ?? answer.criteria.length} of: ${answer.criteria.map((c) => c.label).join('; ')}`;
  }
}
