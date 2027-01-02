// Adds diagrams where a course needs a visual. From a visual review it picks the pages whose
// objectives need a picture they don't get, or whose plot the audit found off the objective or
// misleading. For each, the author model designs a step-by-step diagram (src/learn/diagram.ts), the
// game's own component draws it, and a separate audit looks at the pictures with fresh eyes. The
// design is revised with those findings up to `rounds` times, and kept only if the audit says it
// serves the objective with no serious problem. Nothing a test asks can reach the designer.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import chapterSchema from '../../../courses/schemas/chapter.schema.json';
import { diagramProblem, LIMITS, type Diagram } from '../../../src/learn/diagram';
import { plots } from '../../../src/learn/plots';
import { validate } from '../../../src/util/json-schema';
import type { Draft } from '../topic';
import { leaks, protectedText } from './diagnose';
import { array, object, string, type Models } from './model';
import { pictures, renderVisuals, type Frame } from './visuals';
import { FINDINGS, type Finding, type VisualReview } from './visual-review';
import type { Benchmark } from './world';

export interface Candidate {
  lesson: number;
  /** Zero-based. */
  section: number;
  island: string;
  goals: string[];
  /** Why the page gets a diagram: the audit's reasons and suggestions, and its findings on the plot. */
  reasons: string[];
  /** The audit found the page's plot off the objective or misleading, so a kept diagram takes its place. */
  replacePlot: boolean;
  essential: boolean;
}
export interface Round {
  diagram: Diagram | null;
  /** Why the design couldn't be drawn, if it couldn't. */
  invalid?: string;
  frames: Frame[];
  findings: Omit<Finding, 'island' | 'page'>[];
  serves: boolean;
  reason: string;
}
export interface Attempt extends Candidate {
  title: string;
  rounds: Round[];
  kept: boolean;
  verdict: string;
  /** The pictures of the page before, from the review. */
  before: Frame[];
}

const SERIOUS = new Set<string>(['mismatch', 'misleading', 'undefined', 'unreadable', 'clutter']);

/** Pages that need a diagram, essential needs first. A page with a 3D lesson keeps it and is skipped. */
export function candidates(draft: Draft, review: Pick<VisualReview, 'needs' | 'findings' | 'frames'>) {
  const found = new Map<string, Candidate>();
  const page = (lesson: number, section: number) => {
    const key = `${lesson}/${section}`;
    const l = draft.lessons[lesson];
    const s = l.sections[section];
    if (!s || s.explorer) return null;
    let c = found.get(key);
    if (!c) {
      c = { lesson, section, island: l.island, goals: [], reasons: [], replacePlot: false, essential: false };
      found.set(key, c);
    }
    return c;
  };
  for (const need of review.needs) {
    if (need.served || need.need === 'not-needed') continue;
    const l = draft.lessons.findIndex((x) => x.island === need.island);
    const task = draft.lessons[l]?.tasks.find((t) => t.goal === need.goal);
    if (!task) continue;
    const c = page(l, task.section - 1);
    if (!c) continue;
    c.goals.push(need.goal);
    c.reasons.push(`${need.goal} (${need.need}): ${need.reason} Suggestion: ${need.suggestion}`);
    c.essential ||= need.need === 'essential';
  }
  for (const f of review.findings) {
    if (f.severity !== 'high' || (f.kind !== 'off-objective' && f.kind !== 'misleading')) continue;
    const frame = review.frames.find((x) => x.id === f.picture && x.kind === 'plot');
    if (!frame) continue;
    const c = page(frame.lesson, frame.section);
    if (!c) continue;
    c.reasons.push(`The plot (${f.kind}): ${f.detail} Fix: ${f.fix}`);
    c.replacePlot = true;
  }
  for (const c of found.values())
    if (!c.goals.length)
      c.goals.push(
        ...draft.lessons[c.lesson].tasks.filter((t) => t.section === c.section + 1).map((t) => t.goal),
      );
  return [...found.values()].sort(
    (a, b) => Number(b.essential) - Number(a.essential) || a.lesson - b.lesson || a.section - b.section,
  );
}

