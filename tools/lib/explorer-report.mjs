import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import sharp from 'sharp';
import { clock, KIND_TITLE } from './explorer-trail.mjs';
import { ISLAND_IDS } from './islands.mjs';

const read = (path) => readFileSync(path, 'utf8');
const esc = (s) => String(s).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const number = (n) => n.toLocaleString('en-US');
const sum = (items, value) => items.reduce((total, item) => total + value(item), 0);
const rate = 0.042; // Microsoft Decision, Global Standard, USD per million input tokens.
function cost(tokens) {
  if (tokens === null) return 'Unknown';
  const cents = (tokens * rate) / 10000;
  return cents > 0 && cents < 0.005 ? '&lt;0.01¢' : `${cents.toFixed(2)}¢`;
}

function loadRun(dir) {
  const { run, decision, tasks, episodes, pageErrors } = JSON.parse(read(join(dir, 'report.json')));
  if (
    !run?.island ||
    !Array.isArray(tasks) ||
    !Array.isArray(episodes) ||
    !Array.isArray(pageErrors) ||
    !Number.isInteger(decision?.calls) ||
    !Number.isInteger(decision.failures)
  )
    throw new Error(`Not an explorer report: ${dir}`);
  const required = tasks.filter((t) => !t.optional);
  const seen = new Set();
  let marker = 0;
  let hints = 0;
  let recoveries = 0;
  let last;
  for (const line of read(join(dir, 'trail.jsonl')).split('\n')) {
    if (!line.trim()) continue;
    last = JSON.parse(line);
    if (last.task) seen.add(last.task);
    if (last.choice === 'ask_wingman' || (last.choice.startsWith('press_') && /Ask Wingman/.test(last.does)))
      hints++;
    if (last.choice === 'interact' && /Unstuck:/.test(last.prompt)) recoveries++;
    if (last.source === 'model' && ['go_to_marker', 'run_to_marker'].includes(last.choice)) marker++;
  }
  const done = required.filter((t) => t.done).length;
  const started = required.filter((t) => !t.done && (seen.has(t.id) || t.seconds > 0));
  const screen = last?.panel || last?.target || last?.line || last?.context;
  return {
    dir,
    run,
    decision,
    required,
    episodes,
    errors: pageErrors.length,
    marker,
    hints,
    recoveries,
    done,
    started,
    screen,
  };
}

function study(root) {
  const dirs = existsSync(join(root, 'report.json'))
    ? [root]
    : readdirSync(root, { withFileTypes: true })
        .filter((d) => d.isDirectory() && existsSync(join(root, d.name, 'report.json')))
        .map((d) => join(root, d.name))
        .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
  if (!dirs.length) throw new Error(`No explorer runs in ${root}`);
  const runs = dirs.map(loadRun);
  const groups = new Map();
  for (const r of runs) {
    const id = r.run.island;
    if (!groups.has(id)) groups.set(id, []);
    groups.get(id).push(r);
  }
  const tasks = runs.flatMap((r) => r.required);
  const unique = (list) => new Set(list.map((t) => t.id)).size;
  const done = tasks.filter((t) => t.done);
  const started = sum(runs, (r) => r.started.length);
  const events = runs.flatMap((r) => r.episodes);
  const tokens = runs.every((r) => Number.isSafeInteger(r.decision.inputTokens))
    ? sum(runs, (r) => r.decision.inputTokens)
    : null;
  return {
    runs,
    groups,
    tokens,
    started,
    total: tasks.length,
    done: done.length,
    distinct: unique(tasks),
    passed: unique(done),
    unreached: tasks.length - started - done.length,
    calls: sum(runs, (r) => r.decision.calls),
    marker: sum(runs, (r) => r.marker),
    hints: sum(runs, (r) => r.hints),
    recoveries: sum(runs, (r) => r.recoveries),
    hidden: events.filter((e) => e.kind === 'button-off-screen').length,
    seconds: sum(runs, (r) => r.run.seconds),
    flags: events.length,
    walls: events.filter((e) => e.kind === 'wall').length,
    errors: sum(runs, (r) => r.errors),
    failures: sum(runs, (r) => r.decision.failures),
  };
}

