import { z } from 'zod';
import { grade } from '../../../src/learn/grade';
import type { Quiz } from '../../../src/learn/types';
import { hash, type Draft } from '../topic';
import { answerSchema, checkAnswer, describeAnswer, markAnswer, type Answer } from './answers';

const text = z.string().trim().min(1);
const item = z.strictObject({
  objective: text.describe('Objective ID from the course plan.'),
  reference: text.describe('Key in references.'),
  prompt: text.describe('A new problem that applies the objective. Not copied from the course.'),
  answer: answerSchema,
  method: text.describe('How an expert solves it, for the instructor.'),
});
// Version 1 rows: [objective, reference, prompt, expected text, method].
const row = z.tuple([text, text, text, text, text]);
export const benchmarkSchema = z.strictObject({
  version: z.number().int().positive().describe('Revision of this benchmark. Increase it after a change.'),
  scope: text.describe('What the benchmark covers and how to answer: tools, precision, units.'),
  references: z.record(text, z.url({ protocol: /^https$/ })),
  items: z.array(z.union([item, row])).min(1),
});
export type BenchmarkItem = z.infer<typeof item>;
export type Condition = 'course' | 'baseline';

export function readBenchmark(input: unknown) {
  const spec = benchmarkSchema.parse(input);
  const items: BenchmarkItem[] = spec.items.map((i) =>
    Array.isArray(i)
      ? {
          objective: i[0],
          reference: i[1],
          prompt: i[2],
          answer: { type: 'text', accept: [i[3]] },
          method: i[4],
        }
      : i,
  );
  for (const i of items) {
    if (!Object.hasOwn(spec.references, i.reference))
      throw new Error(`Unknown reference for ${i.objective}: ${i.reference}`);
    try {
      checkAnswer(i.answer);
    } catch (error) {
      throw new Error(`${i.objective}: ${error instanceof Error ? error.message : String(error)}`, {
        cause: error,
      });
    }
  }
  return { ...spec, items };
}

const submission = z.strictObject({
  assessment: text,
  condition: z.enum(['course', 'baseline']).default('course'),
  learner: text.max(120).optional(),
  responses: z.record(
    text,
    z.strictObject({
      trial: text,
      transfer: text,
      reasoning: text,
      support: z.enum(['taught', 'partial', 'outside']).optional(),
    }),
  ),
});
const judgement = z.strictObject({
  correct: z.boolean(),
  reason: text.max(600),
});
/** A separate grader's verdicts on rubric answers, by question ID. */
export const judgementsSchema = z.record(text, judgement);
export type Judgements = z.infer<typeof judgementsSchema>;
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

const UNITS = 'km|cm|mm|nm|m|kg|mg|g|ms|min|s|h|hr|days?|years?|ml|l|mol|hz|kj|j|kw|w|kpa|pa|au|ly|°c|°f|°|%';
const QUANTITY = new RegExp(`\\d+(?:\\.\\d+)?\\s*(?:${UNITS})(?![\\p{L}])`, 'giu');
function quantities(s: string) {
  const values = [...s.matchAll(QUANTITY)].map((m) => m[0].replace(/\s/g, '').toLowerCase());
  return [...new Set(values)].sort();
}

const INSTRUCTIONS: Record<Condition, string> = {
  course:
    'Study each lesson in order. Use only this material and the tools the scope allows. For each question give the Trial response (exact option text or the required decimal places), the new transfer response (exact choice text when choices are listed), and a short explanation citing the page or earlier lesson. Rate support as taught, partial, or outside. Use ? if you cannot answer. Do not look up solutions.',
  baseline:
    'You have not studied any lessons. Answer each question from what you already know, with only the tools the scope allows. Give the Trial response (exact option text or the required decimal places), the transfer response (exact choice text when choices are listed) and a short explanation. Use ? if you do not know. Do not guess a lesson or look up solutions.',
};

