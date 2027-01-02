// Reviews a course's visuals two ways. An audit: the author model looks at every picture with its page
// text and narration, and judges whether each objective needs a visual. A measurement: fresh learners
// answer the real course with no lessons, with the text only, and with the text and pictures.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { plots } from '../../../src/learn/plots';
import { assessment, readBenchmark } from '../benchmark/assessment';
import type { Draft } from '../topic';
import { cell, parts, type Cell, type Pictures } from './learn';
import { array, object, string, type Models, type Role } from './model';
import { pictures, renderVisuals, type Frame } from './visuals';
import { visualReport } from './visual-report';

export const FINDINGS = [
  'mismatch',
  'unreadable',
  'color-only',
  'undefined',
  'misleading',
  'off-objective',
  'clutter',
] as const;
export const NEEDS = ['essential', 'helpful', 'not-needed'] as const;

export interface Finding {
  island: string;
  /** One-based page number. */
  page: number;
  picture: string;
  kind: (typeof FINDINGS)[number];
  severity: 'high' | 'medium' | 'low';
  detail: string;
  fix: string;
}
export interface Need {
  island: string;
  goal: string;
  need: (typeof NEEDS)[number];
  /** True if the existing visuals on the teaching page serve the objective. */
  served: boolean;
  reason: string;
  suggestion: string;
}

const AUDIT = `You review the pictures in a lesson for learners who know nothing about the subject.
Each picture is what a learner sees on a lesson page: an interactive model at its start or after a button was pressed, a measurement diagram, or one step of a narrated 3D lesson with its narration.
Report only real problems, each tied to a picture ID:
- mismatch: a number, label, name or symbol in the picture differs from the page text or narration, or the narration describes something that the picture does not show.
- unreadable: a label is too small, cut off, hidden or overlapping.
- color-only: a meaning is shown only by color, with no label, shape or pattern.
- undefined: the picture uses a term, symbol or formula that the lesson has not introduced by that page.
- misleading: the geometry, scale, direction or quantity shown is wrong or suggests a wrong idea.
- off-objective: the picture does not show the idea that its page teaches.
- clutter: so much is shown that a beginner cannot find what matters.
Give a concrete fix: what to change, label, add or remove. Do not praise.
Then, for each objective, decide whether a beginner needs a visual to learn it: essential (spatial, geometric, a quantity that changes, a process over time), helpful, or not-needed. Say whether the visuals on its teaching page serve it. If they don't, suggest one: prefer a listed model, and say what it must show, label and start at. Otherwise describe a new visual in the same terms.`;

export async function audit(models: Models, draft: Draft, out: string, frames: Frame[]) {
  const goals = new Map(draft.brief.route.flatMap((r) => r.goals.map((g) => [g.id, g.objective])));
  const results = await Promise.all(
    draft.lessons.map(async (lesson, l) => {
      const shown = frames.filter((f) => f.lesson === l);
      const input = {
        models: {
          plots,
          explorers: {
            cable: 'A narrated 3D right-triangle scene with a measured angle, run, rise and cable',
            seasons: 'A narrated 3D Earth and Sun scene for the seasons, tilt and day length',
          },
          diagram:
            'A page-specific step-by-step diagram: points, segments, polygons, angle marks, circles, arcs, curves, axes, dimension lines and text, each step with a caption and its own emphasis',
        },
        lesson: {
          title: lesson.title,
          pages: lesson.sections.map((s, p) => ({
            page: p + 1,
            title: s.title,
            text: s.text,
            plot: s.plot ? `${s.plot}: ${plots[s.plot]}` : null,
            diagram: s.diagram?.alt ?? null,
            figure: s.figure?.alt ?? null,
            narration: s.explorer?.steps.map((step) => step.say) ?? null,
            pictures: shown.filter((f) => f.section === p).map((f) => f.id),
          })),
          glossary: lesson.glossary,
          objectives: lesson.tasks.map((t) => ({
            goal: t.goal,
            objective: goals.get(t.goal) ?? t.goal,
            page: t.section,
            practice: t.practice.prompt,
          })),
        },
      };
      const result = await models.ask<{
        findings: Omit<Finding, 'island'>[];
        objectives: Omit<Need, 'island'>[];
      }>('author', {
        name: 'visual-audit',
        instructions: AUDIT,
        input: JSON.stringify(input),
        images: pictures(out, shown),
        schema: object({
          findings: array(
            object({
              page: { type: 'integer' },
              picture: string,
              kind: { type: 'string', enum: [...FINDINGS] },
              severity: { type: 'string', enum: ['high', 'medium', 'low'] },
              detail: string,
              fix: string,
            }),
          ),
          objectives: array(
            object({
              goal: string,
              need: { type: 'string', enum: [...NEEDS] },
              served: { type: 'boolean' },
              reason: string,
              suggestion: string,
            }),
          ),
        }),
        maxOutputTokens: 32_000,
        effort: 'medium',
      });
      const known = new Set(lesson.tasks.map((t) => t.goal));
      return {
        findings: result.findings.map((f) => ({ ...f, island: lesson.island })),
        needs: result.objectives
          .filter((o) => known.has(o.goal))
          .map((o) => ({ ...o, island: lesson.island })),
      };
    }),
  );
  return { findings: results.flatMap((r) => r.findings), needs: results.flatMap((r) => r.needs) };
}

