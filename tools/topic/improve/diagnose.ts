// Diagnosis: why learners failed an objective on the first form, as problems with the lesson.
// The result goes to a reviser that must not see the tests, so any text that echoes a problem,
// option, method or answer of either form is removed here.
import { normalize } from '../benchmark/answers';
import type { Draft, Lesson } from '../topic';
import type { Cell } from './learn';
import { array, object, string, type Models } from './model';
import type { Benchmark, World } from './world';

export const KINDS = [
  'missing-step',
  'undefined-term',
  'misconception',
  'unclear-wording',
  'needs-example',
  'prerequisite-gap',
  'benchmark-issue',
] as const;

export interface Diagnosis {
  objective: string;
  island: string;
  /** Zero-based index of the section that teaches the objective. */
  section: number;
  weakness: number;
  problems: { kind: (typeof KINDS)[number]; description: string; section: string }[];
  fix: string;
}

const DIAGNOSE = `You are an instructional designer. Beginners studied a lesson, then answered a Trial and a new problem for one objective. Find why they failed, as problems with the lesson.
- Compare the learners' reasoning with the lesson. Look for a missing step, a term used before it is defined, a misconception the lesson does not address, unclear wording, a missing worked example or a missing prerequisite.
- Some learners studied a fictional version of the course. Use the renames to describe each problem in the real lesson's terms.
- Describe each problem in general teaching terms and name the lesson section. Never quote, paraphrase or give the values, options or answers of the test problems: a separate writer will revise the lesson and must not see the tests.
- If the failure comes from a flawed test problem and not from the lesson, report it as benchmark-issue.
- Return no problems if the lesson is not at fault.`;

const words = (s: string) =>
  normalize(s)
    // Keeps a decimal point between digits, so 3.25 stays one word.
    .replace(/(?<!\d)\.|\.(?!\d)|[^\p{L}\p{N}.]+/gu, ' ')
    .trim()
    .split(' ');
function shingles(s: string, n = 5) {
  const w = words(s);
  return Array.from({ length: Math.max(0, w.length - n + 1) }, (_, i) => w.slice(i, i + n).join(' '));
}

/** Text from the tests that must not reach the reviser. */
export function protectedText(forms: Benchmark[], lessons: Lesson[]) {
  const lessonText = ` ${words(JSON.stringify(lessons)).join(' ')} `;
  const phrases = new Set<string>();
  const values = new Set<string>();
  for (const form of forms)
    for (const item of form.items) {
      const a = item.answer;
      const answerText = [
        ...(a.type === 'choice' ? a.options : []),
        ...(a.type === 'text' ? a.accept : []),
        ...(a.type === 'number' ? [String(a.value)] : []),
      ];
      for (const s of [item.prompt, item.method, ...answerText]) {
        for (const sh of shingles(s)) if (!lessonText.includes(` ${sh} `)) phrases.add(sh);
        for (const v of s.match(/\d+(?:\.\d+)?/g) ?? [])
          if (v.length >= 2 && !lessonText.includes(` ${v} `)) values.add(v);
      }
    }
  return { phrases, values };
}

export function leaks(text: string, guard: ReturnType<typeof protectedText>) {
  const w = ` ${words(text).join(' ')} `;
  return (
    shingles(text).some((s) => guard.phrases.has(s)) || [...guard.values].some((v) => w.includes(` ${v} `))
  );
}

/** Objectives to work on, weakest first: new problems missed, then Trials missed. */
export function targets(draft: Draft, cells: Cell[], limit: number) {
  const course = cells.filter((c) => c.condition === 'course' && c.form === 'A');
  return draft.lessons
    .flatMap((lesson) =>
      lesson.tasks.map((task) => {
        const scores = course.map((c) => c.objectives[task.goal]).filter(Boolean);
        const weakness =
          scores.reduce((n, s) => n + (1 - s.transfer) + 0.5 * (1 - s.trial), 0) / Math.max(1, scores.length);
        return { lesson, task, weakness };
      }),
    )
    .filter((t) => t.weakness > 0)
    .sort((a, b) => b.weakness - a.weakness)
    .slice(0, limit);
}

export async function diagnose(
  models: Models,
  draft: Draft,
  cells: Cell[],
  world: World | null,
  guard: ReturnType<typeof protectedText>,
  limit: number,
): Promise<Diagnosis[]> {
  const course = cells.filter((c) => c.condition === 'course' && c.form === 'A');
  return Promise.all(
    targets(draft, cells, limit).map(async ({ lesson, task, weakness }) => {
      const attempts = course.flatMap((c) =>
        c.learners.map((l) => {
          const r = l.report.results.find((x) => x.objective === task.goal)!;
          return {
            version: c.label,
            trial: { prompt: r.trialPrompt, answer: r.response?.trial ?? '', correct: r.trial },
            problem: {
              prompt: r.transferPrompt,
              answer: r.response?.transfer ?? '',
              correct: !!l.counted[r.id],
            },
            reasoning: r.response?.reasoning ?? '',
            support: r.response?.support ?? '',
          };
        }),
      );
      const out = await models.ask<Pick<Diagnosis, 'problems' | 'fix'>>('author', {
        name: 'diagnosis',
        instructions: DIAGNOSE,
        input: JSON.stringify({
          objective: draft.brief.route.flatMap((r) => r.goals).find((g) => g.id === task.goal)?.objective,
          lesson: {
            title: lesson.title,
            sections: lesson.sections.map((s, i) => ({ index: i, title: s.title, text: s.text })),
            glossary: lesson.glossary,
            taughtIn: lesson.sections[task.section - 1]?.title,
          },
          renames: world ? [...world.renames, ...world.changes] : [],
          attempts,
        }),
        schema: object({
          problems: array(
            object({ kind: { type: 'string', enum: [...KINDS] }, description: string, section: string }),
          ),
          fix: string,
        }),
        effort: 'high',
      });
      const problems = out.problems.filter((p) => !leaks(p.description, guard));
      return {
        objective: task.goal,
        island: lesson.island,
        section: task.section - 1,
        weakness,
        problems,
        fix: leaks(out.fix, guard) ? '' : out.fix,
      };
    }),
  );
}
