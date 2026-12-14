import { GLOSSARY, PAGES } from './content/index';
import { inlinePlain } from './inline-markup';
import type { AppTask } from './learning';
import type { AppTaskRecord } from './progress';

export function fieldSteps(task: AppTask, record?: AppTaskRecord) {
  const checked = task.steps.map((text, i) => record?.status === 'done' || record?.steps?.[i] === text);
  const next = checked.indexOf(false);
  return { checked, next, count: checked.filter(Boolean).length };
}

export function fieldPrompt(task: AppTask) {
  const page = task.promptPage && PAGES.get(task.promptPage);
  return page ? { title: page.title, text: page.code ?? inlinePlain(page.caption) } : null;
}

/** Match a complete term, preferring the more specific phrase ("New worktree" before "Worktree"). */
export function guideTerm(text: string) {
  const words = inlinePlain(text).toLowerCase();
  let best;
  for (const entry of GLOSSARY.values()) {
    const term = entry.term.toLowerCase();
    if (!term || (best && term.length <= best.term.length)) continue;
    for (let at = words.indexOf(term); at >= 0; at = words.indexOf(term, at + term.length)) {
      if (/\w/.test(words[at - 1] ?? '') || /\w/.test(words[at + term.length] ?? '')) continue;
      best = entry;
      break;
    }
  }
  return best;
}
