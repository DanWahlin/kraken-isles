// A counterfactual world: the same lessons and problems set in a fictional, self-consistent world,
// so a learner's real-world knowledge is not enough and can mislead. Only the text a learner reads
// (and the answers that score it) changes. IDs, structure and correct option IDs stay the same.
import { hash, type Draft, type Lesson } from '../topic';
import { readBenchmark } from '../benchmark/assessment';
import type { Answer } from '../benchmark/answers';
import { array, object, string, type Models } from './model';

export interface World {
  name: string;
  premise: string;
  renames: { real: string; world: string }[];
  changes: { real: string; world: string }[];
  rules: string;
}

type Leaf = { path: string; text: string };
type Number_ = { path: string; value: number };

const TEXT_KEYS =
  /^(?:title|sections\/\d+\/(?:title|text|explorer\/steps\/\d+\/say|explorer\/checks\/\d+\/prompt)|glossary\/\d+\/(?:term|definition)|tasks\/\d+\/(?:dialogue|practice\/prompt|trial\/(?:prompt|situation|unit|options\/\d+\/text)))$/;

function walk(value: unknown, path: string, visit: (path: string, value: unknown) => void) {
  visit(path, value);
  if (Array.isArray(value)) value.forEach((v, i) => walk(v, path ? `${path}/${i}` : String(i), visit));
  else if (value && typeof value === 'object')
    for (const [k, v] of Object.entries(value)) walk(v, path ? `${path}/${k}` : k, visit);
}

/** The words a learner reads in a lesson, and the numeric Trial answers that score them. */
export function leaves(lesson: Lesson) {
  const texts: Leaf[] = [];
  const numbers: Number_[] = [];
  walk(lesson, '', (path, value) => {
    if (typeof value === 'string' && value && TEXT_KEYS.test(path)) texts.push({ path, text: value });
    if (typeof value === 'number' && /^tasks\/\d+\/trial\/answer$/.test(path)) numbers.push({ path, value });
  });
  return { texts, numbers };
}

function setPath(root: unknown, path: string, value: unknown) {
  const keys = path.split('/');
  const last = keys.pop()!;
  let node = root as Record<string, unknown>;
  for (const k of keys) node = node[k] as Record<string, unknown>;
  node[last] = value;
}

const sameKeys = (a: { path: string }[], b: { path: string }[]) =>
  a.length === b.length && a.every((x, i) => x.path === b[i]?.path);

const WORLD_RULES = `Design a fictional world for this course. A learner must be able to learn every objective from the rewritten lessons, but real-world knowledge must not be enough and should often give a wrong answer.
- Keep each skill, reasoning step, worked-example structure and difficulty the same.
- Rename distinctive terms, objects, places and units. Change facts that a person could already know: values, orders, directions, counts, conventions.
- Keep arithmetic itself true. For mathematics, rename the functions and change conventions (for example a full turn of 400 units) rather than breaking logic.
- Stay self-consistent: every change must hold in every lesson and every problem.
- List every rename and change, so another writer can apply them the same way.`;

export async function designWorld(models: Models, draft: Draft): Promise<World> {
  const course = draft.lessons.map((l) => ({
    island: l.island,
    title: l.title,
    glossary: l.glossary.map((g) => g.term),
    sections: l.sections.map((s) => ({ title: s.title, text: s.text })),
  }));
  return models.ask<World>('author', {
    name: 'world',
    instructions: WORLD_RULES,
    input: JSON.stringify({
      course: draft.brief.title,
      audience: draft.brief.audience,
      objectives: draft.brief.route.flatMap((r) => r.goals.map((g) => g.objective)),
      lessons: course,
    }),
    schema: object({
      name: string,
      premise: string,
      renames: array(object({ real: string, world: string })),
      changes: array(object({ real: string, world: string })),
      rules: string,
    }),
    effort: 'high',
  });
}

const APPLY = `Rewrite each text for the fictional world below. Apply every rename and change that is relevant, and nothing else.
- Keep each text's meaning, teaching steps, length and tone. Keep **bold** markers and symbols.
- For a Trial option: the option that was correct must stay correct in the new world; rewrite its text if a fact changed. Wrong options must stay wrong.
- Recalculate each number so that it is the correct answer in the new world. Keep it the same if nothing it depends on changed.
- Return every path exactly once, in the same order.`;