export function picturesFor(out: string, frames: Frame[]): Pictures {
  const pages: Record<string, string[]> = {};
  for (const f of frames) (pages[`${f.lesson}/${f.section}`] ??= []).push(f.id);
  return { images: pictures(out, frames), pages };
}

export type Condition = 'baseline' | 'text' | 'visual';
export interface Effect {
  island: string;
  goal: string;
  /** One-based teaching page. */
  page: number;
  visuals: Frame['kind'][];
  /** Share solved (new problem and Trial averaged), across the learner models. */
  baseline: number;
  text: number;
  visual: number;
}

/** Fresh learners answer with no lessons, the text only, and the text and pictures. */
export async function measure(
  models: Models,
  draft: Draft,
  benchmark: unknown,
  out: string,
  frames: Frame[],
  options: { learners: number; roles: Role[] },
) {
  const run = assessment(draft, readBenchmark(benchmark));
  const shown = picturesFor(out, frames);
  const groups = parts(draft.lessons.length, shown.images);
  const plan = options.roles.flatMap((role) =>
    (['baseline', 'text', 'visual'] as const).map((condition) => ({ role, condition })),
  );
  const cells = await Promise.all(
    plan.map(({ role, condition }) =>
      cell(models, run, {
        label: condition,
        role,
        form: 'A',
        condition: condition === 'baseline' ? 'baseline' : 'course',
        n: options.learners,
        parts: groups,
        ...(condition === 'visual' && { pictures: shown }),
      }),
    ),
  );
  return cells;
}

const average = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);

export function effects(draft: Draft, frames: Frame[], cells: Cell[]): Effect[] {
  const rate = (label: string, goal: string) =>
    average(
      cells
        .filter((c) => c.label === label && c.objectives[goal])
        .map((c) => (c.objectives[goal].transfer + c.objectives[goal].trial) / 2),
    );
  return draft.lessons.flatMap((lesson, l) =>
    lesson.tasks.map((t) => ({
      island: lesson.island,
      goal: t.goal,
      page: t.section,
      visuals: [
        ...new Set(frames.filter((f) => f.lesson === l && f.section === t.section - 1).map((f) => f.kind)),
      ],
      baseline: rate('baseline', t.goal),
      text: rate('text', t.goal),
      visual: rate('visual', t.goal),
    })),
  );
}

export interface VisualOptions {
  out: string;
  learners?: number;
  roles?: Role[];
  /** Skip the learners and only audit. */
  auditOnly?: boolean;
  log?: (line: string) => void;
}

export async function reviewVisuals(
  models: Models,
  draft: Draft,
  benchmark: unknown,
  options: VisualOptions,
) {
  const { out, learners = 3, roles = ['learner', 'small'], auditOnly = false } = options;
  const log = options.log ?? (() => {});
  if (!auditOnly && learners < 2) throw new Error('Use at least two learners per group.');
  mkdirSync(out, { recursive: true });
  const write = (name: string, value: unknown) =>
    writeFileSync(join(out, name), typeof value === 'string' ? value : JSON.stringify(value, null, 2));
  log('Rendering the visuals.');
  const frames = await renderVisuals(draft, out, log);
  write('frames.json', frames);
  // Fails before any model call if one lesson has more pictures than a request can carry.
  parts(draft.lessons.length, frames);
  log(`Auditing ${frames.length} pictures${auditOnly ? '' : ' and measuring learners'}.`);
  const [found, cells] = await Promise.all([
    audit(models, draft, out, frames),
    auditOnly ? Promise.resolve([]) : measure(models, draft, benchmark, out, frames, { learners, roles }),
  ]);
  const result = {
    frames,
    ...found,
    cells: cells.map(({ learners: group, ...c }) => ({ ...c, n: group.length })),
    effects: cells.length ? effects(draft, frames, cells) : [],
    usage: models.usage(),
    models: models.models,
  };
  write('visual-review.json', result);
  write('report.html', visualReport(draft, result));
  log(`Report: ${join(out, 'report.html')}`);
  return result;
}
export type VisualReview = Awaited<ReturnType<typeof reviewVisuals>>;