export function assessment(course: Draft, input: unknown) {
  const spec = readBenchmark(input);
  const bank = new Map(spec.items.map((i) => [i.objective, i]));
  if (bank.size !== spec.items.length) throw new Error('Duplicate benchmark objective.');
  const assessment = hash(JSON.stringify([course, spec])).slice(0, 16);
  const keys = new Map<string, { trial: Trial; item: BenchmarkItem; island: string }>();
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
  const questions: {
    id: string;
    trial: ReturnType<typeof question>;
    transfer: string;
    choices?: string[];
  }[] = [];
  const lessons = course.lessons.map((lesson) => {
    const pages = lesson.sections.map(({ title, text, explorer }) => {
      for (const check of explorer?.checks ?? []) {
        remember(check.prompt, `${lesson.island}/${title}`);
      }
      return { title, text, narration: explorer?.steps.map((step) => step.say) };
    });
    const asked = lesson.tasks.map(({ goal, trial, practice, section, dialogue }) => {
      const row = bank.get(goal);
      if (!row) throw new Error(`Unmapped or repeated objective: ${goal}`);
      bank.delete(goal);
      if (trial.type !== 'numeric' && trial.type !== 'mc' && trial.type !== 'scenario')
        throw new Error(`Unsupported Trial type for ${goal}: ${trial.type}`);
      if (trial.figure) throw new Error(`Trial ${goal} needs a figure. Use a visual assessment.`);
      const quiz = {
        ...trial,
        id: goal,
        source: { chapter: lesson.island, anchor: String(section), hash: '' },
      };
      const id = String(keys.size + 1);
      keys.set(id, { trial: quiz, item: row, island: lesson.island });
      remember(practice.prompt, `${lesson.island}/${goal}`);
      const given = quantities(trial.prompt).join(' and ');
      const source = demonstrations.get(given);
      if (source)
        warnings.push(
          `${lesson.island}/${goal}: Trial repeats ${given} from ${source}. Check for recall instead of transfer.`,
        );
      if (seenPrompts.has(row.prompt)) throw new Error(`Repeated transfer prompt: ${goal}`);
      seenPrompts.add(row.prompt);
      const asked = {
        id,
        trial: question(quiz),
        transfer: row.prompt,
        ...(row.answer.type === 'choice' && { choices: row.answer.options }),
      };
      questions.push(asked);
      return { ...asked, section, dialogue };
    });
    const glossary = lesson.glossary.map(({ term, definition }) => ({ term, definition }));
    return { title: lesson.title, glossary, pages, questions: asked };
  });
  if (bank.size) throw new Error(`Missing objectives: ${[...bank.keys()].join(', ')}`);
  const format = (condition: Condition) =>
    `Return JSON: {"assessment":"${assessment}","condition":"${condition}","responses":{"1":{"trial":"…","transfer":"…","reasoning":"…"${condition === 'course' ? ',"support":"taught"' : ''}}}}.`;
  const packet = {
    assessment,
    condition: 'course' as const,
    scope: spec.scope,
    instructions: `${INSTRUCTIONS.course} ${format('course')}`,
    lessons,
  };
  /** The same questions with no lessons: what the learner could answer before the course. */
  const baseline = {
    assessment,
    condition: 'baseline' as const,
    scope: spec.scope,
    instructions: `${INSTRUCTIONS.baseline} ${format('baseline')}`,
    questions,
  };
  /** Rubric answers for a separate grader: the prompt, the ideas required and the response, no method. */
  function toJudge(value: unknown) {
    const answers = submission.parse(value);
    return Array.from(keys)
      .filter(([id, { item }]) => item.answer.type === 'rubric' && answers.responses[id])
      .map(([id, { item }]) => {
        const rubric = item.answer as Extract<Answer, { type: 'rubric' }>;
        return {
          id,
          prompt: item.prompt,
          required: rubric.pass ?? rubric.criteria.length,
          criteria: rubric.criteria.map((c) => c.label),
          misconceptions: rubric.reject ?? [],
          response: answers.responses[id].transfer,
        };
      });
  }
  function score(value: unknown, judged: unknown = {}) {
    const answers = submission.parse(value);
    const judgements = judgementsSchema.parse(judged);
    const unjudgeable = Object.keys(judgements).filter(
      (id) => keys.get(id)?.item.answer.type !== 'rubric' || !answers.responses[id],
    );
    if (unjudgeable.length)
      throw new Error(`Only answered rubric items can be judged: ${unjudgeable.join(', ')}`);
    if (answers.assessment !== assessment) throw new Error('The responses belong to a different assessment.');
    const extra = Object.keys(answers.responses).filter((id) => !keys.has(id));
    if (extra.length) throw new Error(`Unknown responses: ${extra.join(', ')}`);
    const { condition } = answers;
    const results = Array.from(keys, ([id, { trial, item, island }]) => {
      const response = answers.responses[id];
      const verdict = judgements[id];
      const mark = verdict
        ? { correct: verdict.correct, note: `Judged: ${verdict.reason}` }
        : response
          ? markAnswer(item.answer, response.transfer)
          : { correct: false };
      return {
        id,
        island,
        objective: trial.id,
        reference: item.reference,
        trialPrompt:
          trial.type === 'scenario' ? `${trial.situation ?? ''} ${trial.prompt}`.trim() : trial.prompt,
        transferPrompt: item.prompt,
        method: item.method,
        expected: describeAnswer(item.answer),
        answerType: item.answer.type as Answer['type'],
        response,
        attempted: !!response,
        trial: !!response && markTrial(trial, response.trial),
        transfer: mark.correct,
        note: mark.note,
        judged: !!verdict,
      };
    });
    const totals = {
      expected: keys.size,
      submitted: results.filter((r) => r.attempted).length,
      trialCorrect: results.filter((r) => r.trial).length,
      transferCorrect: results.filter((r) => r.transfer).length,
    };
    const review = results
      .filter(
        (r) =>
          !r.trial ||
          !r.transfer ||
          (r.answerType === 'rubric' && !r.judged) ||
          (condition === 'course' && r.response?.support !== 'taught'),
      )
      .map((r) => r.objective);
    return {
      assessment,
      condition,
      learner: answers.learner,
      version: spec.version,
      course: course.brief.title,
      scope: spec.scope,
      interpretation:
        condition === 'baseline'
          ? 'Baseline: the learner saw only the questions, not the lessons. Compare it with a course run by the same kind of learner.'
          : 'Scores check answers, not learning. Review explanations, self-reported support and possible repeated inputs separately. Rubric marks match phrases and need review unless a separate grader judged them. Missing responses count against both totals.',
      totals,
      warnings,
      review,
      references: spec.references,
      results,
    };
  }
  return { packet, baseline, warnings, score, toJudge };
}