// A missing final frame is possible when Chrome closes before a run ends.
async function picture(path, label) {
  const data = await sharp(path)
    .resize({ width: 1440, withoutEnlargement: true })
    .webp({ quality: 83 })
    .toBuffer();
  return `<figure><button type="button" aria-label="Enlarge screenshot"><img loading="lazy" alt="${esc(label).replaceAll('"', '&quot;')}" src="data:image/webp;base64,${data.toString('base64')}"></button><figcaption>${esc(label)}</figcaption></figure>`;
}

async function highlights(file) {
  if (!file) return '';
  const { notes, pairs } = JSON.parse(read(file));
  let html = `<section><h2>What changed</h2><p>${esc(notes)}</p>`;
  for (const { title, caption, before, after } of pairs) {
    html += `<article><h3>${esc(title)}</h3><p>${esc(caption)}</p><div class="pair">`;
    for (const shot of [before, after]) html += await picture(resolve(dirname(file), shot.file), shot.label);
    html += '</div></article>';
  }
  return html + '</section>';
}

const score = (r) => (r.required.length ? `${r.done}/${r.required.length}` : 'No tasks recorded');
const stop = (r) =>
  r.started.map((t) => t.title).join(', ') ||
  (r.required.length && r.done === r.required.length ? 'Finished' : 'No active task recorded');

async function attempt(r, label) {
  const end = join(r.dir, 'stills/end.png');
  const flags = r.episodes
    .map((e) => `<li><b>${clock(e.from)} · ${esc(KIND_TITLE[e.kind] ?? e.kind)}</b> ${esc(e.why)}</li>`)
    .join('');
  return `<article>
    <h3>${label} · ${score(r)}</h3>
    <p>${esc(r.run.outcome)} · ${clock(r.run.seconds)} · ${number(r.decision.calls)} calls · ${cost(r.decision.inputTokens ?? null)}</p>
    ${r.run.mode === 'completion' ? `<p>Wingman requests: ${r.hints} · Unstuck: ${r.recoveries}</p>` : ''}
    ${existsSync(end) ? await picture(end, `Final view: ${r.screen ?? stop(r)}`) : '<p>No final screenshot recorded.</p>'}
    <ol class="tasks">${r.required
      .map(
        (t) =>
          `<li><span>${esc(t.title)}</span><b>${t.done ? 'Done' : r.started.includes(t) ? 'Unfinished' : 'Not reached'}</b></li>`,
      )
      .join('')}</ol>
    ${flags ? `<details><summary>${r.episodes.length} flagged moments</summary><ul>${flags}</ul></details>` : ''}
  </article>`;
}

async function islands(current, before) {
  const ids = [...current.groups.keys()].sort((a, b) => ISLAND_IDS.indexOf(a) - ISLAND_IDS.indexOf(b));
  const scores = (runs) => runs.map(score).join(' · ');
  let html = `<section><h2>Island results</h2><p>Select an island to see the tasks, final screenshots and flagged moments for each run.</p>
    <div class="head row"><span>Island</span>${before ? '<span>Before</span>' : ''}<span>${before ? 'After' : 'Completed'}</span><span>Where the runs stopped</span></div>`;
  for (const id of ids) {
    const runs = current.groups.get(id);
    const prior = before?.groups.get(id);
    const stops = [...new Set(runs.map(stop))].join(' / ');
    html += `<details class="island"><summary class="row"><strong>${esc(runs[0].run.islandName)}</strong>
      ${prior ? `<span><small>Before </small>${scores(prior)}</span>` : ''}
      <b><small>${prior ? 'After' : 'Completed'} </small>${scores(runs)}</b><span>${esc(stops)}</span></summary><div class="pair">`;
    for (const [i, r] of runs.entries()) {
      if (prior) html += await attempt(prior[i], `Before · Run ${i + 1}`);
      html += await attempt(r, `${prior ? 'After · ' : ''}Run ${i + 1}`);
    }
    html += '</div></details>';
  }
  return html + '</section>';
}

