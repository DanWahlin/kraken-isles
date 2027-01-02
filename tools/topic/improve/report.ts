import type { Draft } from '../topic';
import { CEILING, type Improvement } from './loop';

const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const pct = (n: number) => `${Math.round(n * 100)}%`;

const LABELS: Record<string, string> = {
  world: 'Counterfactual, learner model',
  'world-small': 'Counterfactual, small model',
  grounded: 'Real course, quotes required',
  real: 'Real course',
};

/** A portable report for the instructor. No scripts or remote assets. Includes test answers. */
export function improvementReport(source: Draft, result: Omit<Improvement, 'final'> & { final: Draft }) {
  const { history, stopped, usage, models, world, final, headroom } = result;
  const METHODS = {
    counterfactual: 'Counterfactual, learner model',
    small: 'Counterfactual, small model',
    grounded: 'Real course, quotes required',
  };
  const room = headroom.length
    ? `<h2>Room to learn</h2><p>Form B before and after the original lessons. A method whose learners already solve ${pct(CEILING)} or more before the lessons can't show much learning, so its gains say little.</p>
  <table><tr><th>Learners</th><th>Before</th><th>After</th><th>Gain</th><th>Note</th></tr>${headroom
    .map(
      (h) =>
        `<tr><td>${METHODS[h.method]}</td><td>${pct(h.before)}</td><td>${pct(h.after)}</td><td>${pct(h.after - h.before)}</td><td>${h.ceiling ? 'Ceiling: they already know most of it.' : ''}</td></tr>`,
    )
    .join('')}</table>`
    : '';
  const rows = history
    .map(
      (r) =>
        `<tr><td>${r.round}</td><td>${pct(r.scoreA)}</td><td>${pct(r.scoreB)}</td><td>±${pct(r.noise)}</td><td>${r.applied.length}</td><td>${r.round ? (r.kept ? 'Kept' : 'Reverted') : 'Start'}</td><td>${escape(r.reason)}</td></tr>`,
    )
    .join('');
  const cells = (r: Improvement['history'][number]) =>
    r.cells
      .map(
        (c) =>
          `<tr><td>${escape(LABELS[c.label] ?? c.label)}</td><td>${c.condition === 'baseline' ? 'Before the lessons' : 'With the lessons'}</td><td>${c.form}</td><td>${pct(c.mean)} ± ${pct(c.sd)}</td><td>${c.n}</td></tr>`,
      )
      .join('');
  const rounds = history
    .map(
      (r) => `<section><h2>Round ${r.round}${r.round ? ` · ${r.kept ? 'kept' : 'reverted'}` : ''}</h2>
      ${r.cells.length ? `<table><tr><th>Learners</th><th>Condition</th><th>Form</th><th>Solved</th><th>n</th></tr>${cells(r)}</table>` : ''}
      ${r.diagnoses
        .map(
          (d) =>
            `<h3>${escape(d.island)} / ${escape(d.objective)} · weakness ${d.weakness.toFixed(2)}</h3><ul>${d.problems
              .map(
                (p) => `<li><b>${escape(p.kind)}</b> (${escape(p.section)}): ${escape(p.description)}</li>`,
              )
              .join('')}</ul>${d.fix ? `<p>Suggested fix: ${escape(d.fix)}</p>` : ''}`,
        )
        .join('')}
      ${r.applied.length ? `<h3>Edits</h3><ul>${r.applied.map((e) => `<li>${escape(e.island)} ${e.target} ${e.target === 'glossary' ? escape(e.term) : e.index}: ${escape(e.reason)}</li>`).join('')}</ul>` : ''}
      ${r.refused.length ? `<h3>Refused</h3><ul>${r.refused.map(({ edit, why }) => `<li>${escape(edit.island)} ${edit.target} ${edit.target === 'glossary' ? escape(edit.term) : edit.index}: ${escape(why)}</li>`).join('')}</ul>` : ''}
    </section>`,
    )
    .join('');
  const changes = final.lessons
    .flatMap((lesson) => {
      const base = source.lessons.find((l) => l.island === lesson.island)!;
      const sections = lesson.sections
        .map((s, i) => [base.sections[i], s] as const)
        .filter(([a, b]) => a.text !== b.text)
        .map(
          ([a, b]) =>
            `<h3>${escape(lesson.island)} · ${escape(b.title)}</h3><div class="pair"><div><small>Before</small><p>${escape(a.text)}</p></div><div><small>After</small><p>${escape(b.text)}</p></div></div>`,
        );
      const terms = lesson.glossary
        .filter((g) => !base.glossary.some((b) => b.term === g.term && b.definition === g.definition))
        .map(
          (g) =>
            `<p>${escape(lesson.island)} glossary · <b>${escape(g.term)}</b>: ${escape(g.definition)}</p>`,
        );
      return [...sections, ...terms];
    })
    .join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escape(source.brief.title)} · Improvement</title>
  <style>body{margin:auto;padding:2rem 1rem 4rem;max-width:60rem;color:#143642;background:#f6f6f1;font:16px/1.5 system-ui;overflow-wrap:anywhere}
  h1{font:700 2.2rem/1.15 Georgia;margin:.5rem 0}header{background:#093444;color:#fff;padding:1.4rem;border-radius:1rem}header small{color:#ffe1a4}
  table{border-collapse:collapse;width:100%;background:white;margin:.5rem 0}th,td{border:1px solid #ccdcd9;padding:.35rem .55rem;text-align:left;vertical-align:top}
  section{background:white;border:1px solid #ccdcd9;border-radius:.6rem;padding:.2rem 1rem;margin:1rem 0}.pair{display:grid;grid-template-columns:1fr 1fr;gap:1rem}
  .pair div{background:#f6f6f1;padding:.5rem;border-radius:.4rem}@media(max-width:40rem){.pair{grid-template-columns:1fr}}</style>
  <header><small>COURSE IMPROVEMENT · INSTRUCTOR ONLY</small><h1>${escape(source.brief.title)}</h1>
  <p>${escape(stopped)} Author ${escape(models.author)}, learner ${escape(models.learner)}, small ${escape(models.small)}. ${usage.total.toLocaleString('en-US')} tokens.</p></header>
  <p>Form A finds problems. Form B, which no reviser saw, decides whether a revision stays. Scores are the share of new problems solved, averaged over the learner groups. ${world ? `Fictional world: <b>${escape(world.name)}</b>. ${escape(world.premise)}` : ''}</p>
  <table><tr><th>Round</th><th>Form A</th><th>Form B</th><th>Noise</th><th>Edits</th><th>Result</th><th>Why</th></tr>${rows}</table>
  ${room}
  ${rounds}
  <h2>Changes to review</h2>${changes || '<p>No changes were kept.</p>'}
  <p>AI learners measure what the text teaches these models, not what it teaches people. Review every change before you apply it to the course.</p></html>`;
}