export type Report = ReturnType<ReturnType<typeof assessment>['score']>;

/** At or above this share correct before the course, a score cannot show much learning. */
export const CEILING = 0.8;

/** What the course added: the same questions before (baseline) and after (course). */
export function compare(before: Report, after: Report) {
  if (before.condition !== 'baseline' || after.condition !== 'course')
    throw new Error('Compare a baseline run with a course run.');
  if (before.assessment !== after.assessment)
    throw new Error('The runs used different courses or benchmarks.');
  const n = after.totals.expected;
  const measure = (key: 'trial' | 'transfer') => {
    const pre = before.results.filter((r) => r[key]).length;
    const post = after.results.filter((r) => r[key]).length;
    return {
      before: pre,
      after: post,
      gain: post - pre,
      // Hake's normalized gain: the share of what was unknown that the course taught.
      normalized: pre === n ? null : Math.round(((post - pre) / (n - pre)) * 100) / 100,
    };
  };
  const objectives = after.results.map((r, i) => {
    const b = before.results[i];
    const status =
      !b.transfer && r.transfer
        ? 'learned'
        : b.transfer && r.transfer
          ? 'known'
          : b.transfer
            ? 'regressed'
            : 'not learned';
    return {
      id: r.id,
      island: r.island,
      objective: r.objective,
      status,
      before: b.transfer,
      after: r.transfer,
    };
  });
  const count = (s: string) => objectives.filter((o) => o.status === s).map((o) => o.objective);
  const transfer = measure('transfer');
  const warnings = [
    ...(transfer.before / n >= CEILING
      ? [
          `Ceiling: the learner solved ${transfer.before}/${n} new problems before the course, so the gain cannot show what it taught. Use a learner or topic it does not know.`,
        ]
      : []),
    ...(before.learner !== after.learner
      ? [`Different learners: ${before.learner ?? 'unnamed'} before, ${after.learner ?? 'unnamed'} after.`]
      : []),
    ...(before.totals.submitted < n ? [`The baseline answered ${before.totals.submitted}/${n}.`] : []),
  ];
  return {
    assessment: after.assessment,
    course: after.course,
    version: after.version,
    learner: after.learner ?? before.learner,
    expected: n,
    trial: measure('trial'),
    transfer,
    learned: count('learned'),
    known: count('known'),
    regressed: count('regressed'),
    notLearned: count('not learned'),
    objectives,
    warnings,
    interpretation:
      'Gain compares one fresh learner without the lessons and one fresh learner with them. It measures the packet text, not the game, visuals or a human student. Investigate regressed and not learned objectives first.',
  };
}
export type Comparison = ReturnType<typeof compare>;
