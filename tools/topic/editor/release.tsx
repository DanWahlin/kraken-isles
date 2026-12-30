import { useState } from 'react';
import type { Draft } from '../topic';
import { buildName, supportsKokoro, type AudioMode, type ScriptInfo } from '../voices';
import { Scene } from './controls';
import { port, type State } from './model';
import { Issues } from './navigation';
import { VoicePanel } from './speech';
import { api, type Workspace } from './workspace';

type Run = (task: () => Promise<void>) => void;

/** The parent keys this form to the exact draft, audio choice and voice settings. */
function Approval({
  draft,
  revision,
  speech,
  settings,
  hasScript,
  busy,
  build,
}: {
  draft: Draft;
  revision: string;
  speech: AudioMode;
  settings: State['speech'];
  hasScript: boolean;
  busy: boolean;
  build: (task: () => Promise<void>) => void;
}) {
  const [approved, approve] = useState(false);
  const [paid, confirm] = useState(false);
  const premium = speech === 'elevenlabs';
  const canPay = settings.configured && hasScript;
  const supported = speech !== 'kokoro' || supportsKokoro(draft.brief.language);
  return (
    <>
      <label className="check">
        <input type="checkbox" checked={approved} onChange={(e) => approve(e.target.checked)} />I reviewed the
        lessons and confirm the copyright and license: {draft.brief.copyright} · {draft.brief.license}.
      </label>
      {premium && (
        <label className="check">
          <input
            type="checkbox"
            disabled={!canPay}
            checked={paid}
            onChange={(e) => confirm(e.target.checked)}
          />
          I authorize sending these spoken lines to ElevenLabs and using paid credits for this build.
        </label>
      )}
      <p className="note">Building saves a playable copy locally. It does not publish the course.</p>
      <button
        disabled={!approved || busy || !supported || (premium && (!canPay || !paid))}
        onClick={() =>
          build(async () => {
            confirm(false);
            await api('build', {
              approve: revision,
              speech,
              ...(premium ? { confirmPaid: paid, speechVersion: settings.version } : {}),
            });
            approve(false);
          })
        }
      >
        Build course
      </button>
    </>
  );
}

export function Release({
  store,
  state,
  draft,
  busy,
  run,
  review,
  fix,
  configure,
  problem,
}: {
  store: Workspace;
  state: State;
  draft: Draft;
  busy: boolean;
  run: Run;
  review: (island: number) => void;
  fix: (issue: State['issues'][number]) => void;
  configure: () => void;
  problem: string;
}) {
  const [speech, record] = useState<AudioMode>('captions');
  const [script, setScript] = useState<ScriptInfo | null>(null);
  const { job, revision, reviewed } = state;
  const { brief, lessons } = draft;
  const tasks = lessons.reduce((n, l) => n + l.tasks.length, 0);
  const minutes = lessons.reduce((n, l) => n + l.minutes, 0);
  const unreviewed = lessons.findIndex((l) => !reviewed.includes(l.island));
  const ready = !!revision && !store.dirty;
  const info = script?.revision === revision ? script : null;
  return (
    <>
      <h3>Release checklist</h3>
      <div className="checklist">
        <span>
          {lessons.length} islands · {minutes} min · v{brief.version}
        </span>
        <span>
          {tasks} objectives · {brief.route.flatMap((s) => s.goals).filter((g) => g.puzzle).length} puzzles
        </span>
        <span>
          {tasks} practice + {tasks} Trial questions
        </span>
        <span>
          {ready
            ? '✓ Answer keys and lesson structure checked'
            : store.dirty
              ? 'Checking edits…'
              : 'Needs attention'}
        </span>
        <span>{info && `${info.lines.length} spoken lines`}</span>
        <span>
          {reviewed.length} of {lessons.length} islands reviewed
        </span>
      </div>
      {!store.dirty && <Issues draft={draft} issues={state.issues} fix={fix} />}
      {ready && unreviewed >= 0 && (
        <button className="text" onClick={() => review(unreviewed)}>
          Review next island →
        </button>
      )}
      {revision && (
        <VoicePanel
          lastBuild={job?.kind === 'build' && !job.running ? job.started : 0}
          configure={configure}
          info={info}
          ready={setScript}
          draft={draft}
          revision={revision}
          configured={state.speech.configured}
          mode={speech}
          select={record}
          change={(voices) =>
            store.edit((d) => {
              d.draft!.voices = voices;
            })
          }
        />
      )}
      {!ready || !state.package ? (
        <p className="problem">{problem}</p>
      ) : (
        <>
          <details>
            <summary>Review lessons by island</summary>
            {lessons.map((l, i) => (
              <button className="routeSummary" key={l.island} onClick={() => review(i)}>
                <Scene id={l.island} />
                <span>
                  {l.title}
                  <small>
                    {port(l.island).name} · {l.minutes} min
                  </small>
                </span>
                <span className="push">{reviewed.includes(l.island) ? '✓ Reviewed' : 'Review'}</span>
              </button>
            ))}
          </details>
          {state.packages.includes(buildName(state.package, speech)) ? (
            <p className="good" role="status">
              ✓ Your course is ready. Play it or download the player ZIP below.
            </p>
          ) : (
            <Approval
              key={`${revision}:${speech}:${state.speech.version}`}
              draft={draft}
              revision={revision}
              speech={speech}
              settings={state.speech}
              hasScript={!!info}
              busy={busy || !!job?.running}
              build={(task) =>
                run(async () => {
                  await task();
                  await store.refresh();
                })
              }
            />
          )}
        </>
      )}
    </>
  );
}
