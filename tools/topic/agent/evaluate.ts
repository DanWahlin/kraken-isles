import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { EvaluationCommand, Request } from './commands';
import { courseZip } from '../archive';
import { readPlayerZip } from '../editor/import-course';
import { project, Refusal, save } from '../projects';
import { checkDraft, type Draft } from '../topic';
import { answerSchema } from '../benchmark/answers';
import {
  assessment,
  benchmarkSchema,
  compare,
  readBenchmark,
  type Condition,
  type Judgements,
  type Report,
} from '../benchmark/assessment';
import { gainReport, instructorReport } from '../benchmark/report';

type Course = ReturnType<typeof project>;

const WRITER = `Write an independent benchmark for this course. You have the objectives, not the lessons: do not read the draft, lessons, packets or the course's questions.
For each objective write one new problem that a beginner who mastered it can solve and that a person who did not cannot. Use a new context and new numbers. Avoid terms, symbols or notation that only this course would use; define any you need in the prompt. State the precision, units and answer form in the prompt.
Choose the answer type that marks it most reliably: number (value, optional unit and tolerance), choice (2-8 options, one correct), text (short exact forms) or rubric (phrases for each required idea, plus common misconceptions in reject). Prefer number and choice. Use rubric only for an explanation.
Cite a public https reference for each problem in references. Write method as an expert's solution for the instructor.
Return {version, scope, references, items}, one item per objective ID, in the order given.`;

const benchmarkFile = (course: Course) => course.file('benchmark');
const runs = (course: Course) => join(course.workspace, 'evaluations');

function savedBenchmark(course: Course) {
  const path = benchmarkFile(course);
  if (!existsSync(path)) throw new Refusal(404, 'Save a benchmark first with save_benchmark.');
  return JSON.parse(readFileSync(path, 'utf8')) as unknown;
}

function needDraft(course: Course): Draft {
  const { draft } = course.current();
  if (!draft) throw new Refusal(404, 'Write the lessons first.');
  return draft;
}

// Evaluate what players get: the built package, read back like an exported ZIP.
function built(course: Course, name: string) {
  const draft: unknown = JSON.parse(JSON.stringify(readPlayerZip(courseZip(course.buildFolder(name)))));
  checkDraft(draft);
  return assessment(draft, savedBenchmark(course));
}

interface Run {
  id: string;
  created: number;
  build: string;
  /** The learner's response as received, so verdicts can rescore it. */
  submission: unknown;
  judgements: Judgements;
  report: Report;
}

function history(course: Course): Run[] {
  const dir = runs(course);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => /^\d+-[0-9a-f-]{36}\.json$/.test(f))
    .map((f) => JSON.parse(readFileSync(join(dir, f), 'utf8')) as Run)
    .sort((a, b) => a.created - b.created);
}

function summary({ id, created, build, report }: Run) {
  const { condition, learner, assessment, totals } = report;
  return { id, created, build, condition, learner, assessment, totals };
}

/** The latest baseline for this assessment and learner, or for this assessment. */
function gainFor(all: Run[], after: Run) {
  const baselines = all.filter(
    (r) => r.report.condition === 'baseline' && r.report.assessment === after.report.assessment,
  );
  const before =
    baselines.filter((r) => r.report.learner === after.report.learner).at(-1) ?? baselines.at(-1) ?? null;
  return before && compare(before.report, after.report);
}

/** Score a run, keep it with its report, and compare a course run with its baseline. */
function record(course: Course, run: Omit<Run, 'report'>) {
  const assess = built(course, run.build);
  let report: Report;
  try {
    report = assess.score(run.submission, run.judgements);
  } catch (error) {
    throw new Refusal(400, error instanceof Error ? error.message : String(error));
  }
  const dir = runs(course);
  mkdirSync(dir, { recursive: true });
  const saved: Run = { ...run, report };
  save(join(dir, `${saved.id}.json`), saved);
  const gain = report.condition === 'course' ? gainFor(history(course), saved) : null;
  const html = join(dir, `${saved.id}.html`);
  writeFileSync(html, gain ? gainReport(gain, report) : instructorReport(report));
  const judged = new Set(Object.keys(run.judgements));
  const judge = assess.toJudge(run.submission).filter((j) => !judged.has(j.id));
  return {
    run: saved.id,
    condition: report.condition as Condition,
    totals: report.totals,
    review: report.review,
    warnings: report.warnings,
    gain: gain && {
      trial: gain.trial,
      transfer: gain.transfer,
      learned: gain.learned,
      regressed: gain.regressed,
      notLearned: gain.notLearned,
      warnings: gain.warnings,
    },
    judge,
    report: html,
    next: judge.length
      ? 'Phrase matching marked the rubric items in judge. Give only that list to a separate fresh grader and send its verdicts with judge.'
      : report.condition === 'baseline'
        ? 'Now give the course packet to a different fresh learner of the same kind and score it.'
        : gain
          ? 'Investigate regressed and not learned objectives in the lessons. Read the report for explanations.'
          : 'No baseline for this assessment. Score a baseline run to measure the gain.',
  };
}