/** One lesson rewritten into the world. Retries once if a path is missing or changed. */
export async function worldLesson(models: Models, world: World, lesson: Lesson): Promise<Lesson> {
  const { texts, numbers } = leaves(lesson);
  for (let attempt = 0; ; attempt++) {
    const out = await models.ask<{ texts: Leaf[]; numbers: Number_[] }>('author', {
      name: 'world-lesson',
      instructions: APPLY,
      input: JSON.stringify({ world, texts, numbers }),
      schema: object({
        texts: array(object({ path: string, text: string })),
        numbers: array(object({ path: string, value: { type: 'number' } })),
      }),
      effort: 'medium',
      maxOutputTokens: 64_000,
    });
    if (sameKeys(texts, out.texts) && sameKeys(numbers, out.numbers)) {
      const copy = structuredClone(lesson);
      for (const { path, text } of out.texts) setPath(copy, path, text);
      for (const { path, value } of out.numbers) setPath(copy, path, value);
      return copy;
    }
    if (attempt) throw new Error(`world-lesson ${lesson.island}: paths changed in the rewrite.`);
  }
}

/** Cached by lesson and world, so an unchanged lesson keeps the same rewrite in every round. */
export function worldCourse(models: Models, world: World, cache = new Map<string, Promise<Lesson>>()) {
  const key = (lesson: Lesson) => hash(JSON.stringify([world, lesson]));
  return async (draft: Draft): Promise<Draft> => {
    const lessons = await Promise.all(
      draft.lessons.map((lesson) => {
        const k = key(lesson);
        if (!cache.has(k)) cache.set(k, worldLesson(models, world, lesson));
        return cache.get(k)!;
      }),
    );
    return { ...structuredClone(draft), lessons };
  };
}

const nullable = (type: string) => ({ type: [type, 'null'] });
/** A strict-mode answer: optional fields are null when unused. */
export const answerJson = {
  anyOf: [
    object({
      type: { type: 'string', enum: ['number'] },
      value: { type: 'number' },
      tolerance: nullable('number'),
      unit: nullable('string'),
      aliases: { type: ['array', 'null'], items: string },
      requireUnit: nullable('boolean'),
    }),
    object({ type: { type: 'string', enum: ['choice'] }, options: array(string), correct: string }),
    object({ type: { type: 'string', enum: ['text'] }, accept: array(string) }),
    object({
      type: { type: 'string', enum: ['rubric'] },
      criteria: array(object({ label: string, any: array(string) })),
      pass: nullable('integer'),
      reject: { type: ['array', 'null'], items: string },
    }),
  ],
};
export const itemJson = object({
  objective: string,
  reference: string,
  prompt: string,
  answer: answerJson,
  method: string,
});

/** Drop the nulls that strict mode needs for unused optional fields. */
export function cleanAnswer(answer: Record<string, unknown>): Answer {
  return Object.fromEntries(Object.entries(answer).filter(([, v]) => v !== null)) as Answer;
}

export interface Benchmark {
  version: number;
  scope: string;
  references: Record<string, string>;
  items: { objective: string; reference: string; prompt: string; answer: Answer; method: string }[];
}

/** The benchmark in the world: the same objectives and answer types, new facts and answers. */
export async function worldBenchmark(models: Models, world: World, benchmark: unknown): Promise<Benchmark> {
  const spec = readBenchmark(benchmark);
  const out = await models.ask<{ scope: string; items: Benchmark['items'] }>('author', {
    name: 'world-benchmark',
    instructions: `${APPLY}
Rewrite each problem, its answer and its method for the world. Keep the objective, the reference key and the answer type. Recalculate every answer in the new world. For a choice, keep the same number of options.`,
    input: JSON.stringify({ world, scope: spec.scope, items: spec.items }),
    schema: object({ scope: string, items: array(itemJson) }),
    effort: 'high',
    maxOutputTokens: 64_000,
  });
  const items = out.items.map((i) => ({
    ...i,
    answer: cleanAnswer(i.answer as unknown as Record<string, unknown>),
  }));
  if (items.map((i) => i.objective).join() !== spec.items.map((i) => i.objective).join())
    throw new Error('world-benchmark: the objectives changed.');
  const result = { version: spec.version, scope: out.scope, references: spec.references, items };
  readBenchmark(result);
  return result;
}
