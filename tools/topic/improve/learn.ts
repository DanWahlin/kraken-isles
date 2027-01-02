// Fresh learners answer a packet with no tools and no other context. A grader judges rubric answers.
// A "grounded" learner must quote the lessons; an answer counts only if a quote is really in them.
import { assessment, type Judgements, type Report } from '../benchmark/assessment';
import { normalize } from '../benchmark/answers';
import { array, object, string, strings, type Models, type Role } from './model';

type Assessment = ReturnType<typeof assessment>;
type Packet = Assessment['packet'] | Assessment['baseline'];

const NOVICE =
  'You are a complete beginner. You are studying this subject for the first time. Follow the instructions in the packet exactly. Use only what the packet gives you.';
const PICTURES =
  ' The pictures after the packet are what you would see on the lesson pages. Each page lists the IDs of its pictures in "pictures". Some show an interactive model after a button was pressed, or a step of a narrated 3D lesson. Study them with the text.';
const PART =
  ' This is one part of the course: answer only the questions listed in it. Every lesson is there to study.';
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

/** The most pictures that one request may carry. */
export const MAX_IMAGES = 50;

/** Groups of consecutive lesson indexes, each with at most `limit` pictures. */
export function parts(lessons: number, images: { lesson: number }[], limit = MAX_IMAGES) {
  const groups: number[][] = [];
  let count = limit + 1;
  for (let l = 0; l < lessons; l++) {
    const n = images.filter((i) => i.lesson === l).length;
    if (n > limit)
      throw new Error(`Lesson ${l + 1} has ${n} pictures, more than the ${limit} a request can carry.`);
    if (count + n > limit) {
      groups.push([]);
      count = 0;
    }
    groups.at(-1)!.push(l);
    count += n;
  }
  return groups;
}

/**
 * One fresh learner's first response to a packet. With `groups`, the learner studies the course in
 * parts: each request has all the lesson text but only the questions (and pictures) of some lessons.
 */
export async function sit(
  models: Models,
  role: Role,
  packet: Packet,
  grounded = false,
  shown?: Pictures,
  groups?: number[][],
) {
  const course = packet.condition === 'course';
  const visual = !!shown && course;
  const schema = object({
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
  });
  const baseline = packet.condition === 'baseline';
  /** `only` limits the questions to those IDs, to ask again for answers that were missing. */
  const request = (part: number[] | null, only?: Set<string>) => {
    const keep = (l: number, id: string) => (!part || part.includes(l)) && (!only || only.has(id));
    const input = baseline
      ? { ...packet, questions: packet.questions.filter((q) => !only || only.has(q.id)) }
      : {
          ...packet,
          lessons: packet.lessons.map((lesson, l) => ({
            ...lesson,
            pages: visual
              ? lesson.pages.map((page, p) => ({ ...page, pictures: shown.pages[`${l}/${p}`] ?? [] }))
              : lesson.pages,
            questions: lesson.questions.filter((q) => keep(l, q.id)),
          })),
        };
    return models.ask<{ responses: Answer[] }>(role, {
      name: 'learner',
      instructions:
        NOVICE + (part || only ? PART : '') + (visual ? PICTURES : '') + (grounded && course ? GROUNDED : ''),
      input: JSON.stringify(input),
      ...(visual && { images: shown.images.filter((i) => !part || part.includes(i.lesson)) }),
      schema,
      effort: 'medium',
    });
  };
  const questions = baseline
    ? packet.questions.map((q) => ({ id: q.id, lesson: -1 }))
    : packet.lessons.flatMap((l, lesson) => l.questions.map((q) => ({ id: q.id, lesson })));
  const asked = new Set(questions.map((q) => q.id));
  const answered = (r: Answer) =>
    asked.has(r.id) && !!r.trial.trim() && !!r.transfer.trim() && !!r.reasoning.trim();
  const slices = course && groups ? groups : [null];
  const outs = await Promise.all(slices.map((part) => request(part)));
  // Ask once more for questions a response left out, so a skipped question isn't counted as wrong.
  const retries = await Promise.all(
    slices.map((part, i) => {
      const got = new Set(outs[i].responses.filter(answered).map((r) => r.id));
      const missing = questions.filter((q) => (!part || part.includes(q.lesson)) && !got.has(q.id));
      return missing.length
        ? request(part, new Set(missing.map((q) => q.id)))
        : Promise.resolve({ responses: [] as Answer[] });
    }),
  );
  const out = { responses: [...outs, ...retries].flatMap((o) => o.responses).filter(answered) };
  const responses = Object.fromEntries(
    out.responses.map(({ id, trial, transfer, reasoning, support }) => [
      id,
      { trial, transfer, reasoning, ...(!baseline && { support }) },
    ]),
  );
  const missing = [...asked].filter((id) => !(id in responses));
  const evidence = Object.fromEntries(out.responses.map((r) => [r.id, r.evidence]));
  return {
    submission: { assessment: packet.assessment, condition: packet.condition, learner: role, responses },
    evidence,
    missing,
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
    out.verdicts
      .filter((v) => ids.has(v.id))
      .map((v) => [v.id, { correct: v.correct, reason: v.reason.trim() || 'No reason given.' }]),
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

/** Lesson pictures for a learner: the images in order, and the picture IDs of each page by "lesson/page". */
export interface Pictures {
  /** `lesson` is the lesson index of the page the picture is on. */
  images: { label: string; url: string; lesson: number }[];
  pages: Record<string, string[]>;
}

export interface Learner {
  report: Report;
  /** Per question ID: correct on the new problem and, for a grounded run, supported by a real quote. */
  counted: Record<string, boolean>;
  /** Question IDs left unanswered after one more request. They count as wrong. */
  missing: string[];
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
  /** The share of questions that learners left unanswered. */
  unanswered: number;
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
    pictures?: Pictures;
    /** Study the course in these parts (see `sit`). */
    parts?: number[][];
  },
): Promise<Cell> {
  const { role, condition, grounded = false, n, pictures, parts: groups, ...rest } = options;
  const packet = condition === 'course' ? run.packet : run.baseline;
  const text = grounded ? corpus(run.packet) : '';
  const learners = await Promise.all(
    Array.from({ length: n }, async () => {
      const { submission, evidence, missing } = await sit(models, role, packet, grounded, pictures, groups);
      const report = run.score(submission, await judge(models, run, submission));
      const counted = Object.fromEntries(
        report.results.map((r) => [
          r.id,
          r.transfer &&
            (!grounded || (r.response?.support !== 'outside' && quoted(text, evidence[r.id] ?? []))),
        ]),
      );
      return { report, counted, missing };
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
  const unanswered =
    learners.reduce((a, l) => a + l.missing.length, 0) / Math.max(1, n * learners[0].report.results.length);
  return { ...rest, role, condition, grounded, learners, objectives, mean, sd, unanswered };
}