type Args<K extends EvaluationCommand> = Extract<Request, { name: K }>['args'];

export function evaluation<K extends EvaluationCommand>(course: Course, name: K, args: Args<K>) {
  switch (name) {
    case 'benchmark': {
      const draft = needDraft(course);
      const path = benchmarkFile(course);
      const saved = existsSync(path) ? readBenchmark(savedBenchmark(course)) : null;
      return {
        course: draft.brief.title,
        audience: draft.brief.audience,
        language: draft.brief.language,
        objectives: draft.brief.route.flatMap(({ island, goals }) =>
          goals.map(({ id, objective }) => ({ island, id, objective })),
        ),
        instructions: WRITER,
        schema: z.toJSONSchema(
          benchmarkSchema.extend({
            items: z.array(
              z.strictObject({
                objective: z.string(),
                reference: z.string(),
                prompt: z.string(),
                answer: answerSchema,
                method: z.string(),
              }),
            ),
          }),
          { target: 'draft-7' },
        ),
        saved: saved && { version: saved.version, items: saved.items.length, scope: saved.scope },
      };
    }
    case 'save_benchmark': {
      const { content, replace } = args as Args<'save_benchmark'>;
      const path = benchmarkFile(course);
      if (existsSync(path) && !replace)
        throw new Refusal(409, 'A benchmark is saved. Keep it for comparisons, or set replace: true.');
      let run;
      try {
        run = assessment(needDraft(course), content);
      } catch (error) {
        if (error instanceof Refusal) throw error;
        throw new Refusal(400, error instanceof Error ? error.message : String(error));
      }
      save(path, content);
      return {
        saved: true,
        items: run.packet.lessons.flatMap((l) => l.questions).length,
        warnings: run.warnings,
      };
    }
    case 'packet': {
      const { name: build, condition } = args as Args<'packet'>;
      const run = built(course, build);
      const packet = condition === 'baseline' ? run.baseline : run.packet;
      // A new folder holds only the packet, so a learner given it cannot find the benchmark or lessons.
      const folder = mkdtempSync(join(tmpdir(), `kraken-${condition}-`));
      const path = join(folder, 'packet.json');
      writeFileSync(path, JSON.stringify(packet, null, 2), { flag: 'wx', mode: 0o600 });
      return {
        path,
        condition,
        assessment: packet.assessment,
        questions: run.baseline.questions.length,
        warnings: run.warnings,
        next: `Start a fresh learner with no repository, tools or earlier runs. Give it only ${path} and ask for JSON in the format its instructions state. Send its first response to score unchanged.`,
      };
    }
    case 'score': {
      const { name: build, responses, learner } = args as Args<'score'>;
      const created = Date.now();
      const submission = learner ? { ...responses, learner } : responses;
      return record(course, {
        id: `${created}-${randomUUID()}`,
        created,
        build,
        submission,
        judgements: {},
      });
    }
    case 'judge': {
      const { run: id, judgements } = args as Args<'judge'>;
      const run = history(course).find((r) => r.id === id);
      if (!run) throw new Refusal(404, 'Evaluation run not found.');
      return record(course, { ...run, judgements });
    }
    case 'results': {
      const all = history(course);
      const latest = all.filter((r) => r.report.condition === 'course').at(-1);
      const gain = latest ? gainFor(all, latest) : null;
      // Rewritten here, so a baseline judged after the course run still shows in the report.
      const report = latest && join(runs(course), `${latest.id}.html`);
      if (latest && report)
        writeFileSync(report, gain ? gainReport(gain, latest.report) : instructorReport(latest.report));
      return { runs: all.map(summary), gain, report };
    }
  }
}
