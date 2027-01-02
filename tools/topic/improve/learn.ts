// Fresh learners answer a packet with no tools and no other context. A grader judges rubric answers.
// A "grounded" learner must quote the lessons; an answer counts only if a quote is really in them.
import { assessment, type Judgements, type Report } from '../benchmark/assessment';
import { normalize } from '../benchmark/answers';
import { array, object, string, strings, type Models, type Role } from './model';

type Assessment = ReturnType<typeof assessment>;
type Packet = Assessment['packet'] | Assessment['baseline'];

const NOVICE =
  'You are a complete beginner. You are studying this subject for the first time. Follow the instructions in the packet exactly. Use only what the packet gives you.';
const GROUNDED =
  ' For every answer, copy into evidence the exact sentences from the lessons that you used, word for word. If no sentence in the lessons supports an answer, set support to outside and leave evidence empty.';

interface Answer {
  id: string;
  trial: string;
  transfer: string;
  reasoning: string;
  support: 'taught' | 'partial' | 'outside';
  evidence: string[];
}

/** One fresh learner's first response to a packet. */
export async function sit(models: Models, role: Role, packet: Packet, grounded = false) {
  const out = await models.ask<{ responses: Answer[] }>(role, {
    name: 'learner',
    instructions: NOVICE + (grounded && packet.condition === 'course' ? GROUNDED : ''),
    input: JSON.stringify(packet),
    schema: object({
      responses: array(
        object({
          id: string,
          trial: string,
          transfer: string,
          reasoning: string,
          support: { type: 'string', enum: ['taught', 'partial', 'outside'] },
          evidence: strings,
        }),
      ),
    }),
    effort: 'medium',
  });
  const baseline = packet.condition === 'baseline';
  const asked = new Set(
    (baseline ? packet.questions : packet.lessons.flatMap((l) => l.questions)).map((q) => q.id),
  );
  const responses = Object.fromEntries(
    out.responses
      .filter((r) => asked.has(r.id) && r.trial.trim() && r.transfer.trim() && r.reasoning.trim())
      .map(({ id, trial, transfer, reasoning, support }) => [
        id,
        { trial, transfer, reasoning, ...(!baseline && { support }) },
      ]),
  );
  const evidence = Object.fromEntries(out.responses.map((r) => [r.id, r.evidence]));
  return {
    submission: { assessment: packet.assessment, condition: packet.condition, learner: role, responses },
    evidence,
  };
}

/** A separate grader's verdicts on rubric answers. */
export async function judge(models: Models, run: Assessment, submission: unknown): Promise<Judgements> {
  const items = run.toJudge(submission);
  if (!items.length) return {};
  const out = await models.ask<{ verdicts: { id: string; correct: boolean; reason: string }[] }>('author', {
    name: 'grader',
    instructions:
      'Judge each response. It is correct only if it states at least the required number of the listed ideas, in any words, and states none of the misconceptions. Give a one-sentence reason.',
    input: JSON.stringify(items),
    schema: object({
      verdicts: array(object({ id: string, correct: { type: 'boolean' }, reason: string })),
    }),
    effort: 'low',
  });
  const ids = new Set(items.map((i) => i.id));
  return Object.fromEntries(
    out.verdicts.filter((v) => ids.has(v.id)).map((v) => [v.id, { correct: v.correct, reason: v.reason }]),
  );
}

/** All lesson text in a packet, normalized, for checking quotes. */
function corpus(packet: Assessment['packet']) {
  const parts = packet.lessons.flatMap((l) => [
    ...l.pages.flatMap((p) => [p.title, p.text, ...(p.narration ?? [])]),
    ...l.glossary.flatMap((g) => [g.term, g.definition]),
    ...l.questions.map((q) => q.dialogue),
  ]);
  return normalize(parts.join(' \n ')).replace(/[*_"“”‘’']/g, '');
}

/** True if at least one quote of 12 or more characters is in the lessons. */
export function quoted(text: string, quotes: string[]) {
  return quotes.some((q) =>
    normalize(q)
      .replace(/[*_"“”‘’']/g, '')
      .split(/\s*(?:\.\.\.|…)\s*/)
      .some((part) => part.length >= 12 && text.includes(part.replace(/\.$/, ''))),
  );
}

export interface Learner {
  report: Report;
  /** Per question ID: correct on the new problem and, for a grounded run, supported by a real quote. */
  counted: Record<string, boolean>;
}

export interface Cell {
  label: string;
  role: Role;
  form: 'A' | 'B';
  condition: 'course' | 'baseline';
  grounded: boolean;
  learners: Learner[];
  /** Per objective: the share of learners who solved the new problem, and the Trial. */
  objectives: Record<string, { transfer: number; trial: number }>;
  mean: number;
  sd: number;
}

export async function cell(
  models: Models,
  run: Assessment,
  options: {
    label: string;
    role: Role;
    form: 'A' | 'B';
    condition: 'course' | 'baseline';
    grounded?: boolean;
    n: number;
  },
): Promise<Cell> {
  const { role, condition, grounded = false, n } = options;
  const packet = condition === 'course' ? run.packet : run.baseline;
  const text = grounded ? corpus(run.packet) : '';
  const learners = await Promise.all(
    Array.from({ length: n }, async () => {
      const { submission, evidence } = await sit(models, role, packet, grounded);
      const report = run.score(submission, await judge(models, run, submission));
      const counted = Object.fromEntries(
        report.results.map((r) => [
          r.id,
          r.transfer &&
            (!grounded || (r.response?.support !== 'outside' && quoted(text, evidence[r.id] ?? []))),
        ]),
      );
      return { report, counted };
    }),
  );
  const objectives: Cell['objectives'] = {};
  for (const r of learners[0].report.results)
    objectives[r.objective] = {
      transfer: learners.filter((l) => l.counted[r.id]).length / n,
      trial: learners.filter((l) => l.report.results.find((x) => x.id === r.id)?.trial).length / n,
    };
  const totals = learners.map(
    (l) => Object.values(l.counted).filter(Boolean).length / l.report.totals.expected,
  );
  const mean = totals.reduce((a, b) => a + b, 0) / n;
  const sd = Math.sqrt(totals.reduce((a, t) => a + (t - mean) ** 2, 0) / Math.max(1, n - 1));
  return { ...options, grounded, learners, objectives, mean, sd };
}
