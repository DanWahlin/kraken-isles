import { COURSE, courseIsland } from '../course/catalog';
import { loadPageParts } from '../course/load';
import { islandEntry, isIslandId } from '../islands/registry';
import { PAGES } from './content/index';
import { chapterUrl } from './course/chapters';
import { fieldPrompt, fieldSteps } from './field-guide';
import { escapeHtml, inlineHtml, inlineParts } from './inline-markup';
import { APP_TASKS, LEARNING, objectivesOf, REFLECTIONS } from './learning';
import { chartedIslands, type LearnStore } from './store';

/** Construct only on request. Use authored text, never resolved fork, branch, issue or model values. */
export async function handbook(store: LearnStore): Promise<string> {
  const course = COURSE;
  const d = store.progress.data;
  const tasks = LEARNING.file.appTasks.filter((t) => d.appTasks[t.id]);
  await loadPageParts([...d.pages, ...tasks.flatMap((t) => (t.promptPage ? [t.promptPage] : []))]);
  if (COURSE !== course || store.progress.data !== d) throw new Error('Voyage changed');
  const formulas = d.pages.flatMap((id) => {
    const page = PAGES.get(id);
    return page && inlineParts(page.caption).some((part) => part.kind === 'math') ? [page] : [];
  });
  const sections = chartedIslands().map(({ chapter, label, island, seal }) => {
    const port = courseIsland(island);
    const held = seal && d.seals.includes(seal);
    const reflection = REFLECTIONS.get(chapter);
    const picked = reflection?.choices.find((c) => c.id === d.reflections[chapter]?.choice);
    const objectives = objectivesOf(chapter).filter(
      (o) =>
        o.covers.quizzes?.some((q) => d.quizzes[q]) ||
        o.covers.quests?.some((q) => d.quests[q] === 'done') ||
        o.covers.appTasks?.some((id) => d.appTasks[id]),
    );
    const list = tasks.filter((t) => t.chapter === chapter);
    const notes = formulas.filter((p) => p.source.chapter === chapter);
    if (
      !held &&
      !picked &&
      !list.length &&
      !objectives.length &&
      !notes.length &&
      !d.arrivals.includes(island)
    )
      return '';
    const heading = isIslandId(island) ? islandEntry(island).name : label;
    const icon =
      held && isIslandId(island)
        ? `<svg aria-hidden="true" width="42" height="42" viewBox="0 0 40 40"><path d="${islandEntry(island).sealPath}" stroke="#08695e" stroke-width="2.3" fill="none" stroke-linejoin="round" stroke-linecap="round"/></svg>`
        : '';
    const lines = objectives.map((o) => {
      const review = o.covers.quizzes?.some(
        (id) => d.recap.items[id]?.box === 0 || (d.quizzes[id] && !d.quizzes[id].passed),
      );
      return `<li>${review ? '<b>Review · </b>' : ''}${inlineHtml(o.text)} <a href="${escapeHtml(chapterUrl(chapter, o.source.anchor))}">Lesson</a></li>`;
    });
    const work = list.map((t) => {
      const record = d.appTasks[t.id]!;
      const steps = fieldSteps(t, record);
      const status =
        record.status === 'done'
          ? 'Done'
          : steps.next < 0
            ? 'Ready to confirm'
            : `Next: step ${steps.next + 1}`;
      const example = fieldPrompt(t);
      return `<article><h3><span>${status}</span> ${escapeHtml(t.title)}</h3>
        ${t.practice && record.status === 'done' ? `<p><b>Try from memory:</b> ${inlineHtml(t.practice.goal)}</p>${record.practice ? `<p>Self-check: ${record.practice === 'independent' ? 'done without help' : 'review and retry'}</p>` : ''}` : ''}
        <p>${inlineHtml(t.why)} <a href="${escapeHtml(chapterUrl(chapter, t.source.anchor))}">Course steps</a></p>
        ${example ? `<pre>${escapeHtml(example.text)}</pre>` : ''}</article>`;
    });
    return `<section>${icon}<small>${escapeHtml(label)}</small>
      <h2>${escapeHtml(heading)}</h2>
      ${held ? `<strong>${escapeHtml(seal)}</strong> · ${escapeHtml(port?.homecoming ?? '')}` : ''}
      ${picked ? `<p>My takeaway: ${inlineHtml(picked.text)}</p>` : ''}
      <ul>${lines.join('')}</ul>${work.join('')}
      ${notes.map((p) => `<article><h3>${escapeHtml(p.title)}</h3><p>${inlineHtml(p.caption)}</p></article>`).join('')}
      <a href="${escapeHtml(chapterUrl(chapter))}">Open chapter</a></section>`;
  });
  const voyage = LEARNING.file.commission;
  const challenge =
    voyage && store.courseComplete()
      ? `<section><small>Optional assignment</small>
    <h2>${escapeHtml(voyage.title)}</h2><p>${inlineHtml(voyage.brief)}</p><ol>
    ${voyage.stages
      .map((s) => {
        const t = APP_TASKS.get(s.task)!;
        return `<li>${d.commission.includes(s.task) ? '✓ ' : ''}${inlineHtml(s.goal)}
        <a href="${escapeHtml(chapterUrl(t.chapter, t.source.anchor))}">Reference</a></li>`;
      })
      .join('')}</ol></section>`
      : '';
  const done = tasks.filter((t) => d.appTasks[t.id]?.status === 'done').length;
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
    <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'">
    <title>Captain’s Handbook · ${escapeHtml(course.title)}</title>
    <style>
      body{max-width:48rem;margin:auto;background:#f9f6eb;color:#113541;font:1.06rem/1.55 system-ui;overflow-wrap:anywhere}
      header,section{padding:1.6rem 6%}header{background:#103443;color:#fff6d9;border-bottom:5px solid #d8ac62}
      h1,h2{font:700 2rem Georgia,serif;margin:.4em 0}h2{font-size:1.65rem}
      small{letter-spacing:.1em;text-transform:uppercase;font-weight:700}header small{color:#ffd88e}
      a,span,small,strong{color:#08695e}section{border-bottom:1px solid #a2bfbb}
      svg{float:right;margin-left:.75rem;padding:.5rem;border-radius:50%;background:#f4dfaf}
      h3{font-size:1.08rem;margin-bottom:0}span{font-size:.85rem;margin-right:.55rem}
      [role=math]{font:italic 1.12em Georgia,serif;margin:0}
      pre{white-space:pre-wrap;background:#dfeee6;border-left:3px solid #087467;padding:.9em;font-size:.92rem}
      article{break-inside:avoid}h2,h3{break-after:avoid}@media print{body,header{background:white;color:black}header small{color:#113541}}
    </style><header><small>Kraken Isles · ${escapeHtml(course.title)}</small>
    <h1>Captain’s Handbook</h1>${escapeHtml(d.captainName ? `Captain ${d.captainName}` : 'Captain')} · ${escapeHtml(store.progress.shipName)}
    <p>${d.seals.length} ${d.seals.length === 1 ? 'Seal' : 'Seals'}${LEARNING.file.appTasks.length ? ` · ${done} practical ${done === 1 ? 'task' : 'tasks'} complete` : ''}</p></header>
    ${sections.join('') || '<section>Your first lesson will appear here as you explore.</section>'}${challenge}</html>`;
}