const SHAPES = `Coordinates are [x, y] in the diagram's own units, x to the right and y up. Shapes:
- point: { type: "point", at, label?, place?: "n"|"ne"|"e"|"se"|"s"|"sw"|"w"|"nw" }
- segment: { type: "segment", from, to, label?, style?: "solid"|"dashed"|"dotted", arrow?: "end"|"both" }
- polygon: { type: "polygon", points: [[x,y], ...], label?, style?, fill?: "none"|"shade"|"hatch" }
- angle: { type: "angle", at, from, to, label?, right?: true }  (the arc at the corner "at" between the rays toward "from" and "to"; right: true draws a square corner mark)
- circle: { type: "circle", center, radius, label?, style? }
- arc: { type: "arc", center, radius, start, end, label?, style? }  (degrees counterclockwise from the positive x direction)
- curve: { type: "curve", points: [[x,y], ...], label?, style? }  (a smooth line through the points; give enough points for the shape, such as 25 to 100 for a wave)
- axes: { type: "axes", x: [min, max], y: [min, max], step?, grid?: true, names?: { x?, y? } }
- dimension: { type: "dimension", from, to, label, side?: "left"|"right" }  (a measurement line beside a length, with its label)
- text: { type: "text", at, label }
Every shape can also have "id" (so a step can focus or hide it) and "emphasis": "normal" | "focus" (thick highlighted line, bold label) | "faint" (thin dashed line).
The diagram: { alt, scale?: "equal"|"fit", shapes: [...], steps: [{ caption, focus?: [ids], hide?: [ids], shapes?: [...] }] }. Steps are not cumulative: each step draws the base shapes (minus its hidden ones, with its focused ones emphasized) plus its own shapes. Use "equal" for geometry, so lengths and angles are true; "fit" for a graph whose axes measure different things.
Every step uses the same scale, fitted to the shapes of all steps, so a shape far from the rest makes every step smaller. Keep the shapes of all steps close together.
Limits: ${LIMITS.shapes} base shapes, ${LIMITS.steps} steps, ${LIMITS.stepShapes} added shapes for each step, labels of at most ${LIMITS.label} characters, captions of at most ${LIMITS.caption} characters.`;

const DESIGN = `You design a step-by-step diagram for one lesson page. The learner knows nothing about the subject.
Teach the page's own idea with the page's own example and numbers. Never use numbers from the page's practice question or Trial, and never show the answer to a question.
Start with the situation and what is known, labeled. Then add or emphasize one idea for each step, in the order the page text introduces them. 2 to 6 steps.
Each caption says what the learner now sees and why it matters. Use only terms, symbols and formulas that the page or an earlier page has introduced, and keep every number identical to the text. Write plain, friendly sentences.
Keep each picture sparse: label what the step is about, at most about eight labels, short labels. Put a calculation in the caption or in one text shape.
Show meaning with labels, shapes, line weight and dash patterns, never by color alone. Draw geometry to scale: a 30° angle must look like 30°, and a longer side must be longer.
${SHAPES}
Return the diagram as a JSON string in "diagram", and in "notes" say in one sentence what it teaches.`;

const CHECK = `You check a new diagram for one lesson page, for learners who know nothing about the subject. Each picture is one step, with its caption below it.
Report only real problems, each tied to a picture ID:
- mismatch: a number, label, name or symbol in the picture or caption differs from the page text, or the caption describes something the picture does not show.
- unreadable: a label is too small, cut off, hidden, or touches or crosses another label or a line. Judge the pictures at the size shown.
- color-only: a meaning is shown only by color, with no label, shape or pattern.
- undefined: the diagram uses a term, symbol or formula that the lesson has not introduced by this page.
- misleading: the geometry, scale, direction or quantity shown is wrong or suggests a wrong idea.
- off-objective: the diagram does not show the idea that the page teaches.
- clutter: so much is shown that a beginner cannot find what matters.
Give a concrete fix for each. Then say whether the diagram serves the objectives (it shows what a beginner needs to see, at the page's pace) and why.`;

function parseDiagram(text: string): { diagram: Diagram | null; invalid?: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { diagram: null, invalid: 'The diagram is not valid JSON.' };
  }
  const issue = validate(chapterSchema.$defs.diagram, value, chapterSchema)[0];
  if (issue)
    return { diagram: null, invalid: `diagram${issue.path ? `.${issue.path}` : ''} ${issue.message}` };
  const problem = diagramProblem(value as Diagram);
  return problem ? { diagram: null, invalid: problem } : { diagram: value as Diagram };
}

