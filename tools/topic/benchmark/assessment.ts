import { z } from 'zod';
import { grade } from '../../../src/learn/grade';
import type { Quiz } from '../../../src/learn/types';
import { hash, type Draft } from '../topic';

const text = z.string().trim().min(1);
const rubric = z.strictObject({
  version: z.number().int().positive(),
  scope: text,
  references: z.record(text, z.url({ protocol: /^https$/ })),
  items: z.array(z.tuple([text, text, text, text, text])).min(1),
});
const submission = z.strictObject({
  assessment: text,
  responses: z.record(
    text,
    z.strictObject({
      trial: text,
      transfer: text,
      reasoning: text,
      support: z.enum(['taught', 'partial', 'outside']),
    }),
  ),
});
type Trial = Extract<Quiz, { type: 'numeric' | 'mc' | 'scenario' }>;

// Never spread a quiz into the learner packet: even option feedback can disclose an answer.
function question(q: Trial) {
  return q.type === 'numeric'
    ? { prompt: q.prompt, unit: q.unit, decimals: q.decimals }
    : { prompt: q.prompt, situation: q.situation, options: q.options.map((o) => o.text) };
}

function markTrial(q: Trial, response: string) {
  if (q.type === 'numeric') return grade(q, { type: 'numeric', value: response }).correct;
  const selected = q.options.find((o) => o.text === response);
  return !!selected && grade(q, { type: q.type, option: selected.id }).correct;
}

function quantities(s: string) {
  const values = [...s.matchAll(/\d+(?:\.\d+)?\s*(?:km\b|cm\b|m\b|°)/g)].map((m) => m[0].replace(/\s/g, ''));
  return [...new Set(values)].sort();
}

export function assessment(course: Draft, input: unknown) {
  const spec = rubric.parse(input);
  const bank = new Map(spec.items.map((row) => [row[0], row]));
  if (bank.size !== spec.items.length) throw new Error('Duplicate benchmark objective.');
  const assessment = hash(JSON.stringify([course, spec])).slice(0, 16);
  const keys = new Map<
    string,
    {
      trial: Trial;
      transferPrompt: string;
      expected: string;
      method: string;
      island: string;
      reference: string;
    }
  >();
  const warnings: string[] = [];
  const demonstrations = new Map<string, string>();
  const remember = (prompt: string, source: string) => {
    const values = quantities(prompt);
    if (values.length >= 2) demonstrations.set(values.join(' and '), source);
  };
  const seenPrompts = new Set(
    course.lessons.flatMap((lesson) => [
      ...lesson.tasks.flatMap((t) => [t.practice.prompt, t.trial.prompt]),
      ...lesson.sections.flatMap((s) => s.explorer?.checks.map((c) => c.prompt) ?? []),
    ]),
  );
  const lessons = course.lessons.map((lesson) => {
    const pages = lesson.sections.map(({ title, text, explorer }) => {
      for (const check of explorer?.checks ?? []) {
        remember(check.prompt, `${lesson.island}/${title}`);
      }
      return { title, text, narration: explorer?.steps.map((step) => step.say) };
    });
    const questions = lesson.tasks.map(({ goal, trial, practice, section, dialogue }) => {
      const row = bank.get(goal);
      if (!row) throw new Error(`Unmapped or repeated objective: ${goal}`);
      bank.delete(goal);
      const [, ref, transfer, expected, method] = row;
      if (!Object.hasOwn(spec.references, ref)) throw new Error(`Unknown reference: ${ref}`);
      if (trial.type !== 'numeric' && trial.type !== 'mc' && trial.type !== 'scenario')
        throw new Error(`Unsupported Trial type for ${goal}: ${trial.type}`);
      if (trial.figure) throw new Error(`Trial ${goal} needs a figure. Use a visual assessment.`);
      const quiz = {
        ...trial,
        id: goal,
        source: { chapter: lesson.island, anchor: String(section), hash: '' },
      };
      const id = String(keys.size + 1);
      keys.set(id, {
        trial: quiz,
        transferPrompt: transfer,
        expected,
        method,
        island: lesson.island,
        reference: ref,
      });
      remember(practice.prompt, `${lesson.island}/${goal}`);
      const given = quantities(trial.prompt).join(' and ');
      const source = demonstrations.get(given);
      if (source)
        warnings.push(
          `${lesson.island}/${goal}: Trial repeats ${given} from ${source}. Check for recall instead of transfer.`,
        );
      if (seenPrompts.has(transfer)) throw new Error(`Repeated transfer prompt: ${goal}`);
      seenPrompts.add(transfer);
      return { id, section, dialogue, trial: question(quiz), transfer };
    });
    const glossary = lesson.glossary.map(({ term, definition }) => ({ term, definition }));
    return { title: lesson.title, glossary, pages, questions };
  });
  if (bank.size) throw new Error(`Missing objectives: ${[...bank.keys()].join(', ')}`);
  const packet = {
    assessment,
    scope: spec.scope,
    instructions:
      'Study each lesson in order. Use only this material and a calculator. For each question give the Trial response (exact option text or the required decimal places), the new transfer response, and a short explanation citing the page or earlier lesson. Rate support as taught, partial, or outside. Use ? if you cannot answer. Do not look up solutions. Return JSON: {"assessment":"…","responses":{"1":{"trial":"…","transfer":"…","reasoning":"…","support":"taught"}}}.',
    lessons,
  };
  function score(value: unknown) {
    const answers = submission.parse(value);
    if (answers.assessment !== assessment) throw new Error('The responses belong to a different assessment.');
    const extra = Object.keys(answers.responses).filter((id) => !keys.has(id));
    if (extra.length) throw new Error(`Unknown responses: ${extra.join(', ')}`);
    const results = Array.from(
      keys,
      ([id, { trial, transferPrompt, reference, island, expected, method }]) => {
        const response = answers.responses[id];
        return {
          id,
          island,
          objective: trial.id,
          reference,
          trialPrompt:
            trial.type === 'scenario' ? `${trial.situation ?? ''} ${trial.prompt}`.trim() : trial.prompt,
          transferPrompt,
          method,
          expected,
          response,
          attempted: !!response,
          trial: !!response && markTrial(trial, response.trial),
          transfer:
            !!response && response.transfer.toLowerCase().replaceAll('−', '-') === expected.toLowerCase(),
        };
      },
    );
    const totals = {
      expected: keys.size,
      submitted: results.filter((r) => r.attempted).length,
      trialCorrect: results.filter((r) => r.trial).length,
      transferCorrect: results.filter((r) => r.transfer).length,
    };
    const review = results
      .filter((r) => !r.trial || !r.transfer || r.response?.support !== 'taught')
      .map((r) => r.objective);
    return {
      assessment,
      version: spec.version,
      course: course.brief.title,
      scope: spec.scope,
      interpretation:
        'Scores check answers, not learning. Review explanations, self-reported support and possible repeated inputs separately. Missing responses count against both totals.',
      totals,
      warnings,
      review,
      references: spec.references,
      results,
    };
  }
  return { packet, warnings, score };
}
