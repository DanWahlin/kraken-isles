import type { Draft, DraftIssue } from '../topic';
import { port } from './model';

export const steps = ['Course', 'Islands', 'Draft', 'Review', 'Build'] as const;
export type Step = (typeof steps)[number];
export const stepNames = {
  Course: 'Course details',
  Islands: 'Plan islands',
  Draft: 'Create lessons',
  Review: 'Edit & test',
  Build: 'Build & share',
};
export const tabs = ['Lesson', 'Dialogue', 'Practice', 'Trial'] as const;
export type Position = { tab: DraftIssue['tab']; goal: number; page: number };
export const first: Position = { tab: 'Lesson', goal: 0, page: 0 };
type Cursor = Position & { step: Step; island: number };

export function resume(key: string): Cursor {
  const empty: Cursor = { ...first, step: 'Course', island: 0 };
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (
      saved &&
      steps.includes(saved.step) &&
      tabs.includes(saved.tab) &&
      Number.isInteger(saved.island) &&
      saved.island >= 0 &&
      [saved.goal, saved.page].every((n) => Number.isInteger(n) && n >= -1)
    )
      return saved;
  } catch (error) {
    console.warn('Could not restore the last editing position.', error);
  }
  return empty;
}

export function focusIssue(issue: DraftIssue) {
  requestAnimationFrame(() => {
    const editor = document.querySelector('.islandEditor');
    if (!editor) return;
    const scope =
      issue.page !== undefined
        ? editor.querySelector(`[data-page="${issue.page}"]`)
        : issue.field === 'term' || issue.field === 'definition'
          ? editor.querySelector('[data-glossary]')
          : editor;
    const fields: Record<string, string> = {
      briefing: 'Welcome aboard',
      title: issue.page === undefined ? 'Lesson title' : 'Page title',
      welcome: 'Wingman’s arrival message',
      minutes: 'Minutes',
      text: 'Lesson text',
      dialogue: 'Spoken dialogue',
      section: 'Supporting lesson page',
      situation: 'Situation',
      prompt: 'Question',
      unit: 'Unit',
    };
    const labels = Array.from(scope?.querySelectorAll('label') ?? []);
    const inputs = Array.from(scope?.querySelectorAll<HTMLInputElement>('input,textarea') ?? []);
    const input =
      labels.find((label) => label.textContent === fields[issue.field])?.control ??
      inputs.find((el) => !el.value.trim() && !el.disabled) ??
      inputs.find((el) => el.type !== 'checkbox' && !el.disabled);
    if (input) {
      const details = input.closest('details');
      if (details) details.open = true;
      input.focus({ preventScroll: true });
      input.scrollIntoView({ block: 'center' });
    } else scope?.scrollIntoView({ block: 'start' });
  });
}

export function Issues({
  draft,
  issues,
  fix,
}: {
  draft: Draft;
  issues: DraftIssue[];
  fix: (issue: DraftIssue) => void;
}) {
  if (!issues.length) return null;
  return (
    <details className="sheet issues">
      <summary>
        {issues.length} {issues.length === 1 ? 'item needs' : 'items need'} attention
      </summary>
      {issues.map((issue, i) => {
        const stop = draft.brief.route[issue.island];
        return (
          <div className="line" key={i}>
            <span className="grow">
              <b>
                {port(stop.island).name} · {issue.tab}
              </b>
              {issue.page !== undefined && ` · Page ${issue.page + 1}`}
              {issue.goal !== undefined &&
                ` · ${stop.goals[issue.goal]?.objective || `Objective ${issue.goal + 1}`}`}
              <small>{issue.message}</small>
            </span>
            <button
              className="quiet"
              onClick={(e) => {
                e.currentTarget.closest('details')!.open = false;
                fix(issue);
              }}
            >
              Fix
            </button>
          </div>
        );
      })}
    </details>
  );
}
