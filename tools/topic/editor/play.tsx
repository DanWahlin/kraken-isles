import { useState } from 'react';
import type { Draft } from '../topic';
import { checkPoint, checkpoint, previewLink, starts, type Point, type Start } from '../preview-link';
import { Modal, Select } from './controls';
import { downloadFile, port, stationFor, type State } from './model';
import { api, describe, downloadPackage, type Workspace } from './workspace';

let activePreview: { tab: Window; point: Point; origin: string; project: string } | undefined;
async function previewUrl(draft: Draft, point: Point) {
  checkPoint(draft, point);
  const result = await api<{ url: string; mount: string }>('live', {
    draft,
    island: point.at === 'beginning' ? undefined : point.island,
  });
  return previewLink(result, point, location.origin, !navigator.gpu);
}
function nextPoint(draft: Draft, point: Point): Point | null {
  const i = draft.lessons.findIndex((l) => l.island === point.island);
  const lesson = draft.lessons[i];
  if (!lesson) return null;
  const [kind, n] = point.at.split(':');
  if (kind === 'beginning') return { island: draft.lessons[0].island, at: 'arrival' };
  if (kind === 'arrival') return { ...point, at: 'talk:0' };
  if (kind === 'talk') return { ...point, at: `practice:${n}` };
  if (kind === 'page' && lesson.sections[Number(n) + 1]) return { ...point, at: `page:${Number(n) + 1}` };
  if (kind === 'page' || kind === 'explorer') return { ...point, at: 'practice:0' };
  if (lesson.tasks[Number(n) + 1]) return { ...point, at: `${kind}:${Number(n) + 1}` };
  if (kind === 'practice') return { ...point, at: 'trial' };
  const next = draft.lessons[i + 1];
  return next ? { island: next.island, at: 'arrival' } : null;
}
export function previewControls(store: Workspace) {
  async function receive(event: MessageEvent) {
    const active = activePreview;
    if (
      !active ||
      event.source !== active.tab ||
      event.origin !== active.origin ||
      !['next', 'reload'].includes(event.data)
    )
      return;
    try {
      const draft = store.doc?.draft;
      if (
        !draft ||
        store.state?.id !== active.project ||
        JSON.stringify(draft.brief) !== JSON.stringify(store.doc?.brief)
      )
        throw new Error('Reopen the current lessons in Studio.');
      const point = event.data === 'next' ? nextPoint(draft, active.point) : active.point;
      if (!point) throw new Error('No next activity. Return to Studio to choose another starting point.');
      const url = await previewUrl(draft, point);
      active.point = point;
      active.tab.postMessage({ url }, active.origin);
      active.origin = new URL(url).origin;
    } catch (e) {
      active.tab.postMessage({ error: describe(e) }, active.origin);
    }
  }
  window.addEventListener('message', receive);
  return () => window.removeEventListener('message', receive);
}

// Open on the original click, before the asynchronous build, so popup blockers allow the game.
export async function launch(prepare: () => Promise<string>, point?: Point) {
  const tab = window.open('about:blank', '_blank');
  if (!tab) throw new Error('Allow pop-ups for Course Studio, then try again.');
  if (!point) tab.opener = null;
  tab.document.title = 'Course Studio';
  tab.document.body.style.cssText =
    'background:#091c2a;color:#fff5df;font:20px system-ui;display:grid;place-items:center;min-height:90vh';
  tab.document.body.textContent = 'Preparing the game preview…';
  try {
    const url = await prepare();
    if (point)
      activePreview = {
        tab,
        point,
        origin: new URL(url).origin,
        project: new URLSearchParams(location.search).get('project') ?? 'home',
      };
    if (!tab.closed) tab.location.replace(url);
  } catch (error) {
    tab.close();
    throw error;
  }
}

