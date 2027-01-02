import type { Draft } from '../topic';
import { CEILING } from './loop';
import type { Attempt } from './add-visuals';
import type { Effect, Finding, Need, VisualReview } from './visual-review';

const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const pct = (n: number) => `${Math.round(n * 100)}%`;
const ROLES: Record<string, string> = {
  learner: 'Learner model',
  small: 'Small model',
  author: 'Author model',
};
/** An effect this large is at least one learner in three on both the new problem and the Trial. */
export const CLEAR = 0.25;

export function flags(need: Need | undefined, effect: Effect | undefined) {
  const out: string[] = [];
  const hasVisual = !!effect?.visuals.length;
  if (need?.need === 'essential' && !hasVisual) out.push('Needs a visual');
  else if (need && need.need !== 'not-needed' && hasVisual && !need.served)
    out.push("Visual doesn't serve it");
  else if (need?.need === 'helpful' && !hasVisual) out.push('Could use a visual');
  if (effect && effect.visual - effect.text <= -CLEAR) out.push('Pictures lowered scores');
  if (effect && effect.visual < 0.67) out.push('Still weak with pictures');
  return out;
}

function addedSection(attempts: Attempt[]) {
  const image = (f: { file: string; id: string; state: string }) =>
    `<figure><img src="${escape(f.file)}" alt="${escape(f.id)}" loading="lazy"><figcaption>${escape(f.id)} · ${escape(f.state)}</figcaption></figure>`;
  const items = attempts
    .map((a) => {
      const rounds = a.rounds
        .map(
          (r, i) =>
            `<h4>Design ${i + 1}${r.diagram ? ` · ${r.serves ? 'serves the objectives' : "doesn't serve them"}` : ''}</h4>${
              r.diagram
                ? `<div class="strip">${r.frames.map(image).join('')}</div><p>${escape(r.reason)}</p>${
                    r.findings.length
                      ? `<ul>${r.findings.map((f) => `<li><b>${escape(f.severity)} · ${escape(f.kind)}</b> ${escape(f.picture)}: ${escape(f.detail)} <i>Fix:</i> ${escape(f.fix)}</li>`).join('')}</ul>`
                      : '<p>No problems found.</p>'
                  }`
                : `<p>Not drawn: ${escape(r.invalid ?? '')}</p>`
            }`,
        )
        .join('');
      return `<section class="added ${a.kept ? 'kept' : 'dropped'}"><h3>${escape(a.island)} page ${a.section + 1}: ${escape(a.title)}</h3><p><b>${escape(a.verdict)}</b></p><ul>${a.reasons.map((r) => `<li>${escape(r)}</li>`).join('')}</ul>${
        a.before.length
          ? `<h4>Before</h4><div class="strip">${a.before.map(image).join('')}</div>`
          : '<h4>Before</h4><p>No visual.</p>'
      }${rounds}</section>`;
    })
    .join('');
  return `<h2>New diagrams</h2><p>Pages whose objectives need a visual they don't get, or whose plot doesn't serve them. Each design was drawn by the game's own component and checked by a separate audit that saw only the page and the pictures. A design is kept when that audit says it serves the objectives and finds no high problem and no medium mismatch, misleading, undefined, unreadable or clutter problem.</p>${items || '<p>No page needed one.</p>'}`;
}