/** Words of a diagram a learner reads, by where they are: its description, labels and captions. */
export function diagramParts(d: Diagram) {
  const labels = (shapes: Diagram['shapes']) =>
    shapes
      .flatMap((s) => [
        'label' in s ? (s.label ?? '') : '',
        ...(s.type === 'axes' ? [s.names?.x ?? '', s.names?.y ?? ''] : []),
      ])
      .join(' ');
  return [
    { where: 'the alt text', text: d.alt },
    { where: 'the base labels', text: labels(d.shapes) },
    ...d.steps.flatMap((s, k) => [
      { where: `the caption of step ${k + 1}`, text: s.caption },
      { where: `the labels of step ${k + 1}`, text: labels(s.shapes ?? []) },
    ]),
  ];
}

export const diagramText = (d: Diagram) =>
  diagramParts(d)
    .map((p) => p.text)
    .join(' ');

/** Numbers in the page's own questions that the course hasn't shown by this page: a diagram must not give them away. */
export function questionNumbers(draft: Draft, c: Candidate) {
  const lesson = draft.lessons[c.lesson];
  const text = ` ${[
    ...draft.lessons.slice(0, c.lesson).flatMap((l) => l.sections.map((x) => x.text)),
    ...lesson.sections.slice(0, c.section + 1).map((x) => x.text),
  ].join(' ')} `;
  const found = new Set<string>();
  for (const t of lesson.tasks.filter((x) => x.section === c.section + 1))
    for (const v of JSON.stringify([t.practice, t.trial]).match(/\d+(?:\.\d+)?/g) ?? [])
      if (v.length >= 2 && !new RegExp(`(?<![\\d.])${v.replace('.', '\\.')}(?![\\d]|\\.\\d)`).test(text))
        found.add(v);
  return found;
}

function context(draft: Draft, c: Candidate, plotReplaced: boolean) {
  const lesson = draft.lessons[c.lesson];
  const s = lesson.sections[c.section];
  return {
    course: draft.brief.title,
    lesson: lesson.title,
    earlierPages: lesson.sections.slice(0, c.section).map((p) => ({ title: p.title, text: p.text })),
    page: { title: s.title, text: s.text },
    termsSoFar: draft.lessons.slice(0, c.lesson + 1).flatMap((l) => l.glossary.map((g) => g.term)),
    objectives: c.goals.map((goal) => ({
      goal,
      objective: draft.brief.route[c.lesson]?.goals.find((g) => g.id === goal)?.objective ?? goal,
    })),
    otherVisuals: [
      s.figure ? `a measurement diagram: ${s.figure.alt}` : '',
      s.plot && !plotReplaced ? `an interactive plot: ${plots[s.plot]}` : '',
    ].filter(Boolean),
    why: c.reasons,
  };
}

export interface AddOptions {
  out: string;
  /** Revisions after the first design. */
  rounds?: number;
  /** Most pages to work on. */
  limit?: number;
  benchmark?: unknown;
  log?: (line: string) => void;
  /** Draws the pictures; tests replace the headless browser. */
  render?: typeof renderVisuals;
}