export function PlayDraft({
  draft,
  index,
  goal = 0,
  initial = 'arrival',
  page = 0,
}: {
  draft: Draft;
  index: number;
  goal?: number;
  initial?: Start;
  page?: number;
}) {
  const [open, show] = useState(false);
  const [island, pick] = useState(index);
  const [start, choose] = useState<Start>(initial);
  const [task, select] = useState(goal);
  const [section, read] = useState(page);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const stop = draft.brief.route[island];
  const lesson = draft.lessons[island];
  if (!studio || !stop || !lesson) return null;
  const at = checkpoint(start, start === 'page' || start === 'explorer' ? section : task);
  async function play(point: Point = { island: stop.island, at }) {
    wait(true);
    fail('');
    try {
      await launch(() => previewUrl(draft, point), point);
      show(false);
    } catch (e) {
      fail(describe(e));
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <div className="row preview-actions">
        {initial !== 'arrival' && initial !== 'beginning' && (
          <button
            disabled={busy}
            onClick={() =>
              void play({
                island: draft.lessons[index].island,
                at: checkpoint(initial, initial === 'page' ? page : goal),
              })
            }
          >
            {initial === 'page' ? 'Play this page' : 'Play this activity'} ↗
          </button>
        )}
        <button
          className="quiet"
          disabled={busy}
          onClick={() => void play({ island: draft.lessons[index].island, at: 'arrival' })}
        >
          Play this island ↗
        </button>
        <button
          className="quiet"
          disabled={busy}
          onClick={() => void play({ island: draft.lessons[0].island, at: 'beginning' })}
        >
          From beginning ↗
        </button>
        <button
          className="text"
          disabled={busy}
          onClick={() => {
            pick(index);
            select(goal);
            read(page);
            choose(initial);
            fail('');
            show(true);
          }}
        >
          Choose another location
        </button>
      </div>
      {!open && error && (
        <p role="alert" className="problem">
          {error}
        </p>
      )}
      <p className="note">
        Game previews use captions and separate progress. Use Reload edits in the preview to try changes.
      </p>
      {open && (
        <Modal title="Play in game" close={() => show(false)}>
          <p className="note">
            Try the latest edits in the game with captions. No voice credits or release build needed. Your
            regular voyage stays separate.
          </p>
          <Select
            label="Start at"
            value={start}
            options={Object.entries(starts)
              .filter(
                ([k]) => k !== 'explorer' || draft.lessons.some((l) => l.sections.some((s) => s.explorer)),
              )
              .map(([k, v]) => [k as Start, v])}
            change={(v) => {
              if (v === 'explorer') {
                const i = lesson.sections.some((s) => s.explorer)
                  ? island
                  : draft.lessons.findIndex((l) => l.sections.some((s) => s.explorer));
                pick(i);
                read(draft.lessons[i].sections.findIndex((s) => s.explorer));
                select(0);
              }
              choose(v);
            }}
          />
          {start !== 'beginning' && (
            <Select
              label="Preview island"
              value={String(island)}
              options={draft.lessons
                .map(
                  (l, i) => [String(i), `${i + 1}. ${port(l.island).name} · ${l.title}`] as [string, string],
                )
                .filter((_, i) => start !== 'explorer' || draft.lessons[i].sections.some((s) => s.explorer))}
              change={(v) => {
                pick(Number(v));
                select(0);
                read(
                  start === 'explorer' ? draft.lessons[Number(v)].sections.findIndex((s) => s.explorer) : 0,
                );
              }}
            />
          )}
          {(start === 'page' || start === 'explorer') && (
            <Select
              label="Preview page"
              value={String(section)}
              options={lesson.sections
                .map((s, i): [string, string] => [String(i), `${i + 1}. ${s.title}`])
                .filter((_, i) => start !== 'explorer' || lesson.sections[i].explorer)}
              change={(v) => read(Number(v))}
            />
          )}
          {(start === 'practice' || start === 'talk' || start === 'question') && (
            <Select
              label="Activity"
              value={String(task)}
              options={stop.goals.map((g, i) => {
                const station = start === 'practice' && g.puzzle ? stationFor(stop, g) : null;
                return [String(i), `${i + 1}. ${station ? `Puzzle: ${station.label}` : g.objective}`];
              })}
              change={(v) => select(Number(v))}
            />
          )}
          {start === 'practice' && stop.goals[task]?.puzzle && (
            <p className="note">{stop.goals[task].objective}</p>
          )}
          <p className="note">
            Play again to see new edits. Only one preview runs at a time. If other lessons are incomplete, you
            can still try a finished island.
          </p>
          {error && (
            <p role="alert" className="problem">
              {error}
            </p>
          )}
          <button disabled={busy} onClick={() => void play()}>
            {busy ? 'Preparing…' : 'Open game preview ↗'}
          </button>
        </Modal>
      )}
    </>
  );
}

export async function playBuild(name: string, project: string) {
  await launch(async () => {
    const { url } = await api<{ url: string }>('preview', { name }, 'POST', project);
    return `${url}?package=/__lesson/`;
  });
}

export function BuildActions({
  state,
  current,
  busy,
  run,
  refresh,
}: {
  state: State;
  current: boolean;
  busy: boolean;
  run: (action: () => Promise<void>) => void;
  refresh: () => Promise<void>;
}) {
  return (
    <>
      {state.builds.length > 0 && (
        <>
          <h3>Playable versions</h3>
          <p className="note">
            The player ZIP excludes your teaching notes and editable project. It includes recorded voices and
            the data used to check answers offline. In the game, choose Add a course or Change course, then
            Import course ZIP.
          </p>
        </>
      )}
      {state.builds.map((build) => {
        const { name } = build;
        const active = state.preview?.name === name ? state.preview.url : null;
        return (
          <div key={name} className="row build">
            <span className="grow">
              {build.title} · v{build.version} · {build.audio}
              <small>
                {new Date(build.created).toLocaleString()}{' '}
                {current && state.package && name.startsWith(state.package)
                  ? '· Current'
                  : current && build.titleOnly
                    ? '· Only the title changed'
                    : '· Earlier build'}
              </small>
            </span>
            <button
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await playBuild(name, state.id);
                  await refresh();
                })
              }
            >
              Play course ↗
            </button>
            <button
              className="quiet"
              disabled={busy}
              onClick={() => run(async () => downloadFile(await downloadPackage(name), `${name}.zip`))}
            >
              Download course pack (ZIP)
            </button>
            <button
              className="quiet"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  await api('folder', { name });
                })
              }
            >
              Open package folder
            </button>
            {active && (
              <a target="_blank" rel="noopener" href={active}>
                Course list
              </a>
            )}
          </div>
        );
      })}
    </>
  );
}