export function visualReport(
  draft: Draft,
  review: Omit<VisualReview, 'usage'> & { usage: { total: number } },
  added: Attempt[] = [],
) {
  const { frames, findings, needs, cells, effects, usage, models } = review;
  const goals = new Map(draft.brief.route.flatMap((r) => r.goals.map((g) => [g.id, g.objective])));
  const frameOf = new Map(frames.map((f) => [f.id, f]));
  const summary = [...new Set(cells.map((c) => c.role))]
    .map((role) => {
      const at = (label: string) => cells.find((c) => c.role === role && c.label === label);
      const cellText = (label: string) => {
        const c = at(label);
        return c
          ? `${pct(c.mean)} ± ${pct(c.sd)}${c.unanswered ? ` <small>(${pct(c.unanswered)} unanswered)</small>` : ''}`
          : '–';
      };
      return `<tr><td>${ROLES[role] ?? role} (${escape(models[role as keyof typeof models] ?? '')})</td><td>${cellText('baseline')}</td><td>${cellText('text')}</td><td>${cellText('visual')}</td></tr>`;
    })
    .join('');
  const ceiling = cells
    .filter((c) => c.label === 'baseline' && c.mean >= CEILING)
    .map((c) => ROLES[c.role] ?? c.role);
  const rows = draft.lessons
    .flatMap((lesson) =>
      lesson.tasks.map((t) => {
        const need = needs.find((n) => n.goal === t.goal);
        const effect = effects.find((e) => e.goal === t.goal);
        return { lesson, t, need, effect, flags: flags(need, effect) };
      }),
    )
    .sort((a, b) => b.flags.length - a.flags.length);
  const objectives = rows
    .map(
      ({ lesson, t, need, effect, flags: f }) =>
        `<tr class="${f.length ? 'flag' : ''}"><td>${escape(lesson.island)} p${t.section}</td><td><b>${escape(t.goal)}</b><br>${escape(goals.get(t.goal) ?? '')}</td><td>${effect?.visuals.join(', ') || 'none'}</td><td>${need ? `${need.need}${need.served ? '' : ', not served'}` : '–'}</td>${
          effect
            ? `<td>${pct(effect.baseline)}</td><td>${pct(effect.text)}</td><td>${pct(effect.visual)}</td>`
            : '<td>–</td><td>–</td><td>–</td>'
        }<td>${f.map(escape).join('<br>')}</td><td>${need && (f.length || !need.served) ? `${escape(need.reason)}${need.suggestion ? `<br><i>Suggestion:</i> ${escape(need.suggestion)}` : ''}` : ''}</td></tr>`,
    )
    .join('');
  const rank = { high: 0, medium: 1, low: 2 };
  const problems = [...findings]
    .sort((a, b) => rank[a.severity] - rank[b.severity])
    .map((f: Finding) => {
      const frame = frameOf.get(f.picture);
      return `<div class="finding ${f.severity}">${frame ? `<img src="${escape(frame.file)}" alt="${escape(f.picture)}" loading="lazy">` : ''}<div><b>${escape(f.severity)} · ${escape(f.kind)}</b> · ${escape(f.island)} page ${f.page} · ${escape(f.picture)}${frame ? ` (${escape(frame.state)})` : ''}<p>${escape(f.detail)}</p><p><i>Fix:</i> ${escape(f.fix)}</p></div></div>`;
    })
    .join('');
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${escape(draft.brief.title)} · Visual review</title>
  <style>body{margin:auto;padding:2rem 1rem 4rem;max-width:72rem;color:#143642;background:#f6f6f1;font:16px/1.5 system-ui;overflow-wrap:anywhere}
  h1{font:700 2.2rem/1.15 Georgia;margin:.5rem 0}header{background:#093444;color:#fff;padding:1.4rem;border-radius:1rem}header small{color:#ffe1a4}
  table{border-collapse:collapse;width:100%;background:white;margin:.5rem 0}th,td{border:1px solid #ccdcd9;padding:.35rem .55rem;text-align:left;vertical-align:top}
  .warn{background:#fff3dc;border:1px solid #d7a13b;border-radius:.5rem;padding:.5rem .8rem}tr.flag td:first-child{border-left:6px solid #b3541e}.finding{display:grid;grid-template-columns:minmax(0,22rem) 1fr;gap:1rem;background:white;border:1px solid #ccdcd9;border-left:6px solid #ccdcd9;border-radius:.6rem;padding:.6rem;margin:.6rem 0}
  .finding.high{border-left-color:#b3541e}.finding.medium{border-left-color:#d7a13b}.finding img{width:100%;border-radius:.4rem}
  .added{background:white;border:1px solid #ccdcd9;border-left:6px solid #b3541e;border-radius:.6rem;padding:.2rem 1rem 1rem;margin:1rem 0}.added.kept{border-left-color:#2f7d5b}
  .strip{display:grid;grid-template-columns:repeat(auto-fill,minmax(16rem,1fr));gap:.6rem}.strip img{width:100%;border-radius:.4rem}.strip figcaption{font-size:.8rem}figure{margin:0}
  @media(max-width:48rem){.finding{grid-template-columns:1fr}}</style>
  <header><small>VISUAL REVIEW · INSTRUCTOR ONLY</small><h1>${escape(draft.brief.title)}</h1>
  <p>${frames.length} pictures from ${new Set(frames.map((f) => `${f.lesson}/${f.section}`)).size} pages. ${findings.length} picture problems. Author ${escape(models.author)}. ${usage.total.toLocaleString('en-US')} tokens.</p></header>
  ${
    cells.length
      ? `<h2>Learners with and without the pictures</h2><p>The share of new problems and Trials solved by fresh learners who saw no lessons, the lesson text only, or the text and the pictures. Pictures include each interactive model at its start and after its button was pressed, and each step of a 3D lesson.</p>
  <table><tr><th>Learners</th><th>No lessons</th><th>Text only</th><th>Text and pictures</th></tr>${summary}</table>${
    ceiling.length
      ? `<p class="warn"><b>Ceiling:</b> ${escape(ceiling.join(' and '))} learners solve ${pct(CEILING)} or more with no lessons. They already know this subject, so their differences show little about the pictures. Rely on the audit.</p>`
      : ''
  }`
      : ''
  }
  <h2>Objectives</h2><p>Flagged objectives first. "Need" is the author model's judgement of whether a beginner needs a visual to learn the objective, and whether the visuals on its teaching page serve it. A difference smaller than ${pct(CLEAR)} between the text and the pictures is within the noise.</p>
  <table><tr><th>Page</th><th>Objective</th><th>Visuals</th><th>Need</th><th>No lessons</th><th>Text</th><th>Pictures</th><th>Flags</th><th>Why and suggestion</th></tr>${objectives}</table>
  <h2>Picture problems</h2>${problems || '<p>None found.</p>'}
  ${added.length ? addedSection(added) : ''}
  <p><small>AI learners read pictures; they don't press buttons, drag or listen. A gain from pictures shows that a picture carries information that the text does not; it doesn't show that students learn from it. Only real students can show that.</small></p>`;
}
