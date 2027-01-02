// The reviser edits lesson text and glossary entries to fix diagnosed problems. It never sees the tests.
// Each candidate must validate, stay within a length budget, pass a separate fact check and leak nothing.
import { checkDraft, type Draft, type Lesson } from '../topic';
import { leaks, type Diagnosis, type protectedText } from './diagnose';
import { array, object, string, type Models } from './model';

export interface Edit {
  island: string;
  target: 'section' | 'glossary';
  /** Section index, or glossary index (-1 adds an entry). */
  index: number;
  term: string;
  text: string;
  objective: string;
  reason: string;
}

const REVISE = `You revise one lesson of a course for complete beginners. Fix each diagnosed problem with the smallest clear change.
- Edit only section text and glossary entries. Return the complete new text of each section you change.
- Keep everything that is correct. Keep the voice, **bold** markers and the order of ideas unless the problem is the order.
- Introduce each term and symbol before using it. Explain with a concrete example before the rule when a step is missing.
- Describe visuals with labels, shapes and positions, never by color alone.
- Use friendly contractions (you'll, doesn't). Don't add facts you are not sure of.
- Add no more than about 40% to a section. Prefer one precise sentence to a paragraph.
- Ignore problems of kind benchmark-issue.`;

const sectionText = (l: Lesson) => l.sections.reduce((n, s) => n + s.text.length, 0);

export async function revise(models: Models, draft: Draft, diagnoses: Diagnosis[]): Promise<Edit[]> {
  const byIsland = new Map<string, Diagnosis[]>();
  for (const d of diagnoses)
    if (d.problems.some((p) => p.kind !== 'benchmark-issue'))
      byIsland.set(d.island, [...(byIsland.get(d.island) ?? []), d]);
  const groups = await Promise.all(
    [...byIsland].map(async ([island, found]) => {
      const lesson = draft.lessons.find((l) => l.island === island)!;
      const out = await models.ask<{ edits: Omit<Edit, 'island'>[] }>('author', {
        name: 'revise',
        instructions: REVISE,
        input: JSON.stringify({
          course: draft.brief.title,
          audience: draft.brief.audience,
          lesson: {
            title: lesson.title,
            sections: lesson.sections.map((s, i) => ({ index: i, title: s.title, text: s.text })),
            glossary: lesson.glossary.map((g, i) => ({ index: i, ...g })),
          },
          problems: found,
        }),
        schema: object({
          edits: array(
            object({
              target: { type: 'string', enum: ['section', 'glossary'] },
              index: { type: 'integer' },
              term: string,
              text: string,
              objective: string,
              reason: string,
            }),
          ),
        }),
        effort: 'high',
      });
      return out.edits.map((e) => ({ ...e, island }));
    }),
  );
  return groups.flat();
}

export function applyEdits(draft: Draft, edits: Edit[]) {
  const next = structuredClone(draft);
  const applied: Edit[] = [];
  const refused: { edit: Edit; why: string }[] = [];
  for (const edit of edits) {
    const lesson = next.lessons.find((l) => l.island === edit.island);
    const text = edit.text.trim();
    if (!lesson || !text) {
      refused.push({ edit, why: 'Empty or unknown lesson.' });
      continue;
    }
    if (edit.target === 'section') {
      const section = lesson.sections[edit.index];
      if (!section) refused.push({ edit, why: 'Unknown section.' });
      else if (text.length > Math.max(section.text.length * 1.6, section.text.length + 400))
        refused.push({ edit, why: 'Too long.' });
      else {
        section.text = text;
        applied.push(edit);
      }
    } else {
      const term = edit.term.trim();
      const at = edit.index >= 0 ? edit.index : lesson.glossary.findIndex((g) => g.term === term);
      if (!term) refused.push({ edit, why: 'No term.' });
      else if (at >= 0 && at < lesson.glossary.length) {
        lesson.glossary[at] = { term, definition: text };
        applied.push(edit);
      } else {
        lesson.glossary.push({ term, definition: text });
        applied.push(edit);
      }
    }
  }
  return { draft: next, applied, refused };
}

/**
 * Validate a candidate: the course schema, a lesson-length budget against the original course,
 * no test text, and a separate fact check of every changed passage. Returns the edits that pass.
 */
export async function vet(
  models: Models,
  original: Draft,
  current: Draft,
  edits: Edit[],
  guard: ReturnType<typeof protectedText>,
  growth = 1.3,
) {
  const refused: { edit: Edit; why: string }[] = [];
  const clean = edits.filter((e) => {
    const bad = leaks(`${e.term} ${e.text}`, guard);
    if (bad) refused.push({ edit: e, why: 'Echoes a test problem.' });
    return !bad;
  });
  const before = (e: Edit) => {
    const lesson = current.lessons.find((l) => l.island === e.island)!;
    return e.target === 'section'
      ? (lesson.sections[e.index]?.text ?? '')
      : (lesson.glossary.find((g, i) => i === e.index || g.term === e.term)?.definition ?? '');
  };
  const checked = clean.length
    ? await models.ask<{ verdicts: { index: number; correct: boolean; issue: string }[] }>('author', {
        name: 'fact-check',
        instructions:
          'Check each revised passage of a beginner course for factual or mathematical errors and for statements that contradict the rest of the passage. Judge only correctness, not style. Give the issue in one sentence, or an empty string.',
        input: JSON.stringify({
          course: current.brief.title,
          passages: clean.map((e, index) => ({ index, term: e.term, before: before(e), after: e.text })),
        }),
        schema: object({
          verdicts: array(
            object({ index: { type: 'integer' }, correct: { type: 'boolean' }, issue: string }),
          ),
        }),
        effort: 'high',
      })
    : { verdicts: [] };
  const wrong = new Map(checked.verdicts.filter((v) => !v.correct).map((v) => [v.index, v.issue]));
  const kept = clean.filter((e, i) => {
    if (wrong.has(i)) refused.push({ edit: e, why: `Fact check: ${wrong.get(i)}` });
    return !wrong.has(i);
  });
  let result = applyEdits(current, kept);
  refused.push(...result.refused);
  for (const lesson of result.draft.lessons) {
    const base = original.lessons.find((l) => l.island === lesson.island)!;
    if (sectionText(lesson) <= sectionText(base) * growth) continue;
    for (const e of result.applied.filter((x) => x.island === lesson.island))
      refused.push({
        edit: e,
        why: `The lesson would grow past ${Math.round(growth * 100)}% of the original.`,
      });
    result = applyEdits(
      current,
      result.applied.filter((x) => x.island !== lesson.island),
    );
  }
  checkDraft(result.draft);
  return { draft: result.draft, applied: result.applied, refused };
}