/** Designs, draws, checks and revises a diagram for each candidate page; returns the course with the kept ones. */
export async function addVisuals(models: Models, draft: Draft, review: VisualReview, options: AddOptions) {
  const { out, rounds = 2, limit = 8 } = options;
  const log = options.log ?? (() => {});
  const guard = options.benchmark
    ? protectedText([options.benchmark as Benchmark], draft.lessons)
    : { phrases: new Set<string>(), values: new Set<string>() };
  const chosen = candidates(draft, review).slice(0, limit);
  // One headless browser at a time; the model calls still run side by side.
  let queue: Promise<unknown> = Promise.resolve();
  const render = (one: Draft, dir: string) => {
    const run = queue.then(() => (options.render ?? renderVisuals)(one, dir));
    queue = run.catch(() => {});
    return run;
  };
  log(`Designing diagrams for ${chosen.length} pages.`);
  const attempts = await Promise.all(
    chosen.map(async (c): Promise<Attempt> => {
      const s = draft.lessons[c.lesson].sections[c.section];
      const prefix = `L${c.lesson + 1}.P${c.section + 1}`;
      const facts = context(draft, c, c.replacePlot);
      const numbers = questionNumbers(draft, c);
      const history: Round[] = [];
      let previous: { diagram: string; problems: string[] } | null = null;
      for (let r = 0; r <= rounds; r++) {
        const design: { diagram: string; notes: string } = await models.ask('author', {
          name: 'diagram-design',
          instructions: DESIGN,
          input: JSON.stringify(previous ? { ...facts, previousDesign: previous } : facts),
          schema: object({ diagram: string, notes: string }),
          maxOutputTokens: 24_000,
          effort: 'medium',
        });
        let { diagram, invalid } = parseDiagram(design.diagram);
        if (diagram) {
          const words = diagramText(diagram);
          const given = [...numbers].find((v) =>
            ` ${words} `.match(new RegExp(`(?<![\\d.])${v.replace('.', '\\.')}(?![\\d]|\\.\\d)`)),
          );
          if (given) invalid = `It shows ${given}, a number from the page's practice question or Trial.`;
          else if (leaks(words, guard)) {
            // Say where, not what: the designer must not learn the test's words.
            const where = diagramParts(diagram).find((p) => leaks(p.text, guard))?.where ?? 'its text';
            invalid = `It repeats words or numbers from the independent test in ${where}. Reword that part with the page's own words and numbers.`;
          }
          if (invalid) diagram = null;
        }
        if (!diagram) {
          history.push({ diagram: null, invalid, frames: [], findings: [], serves: false, reason: invalid! });
          previous = { diagram: design.diagram, problems: [invalid!] };
          log(`${c.island} page ${c.section + 1}, round ${r + 1}: ${invalid}`);
          continue;
        }
        const dir = join(out, 'added', `${prefix}.r${r + 1}`);
        const one: Draft = {
          ...draft,
          lessons: [{ ...draft.lessons[c.lesson], sections: [{ title: s.title, text: s.text, diagram }] }],
        };
        const frames = (await render(one, dir)).map((f) => ({
          ...f,
          lesson: c.lesson,
          section: c.section,
          id: f.id.replace(/^L1\.P1/, prefix),
          file: join('added', `${prefix}.r${r + 1}`, f.file),
        }));
        const check = await models.ask<{
          findings: Omit<Finding, 'island' | 'page'>[];
          serves: boolean;
          reason: string;
        }>('author', {
          name: 'diagram-check',
          instructions: CHECK,
          input: JSON.stringify({ ...facts, why: undefined, diagram }),
          images: pictures(out, frames),
          schema: object({
            findings: array(
              object({
                picture: string,
                kind: { type: 'string', enum: [...FINDINGS] },
                severity: { type: 'string', enum: ['high', 'medium', 'low'] },
                detail: string,
                fix: string,
              }),
            ),
            serves: { type: 'boolean' },
            reason: string,
          }),
          maxOutputTokens: 16_000,
          effort: 'medium',
        });
        history.push({ diagram, frames, ...check });
        const serious = check.findings.filter(
          (f) => f.severity === 'high' || (f.severity === 'medium' && SERIOUS.has(f.kind)),
        );
        log(
          `${c.island} page ${c.section + 1}, round ${r + 1}: ${check.serves ? 'serves' : "doesn't serve"}, ${serious.length} serious of ${check.findings.length} findings.`,
        );
        if (check.serves && !serious.length) break;
        previous = {
          diagram: JSON.stringify(diagram),
          problems: [
            ...(check.serves ? [] : [`It doesn't serve the objectives: ${check.reason}`]),
            ...check.findings.map((f) => `${f.picture} ${f.kind} (${f.severity}): ${f.detail} Fix: ${f.fix}`),
          ],
        };
      }
      const last = history[history.length - 1];
      const serious = last.findings.filter(
        (f) => f.severity === 'high' || (f.severity === 'medium' && SERIOUS.has(f.kind)),
      );
      const kept = !!last.diagram && last.serves && !serious.length;
      return {
        ...c,
        title: s.title,
        rounds: history,
        kept,
        verdict: kept
          ? `Kept after ${history.length} ${history.length === 1 ? 'design' : 'designs'}${c.replacePlot ? '; it replaces the plot' : ''}.`
          : `Dropped: ${last.diagram ? (last.serves ? `${serious.length} serious ${serious.length === 1 ? 'problem remains' : 'problems remain'}` : last.reason) : last.invalid}`,
        before: review.frames.filter((f) => f.lesson === c.lesson && f.section === c.section),
      };
    }),
  );
  const course: Draft = structuredClone(draft);
  for (const a of attempts.filter((x) => x.kept)) {
    const section = course.lessons[a.lesson].sections[a.section];
    section.diagram = a.rounds[a.rounds.length - 1].diagram!;
    if (a.replacePlot) delete section.plot;
  }
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'added.json'), JSON.stringify(attempts, null, 2));
  return { course, attempts };
}