export async function writeExplorerReport(root, baseline, notes) {
  const current = study(root);
  const before = baseline && study(baseline);
  const signature = (s) =>
    s.runs
      .map(({ run, required }) =>
        JSON.stringify([
          run.island,
          run.mode,
          run.minutes,
          run.maxDecisions,
          run.stallSeconds,
          required.map((t) => t.id),
        ]),
      )
      .sort()
      .join('\n');
  if (before && signature(before) !== signature(current))
    throw new Error('Compare the same islands, run counts, modes, limits and required tasks.');
  const compare = (value) => `${before ? `${value(before)} <i>→</i> ` : ''}${value(current)}`;
  const metric = (label, value) => `<div><dt>${label}</dt><dd>${compare(value)}</dd></div>`;
  const { runs, groups, total, done, started, unreached, passed, distinct } = current;
  const limits = [
    ...new Set(
      runs.map(
        ({ run }) =>
          `${run.mode} · ${run.minutes} min${run.maxDecisions ? ` or ${run.maxDecisions} decisions` : ''}${run.stallSeconds ? ` or ${run.stallSeconds} s without progress` : ''}`,
      ),
    ),
  ];
  const outcomes = [...new Set(runs.map((r) => r.run.outcome))].map((s) => {
    const count = runs.filter((r) => r.run.outcome === s).length;
    if (s === 'study model-call limit') return `${count} reached the decision limit`;
    if (s === 'time ran out') return `${count} reached the time limit`;
    return `${count} × ${esc(s)}`;
  });
  const html = `<header><div class="wrap"><div class="brand">Kraken Isles <span>/</span> Microsoft Decision</div>
    <h1>${before ? 'Playtest comparison' : 'Playtest report'}</h1>
    <p>${groups.size} ${groups.size === 1 ? 'island' : 'islands'} · ${runs.length} ${runs.length === 1 ? 'run' : 'runs'}${before ? ' per study · Before → After' : ''}</p>
    </div></header>
    <main class="wrap ${before ? 'comparison' : ''}">
    <dl>${metric(`Completed / ${total} attempts`, (s) => number(s.done))}
      ${metric('Model calls', (s) => number(s.calls))}
      ${metric('Calls to follow a marker', (s) => number(s.marker))}
      ${metric('Off-screen quiz actions', (s) => number(s.hidden))}
      ${metric('Est. cost · USD', (s) => cost(s.tokens))}</dl>
    <section><h2>${before ? 'After the changes' : 'Required tasks'}</h2>
    <p>${total ? `The explorer completed <b>${passed} of ${distinct} distinct tasks</b> at least once. Each run counts separately below. Optional tasks are excluded.` : 'No required tasks were recorded.'}</p>
    <div class="bar" aria-hidden="true">${[done, started, unreached].map((n) => `<span style="flex:${n}"></span>`).join('')}</div>
    <div class="legend"><span>${done} completed</span><span>${started} started but unfinished</span><span>${unreached} not reached</span></div>
    <p>Run outcomes: ${outcomes.join(' · ')}.</p></section>
    ${runs.some((r) => r.run.mode === 'completion') ? `<p><b>Assisted completion.</b> Wingman requests: ${compare((s) => s.hints)} · Unstuck: ${compare((s) => s.recoveries)}. Wingman can move a crate or sail to a buoy. The explorer uses visible feedback and plans tile rotations locally. This is not the six-minute benchmark.</p>` : ''}
    ${await islands(current, before)}
    ${await highlights(notes)}
    <section><h2>How to read the results</h2>
    <p>${esc(limits.join(' / '))} per run. The explorer uses text and controls, not the game image. A flag is a reason to inspect a run, not proof of a game defect. These runs do not measure human learning.</p>
    <p>Play time (min:sec): ${compare((s) => clock(s.seconds))} · Flags: ${compare((s) => s.flags)} · Wall incidents: ${compare((s) => s.walls)} · Page errors: ${compare((s) => s.errors)} · Failed calls: ${compare((s) => s.failures)}</p>
    <p>Recorded input tokens: ${compare((s) => (s.tokens === null ? 'Unknown' : number(s.tokens)))}.
    Estimated at <a href="https://commandline.microsoft.com/microsoft-decision-model-ga/">Microsoft Decision Global Standard prices</a> ($${rate} per million input tokens, free output). This is not an invoice.</p>
    </section></main>`;
  const template = read(new URL('./explorer-report.html', import.meta.url));
  const path = join(root, 'report.html');
  writeFileSync(
    path,
    template.replace('<!-- report -->', () => html),
  );
  return path;
}
