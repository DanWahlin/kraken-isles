import type { assessment } from './assessment';

type Report = ReturnType<ReturnType<typeof assessment>['score']>;
const escape = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');

/** A portable instructor copy. No scripts, remote assets or student identifiers. */
export function instructorReport(report: Report): string {
  const { totals, results } = report;
  const mark = (ok: boolean) => (ok ? 'Correct' : 'Review');
  const items = results.map((r) => {
    const review = report.review.includes(r.objective);
    return `<details ${review ? 'open' : ''}>
      <summary>${escape(r.id)}. ${escape(r.island)} / ${escape(r.objective)} <span>${review ? 'Review' : 'Both correct'}</span></summary>
      <h3>Trial · ${mark(r.trial)}</h3><p>${escape(r.trialPrompt)}</p>
      <p>Response: <b>${escape(r.response?.trial ?? 'Missing')}</b></p>
      <h3>New problem · ${mark(r.transfer)}</h3><p>${escape(r.transferPrompt)}</p>
      <p>Response: <b>${escape(r.response?.transfer ?? 'Missing')}</b> · Expected: <b>${escape(r.expected)}</b></p>
      <p>Method: ${escape(r.method)} · <a href="${escape(report.references[r.reference])}">Reference</a></p>
      <h3>Support reported by learner · ${escape(r.response?.support ?? 'Missing')}</h3>
      <p>${escape(r.response?.reasoning ?? 'No explanation submitted.')}</p>
    </details>`;
  });
  return `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>${escape(report.course)} · Instructor review</title>
    <style>
    body{margin:auto;padding:2rem 1rem 4rem;max-width:52rem;color:#143642;background:#f6f6f1;font:16px/1.5 system-ui;overflow-wrap:anywhere}
    h1{font:700 clamp(1.8rem,5vw,2.6rem)/1.15 Georgia;margin:.5rem 0}h2{font-size:1.25rem}h3{font-size:1rem;margin-bottom:0}
    p{margin:.35rem 0 1rem}header{background:#093444;color:#fff;padding:1.4rem;border-radius:1rem}
    small,header b{color:#ffe1a4}header p{margin-bottom:0}a{color:#085a74}
    details{background:white;border:1px solid #ccdcd9;border-radius:.5rem;margin:.55rem 0;padding:0 1rem}
    summary{cursor:pointer;padding:.85rem 0;font-weight:650}summary span{float:right;color:#12634f}
    details[open]{border-color:#b58231}details[open] summary{border-bottom:1px solid #eadcc4}
    @media(max-width:36rem){summary span{float:none;display:block}}
    </style>
    <header><small>INSTRUCTOR REVIEW · BENCHMARK ${report.version}</small><h1>${escape(report.course)}</h1>
    <p><b>${totals.submitted}/${totals.expected}</b> submitted · <b>${totals.trialCorrect}/${totals.expected}</b> Trials correct · <b>${totals.transferCorrect}/${totals.expected}</b> new problems correct</p></header>
    <h2>What to review</h2><p>${escape(report.interpretation)}</p>
    ${report.warnings.map((w) => `<p><b>Possible overlap:</b> ${escape(w)}</p>`).join('')}
    <h2>${report.review.length} of ${totals.expected} objectives need review</h2>
    <p>Expand an objective to compare the two questions, the response and the reference method.</p>
    ${items.join('\n')}
    <p>Assessment ${escape(report.assessment)} · Instructor only. Includes answers.</p></html>`;
}
