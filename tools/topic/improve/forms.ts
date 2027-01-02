// A parallel, held-out form of a benchmark: the same objectives, skills, difficulty and answer types,
// with new contexts and values. The writer sees the objectives and the first form, never the lessons.
// The loop edits lessons from evidence on the first form and keeps an edit only if the second improves.
import type { Draft } from '../topic';
import { readBenchmark } from '../benchmark/assessment';
import { array, object, type Models } from './model';
import { cleanAnswer, itemJson, type Benchmark } from './world';

const PARALLEL = `Write a parallel form of this benchmark. For each item write one new problem for the same objective that needs the same skill and the same number of steps, at the same difficulty, with the same answer type.
- Use a different context, different values and, for a choice, different options. Never reuse a sentence, number or option from the first form.
- Recalculate each answer. Keep the reference key. Write method as an expert's solution.
- Define any term the problem needs that is not in the objective.`;

export async function parallelForm(models: Models, draft: Draft, benchmark: unknown): Promise<Benchmark> {
  const spec = readBenchmark(benchmark);
  const out = await models.ask<{ items: Benchmark['items'] }>('author', {
    name: 'parallel-form',
    instructions: PARALLEL,
    input: JSON.stringify({
      audience: draft.brief.audience,
      objectives: draft.brief.route.flatMap((r) =>
        r.goals.map((g) => ({ id: g.id, objective: g.objective })),
      ),
      scope: spec.scope,
      first: spec.items,
    }),
    schema: object({ items: array(itemJson) }),
    effort: 'high',
    maxOutputTokens: 64_000,
  });
  const items = out.items.map((i) => ({
    ...i,
    answer: cleanAnswer(i.answer as unknown as Record<string, unknown>),
  }));
  if (items.map((i) => i.objective).join() !== spec.items.map((i) => i.objective).join())
    throw new Error('parallel-form: the objectives changed.');
  const repeated = items.filter((i, n) => i.prompt === spec.items[n].prompt);
  if (repeated.length)
    throw new Error(`parallel-form: repeated prompts for ${repeated.map((i) => i.objective).join(', ')}`);
  const form = { version: spec.version, scope: spec.scope, references: spec.references, items };
  readBenchmark(form);
  return form;
}
