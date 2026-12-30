import { useEffect, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import type { Brief, Draft, DraftIssue } from '../topic';
import { steps, stepNames, resume, first, focusIssue, Issues, type Step, type Position } from './navigation';
import { Advanced, Library, Overview, Proposal, Settings } from './course';
import { Field, Modal, Scene, Select, Working } from './controls';
import { Islands, type ChangePlan } from './islands';
import { Preview, Review } from './review';
import { download, goalProblem, manualDraft, overviewErrors, port, type State } from './model';
import {
  api,
  createProject,
  describe,
  preferences,
  speechPreference,
  loadState,
  Workspace,
  type Connection,
} from './workspace';
import { titledCourse } from '../document';
import { Release } from './release';
import { BuildActions, previewControls } from './play';
import { AgentPrompt, AgentReview } from './agent';

type Dialog =
  | 'agent'
  | 'settings'
  | 'voices'
  | 'history'
  | 'data'
  | 'preview'
  | 'manual'
  | 'generate'
  | 'more'
  | 'assist'
  | 'copy';
type Suggestion = { brief?: Brief; draft?: Draft; replacement?: Draft; feedback?: string; base?: string };
function App({ store, warning }: { store: Workspace; warning: string }) {
  useSyncExternalStore(store.subscribe, store.snapshot);
  const state = store.state;
  const doc = store.doc;
  const b = doc?.brief;
  const draft = doc?.draft;
  const offline = !studio;
  const positionKey = `kraken-isles.studio.position.${state?.scope}.${state?.id}`;
  const [saved] = useState(() => {
    if (offline) return null;
    const query = new URLSearchParams(location.search);
    const island = draft?.lessons.findIndex((l) => l.island === query.get('island')) ?? -1;
    const page = Number(query.get('page')) - 1;
    if (draft?.lessons[island]?.sections[page]) return { ...first, step: 'Review' as const, island, page };
    return resume(positionKey);
  });
  const [step, setStep] = useState<Step>(
    offline || location.pathname === '/review'
      ? 'Review'
      : (steps.find((s) => `#${s}` === location.hash) ?? saved?.step ?? 'Course'),
  );
  const [island, choose] = useState(saved?.island ?? 0);
  const [position, locate] = useState<Position>(saved ?? first);
  const index = Math.min(island, Math.max(0, (b?.route.length ?? 1) - 1));
  const [dialog, open] = useState<Dialog | null>(null);
  const [notice, report] = useState(warning);
  const [busy, setBusy] = useState(false);
  const [waiting, setWaiting] = useState('');
  const [validate, check] = useState(false);
  const [proposal, suggest] = useState<Suggestion | null>(null);
  const [assistant, ask] = useState({ action: '', goal: 0, part: 'practice' });
  const [single, only] = useState(false);
  const [provider, setProvider] = useState(state?.ai ? 'endpoint' : 'cli');
  const [copyTitle, nameCopy] = useState('');
  const [ignored, ignore] = useState(0);
  const showLibrary = !offline && !b;
  useEffect(() => {
    if (showLibrary || offline) return;
    try {
      localStorage.setItem(positionKey, JSON.stringify({ ...position, step, island: index }));
    } catch (error) {
      console.warn('Could not save the editing position.', error);
    }
  }, [position, positionKey, step, index, showLibrary, offline]);
  const stale = !!draft && (store.dirty ? JSON.stringify(draft.brief) !== JSON.stringify(b) : !!state?.stale);
  const pending = state?.job?.running;
  const dirty = store.dirty;
  const job = state?.job;
  const generated =
    job?.proposal && job.base === state?.stamp && !dirty && ignored !== job.started ? job.proposal : null;
  const service = state?.ai && provider === 'endpoint' ? state.ai : null;
  const errors = b ? Object.values(overviewErrors(b)) : [];
  const broken = b?.route.findIndex((s) => !s.goals.length || s.goals.some((g) => goalProblem(b, g))) ?? -1;
  const ready = b && !errors.length && b.route.length > 0 && broken === -1;
  const current = !!draft && !stale;
  const valid = current && !dirty && !state?.draftError;
  const issues = current && !dirty ? (state?.issues ?? []) : [];
  const reviewed = doc?.reviewed ?? [];
  const close = () => open(null);
  useEffect(() => previewControls(store), [store]);
  function run(task: () => Promise<void>, label = '') {
    if (busy) return;
    setBusy(true);
    setWaiting(label);
    report('');
    void task()
      .catch((e) => report(describe(e)))
      .finally(() => {
        setBusy(false);
        setWaiting('');
      });
  }
  useEffect(() => {
    const leave = (e: BeforeUnloadEvent) => {
      if (store.dirty) e.preventDefault();
    };
    const refresh = () => void store.refresh().catch((e) => report(describe(e)));
    window.addEventListener('beforeunload', leave);
    window.addEventListener('focus', refresh);
    const timer = offline
      ? undefined
      : setInterval(
          () => {
            if (document.hidden || store.dirty || store.saving) return;
            if (pending) return refresh();
            void api<{ agentVersion: number }>('agent-version')
              .then(({ agentVersion }) => {
                if (agentVersion !== store.state?.agentVersion) refresh();
              })
              .catch((e) => report(describe(e)));
          },
          pending ? 1800 : 3500,
        );
    return () => {
      clearInterval(timer);
      window.removeEventListener('beforeunload', leave);
      window.removeEventListener('focus', refresh);
    };
  }, [store, pending, offline]);
  function go(next: Step) {
    setStep(next);
    report('');
    check(false);
    close();
    if (studio) history.replaceState(null, '', `/?project=${state!.id}#${next}`);
    window.scrollTo(0, 0);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('main')?.focus({ preventScroll: true }));
  }
  function openLibrary() {
    run(async () => {
      if (await store.flush()) location.assign('/');
    });
  }
  function pick(i: number) {
    choose(i);
    locate(first);
    window.scrollTo(0, 0);
  }
  function fix(issue: DraftIssue) {
    if (state?.briefError) {
      go(errors.length ? 'Course' : 'Islands');
      check(true);
      return;
    }
    choose(issue.island);
    locate({ tab: issue.tab, goal: issue.goal ?? 0, page: issue.page ?? 0 });
    go('Review');
    focusIssue(issue);
  }
  const edit: ChangePlan = (fn) => {
    store.edit((d) => {
      fn(d.brief);
      if (!d.draft) return;
      const shape = (plan: Brief) =>
        plan.route.map((stop) => [
          stop.island,
          stop.goals.map((g) => [g.id, g.activity, g.site, g.puzzle?.mechanic, g.puzzle?.rule]),
        ]);
      if (JSON.stringify(shape(d.brief)) === JSON.stringify(shape(d.draft.brief)))
        d.draft.brief = structuredClone(d.brief);
    });
  };
  function write(next: Draft) {
    store.edit((d) => {
      d.draft = next;
      d.brief = structuredClone(next.brief);
    });
  }
  function next() {
    if (step === 'Course' && errors.length) {
      check(true);
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
      return;
    }
    if (step === 'Islands' && !ready) {
      if (errors.length) {
        go('Course');
        check(true);
      } else {
        if (b && broken >= 0) {
          pick(broken);
          const goal = Math.max(
            0,
            b.route[broken].goals.findIndex((g) => goalProblem(b, g)),
          );
          locate({ ...first, goal });
          requestAnimationFrame(() => {
            const field = document.querySelector<HTMLElement>('.objective .inside textarea');
            field?.focus();
            field?.scrollIntoView({ block: 'center' });
          });
        }
        report('Choose an island and complete each learning objective first.');
      }
      return;
    }
    run(async () => {
      if (!(await store.flush())) return;
      const issue = store.state?.issues[0];
      if (step === 'Review' && issue) return fix(issue);
      go(steps[steps.indexOf(step) + 1]);
    });
  }
  function request(action: string, goal = 0) {
    ask({ action, goal, part: position.tab === 'Trial' ? 'trial' : 'practice' });
    open('assist');
  }
  function assist() {
    close();
    run(
      async () => {
        if (!(await store.flush())) return;
        const source = store.doc;
        const value = await api<Suggestion>('assist', {
          ...(state!.ai ?? { writer: 'cli' }),
          base: store.state!.stamp,
          island: index,
          ...assistant,
        });
        if (source !== store.doc) throw new Error('The course changed. Request a new suggestion.');
        suggest({ ...value, base: store.state!.stamp });
      },
      assistant.action === 'quality'
        ? 'Reviewing lesson accuracy, progression and answers…'
        : 'Preparing a suggestion for your review…',
    );
  }
  function generate() {
    close();
    run(async () => {
      if (!(await store.flush())) return;
      await api('draft', { ...service, base: store.state!.stamp, index: single ? index : undefined });
      await store.refresh();
    });
  }
  const saveLabel = store.error
    ? 'Not saved'
    : store.saving
      ? 'Saving…'
      : dirty
        ? 'Unsaved edits'
        : offline
          ? 'Local copy'
          : 'Saved';
  const settings = (
    <button className="quiet settings" aria-label="Settings" onClick={() => open('settings')}>
      ⚙ <span>Settings</span>
    </button>
  );
  const available = (s: Step) =>
    s === 'Course' ||
    s === 'Islands' ||
    s === 'Draft' ||
    (s === 'Review' ? current : !!draft || !!state?.builds.length);
  const heading = showLibrary ? 'Course Studio' : offline ? 'Course review' : b!.title || 'Untitled course';
  function explainError() {
    if (!ready) return errors[0] ?? 'Complete your island objectives.';
    if (stale) return 'The route or activity changed. Select Update existing lessons in Create lessons.';
    if (!draft) return 'Create a draft to review the lessons.';
    if (dirty) return 'Save your changes to check the course.';
    return state?.draftError ? friendly(state.draftError, b!) : '';
  }
  return (
    <>
      {showLibrary || offline ? (
        <header>
          <div className="wrap">
            <div className="brand">Kraken Isles</div>
            <h1 className="ribbon">
              <span>{offline ? 'Course review' : 'Course Studio'}</span>
            </h1>
          </div>
        </header>
      ) : (
        <div className="mast">
          <div className="wrap line">
            <button className="text home" onClick={openLibrary}>
              ‹ Courses
            </button>
            <div className="grow">
              <span className="eyebrow">Kraken Isles · Course Studio</span>
              <h1>{heading}</h1>
            </div>
            <button
              className="quiet settings"
              aria-label="Use my agent"
              onClick={() =>
                run(async () => {
                  if (await store.flush()) open('agent');
                })
              }
            >
              ✧ <span>Use my agent</span>
            </button>
            {settings}
            <button aria-label="Project options" className="quiet square" onClick={() => open('more')}>
              •••
            </button>
          </div>
        </div>
      )}
      {!showLibrary && !offline && (
        <nav className="steps" aria-label="Course steps">
          <div className="wrap">
            {steps.map((s, i) => (
              <button
                key={s}
                disabled={!available(s)}
                aria-current={s === step ? 'step' : undefined}
                onClick={() => go(s)}
              >
                <span>{i + 1}</span>
                <b>{stepNames[s]}</b>
                <em>{['Course', 'Islands', 'Lessons', 'Edit', 'Share'][i]}</em>
              </button>
            ))}
          </div>
        </nav>
      )}
      <main tabIndex={-1} className="wrap">
        {showLibrary && state ? (
          <Library
            state={state}
            configure={() => open('settings')}
            agent={() => open('agent')}
            refresh={() => store.refresh()}
          />
        ) : (
          b &&
          doc && (
            <>
              {offline && (
                <>
                  <h1>{heading}</h1>
                  <details className="sheet">
                    <summary>Course details</summary>
                    <Overview
                      brief={b}
                      change={(fn) =>
                        store.edit((d) => {
                          fn(d.brief);
                          d.draft!.brief = structuredClone(d.brief);
                        })
                      }
                      validate={false}
                    />
                  </details>
                </>
              )}
              {state?.agent && (
                <AgentReview key={state.agent.id} proposal={state.agent} state={state} store={store} />
              )}
              {job?.error && (
                <p className="problem" role="alert">
                  {job.error}
                </p>
              )}
              {waiting && <Working>{waiting}</Working>}
              {pending && (
                <Working>
                  {job?.progress ??
                    (job?.kind === 'draft'
                      ? 'Writing lessons'
                      : job?.kind === 'playtest'
                        ? 'Testing the course'
                        : 'Building the course')}
                  … Your current work stays available.
                </Working>
              )}
              {job?.report && (
                <p role="status" className={job.report.passed ? 'good' : 'problem'}>
                  Playtest {job.report.passed ? 'passed' : 'failed'}. Report: <code>{job.report.path}</code>
                </p>
              )}
              {generated && (
                <div className="good row">
                  Your suggested draft is ready.{' '}
                  <button onClick={() => suggest({ brief: generated.brief, draft: generated })}>
                    Review suggestion
                  </button>
                </div>
              )}
              {job?.proposal && job.base !== state?.stamp && ignored !== job.started && (
                <p className="note">
                  Your saved course has changed since the last AI suggestion. Generate a new one to use the
                  latest plan.
                </p>
              )}
              {step === 'Course' && <Overview brief={b} change={edit} validate={validate} />}
              {step === 'Islands' && (
                <Islands
                  brief={b}
                  previous={draft?.brief}
                  expanded={position.goal}
                  setExpanded={(goal) => locate({ ...position, goal })}
                  index={index}
                  select={pick}
                  change={edit}
                  assist={state?.ai ? request : undefined}
                />
              )}
              {step === 'Draft' && (
                <section>
                  <span className="eyebrow">03 · Create lessons</span>
                  <div className="line">
                    <h2>Bring your lessons to life</h2>
                  </div>
                  <p className="note">
                    {b.route.length} islands · {b.route.flatMap((s) => s.goals).length} learning objectives{' '}
                    {current && `· About ${draft.lessons.reduce((sum, l) => sum + l.minutes, 0)} min`}
                  </p>
                  {(!ready || stale || (state?.briefError && !dirty)) && (
                    <div className="problem">
                      {explainError() || friendly(state!.briefError!, b)}{' '}
                      <button className="text" onClick={() => go(errors.length ? 'Course' : 'Islands')}>
                        Edit plan
                      </button>
                    </div>
                  )}
                  <div className="row">
                    {!current && (
                      <button disabled={!ready || busy} onClick={() => open('manual')}>
                        {draft ? 'Update existing lessons' : 'Write lessons myself'}
                      </button>
                    )}
                    <button
                      className="quiet"
                      disabled={busy || pending || !ready}
                      onClick={() => {
                        only(false);
                        open('generate');
                      }}
                    >
                      ✧ {draft ? 'Generate a new draft' : 'Generate lessons'}
                    </button>
                    {state?.ai && (
                      <button className="text" disabled={busy || !ready} onClick={() => request('check')}>
                        ✧ Check my plan
                      </button>
                    )}
                    {current && (
                      <button className="text" disabled={busy} onClick={() => request('quality')}>
                        ✧ Review course quality
                      </button>
                    )}
                  </div>
                  <p className="note">
                    {current
                      ? 'Your lessons are ready to edit. Generating another draft won’t replace them until you approve it.'
                      : 'Write your own lessons or use AI. Review each suggestion before you apply it.'}
                  </p>
                  <details className="sheet">
                    <summary>Review the island plan</summary>
                    {b.route.map((s, i) => (
                      <button
                        className="routeSummary"
                        key={s.island}
                        onClick={() => {
                          pick(i);
                          go('Islands');
                        }}
                      >
                        <Scene id={s.island} />
                        <span>
                          <b>
                            {i + 1}. {port(s.island).name}
                          </b>
                          <small>{s.goals.map((g) => g.objective || 'Missing objective').join(' · ')}</small>
                        </span>
                        <span className="push">
                          {s.goals.some((g) => goalProblem(b, g)) ? 'Check' : 'Edit'}
                        </span>
                      </button>
                    ))}
                  </details>
                </section>
              )}
              {step === 'Review' && current && draft && (
                <>
                  {issues.length > 0 && (
                    <div className="line">
                      <Issues draft={draft} issues={issues} fix={fix} />
                      <button
                        className="quiet"
                        onClick={() => {
                          const here = issues.findIndex(
                            (x) =>
                              x.island === index &&
                              x.tab === position.tab &&
                              (x.goal === undefined || x.goal === position.goal) &&
                              (x.page === undefined || x.page === position.page),
                          );
                          fix(
                            here >= 0
                              ? issues[(here + 1) % issues.length]
                              : (issues.find((x) => x.island >= index) ?? issues[0]),
                          );
                        }}
                      >
                        Next incomplete item
                      </button>
                    </div>
                  )}
                  <Review
                    key={`${index}-${draft.lessons[index].island}`}
                    draft={draft}
                    index={index}
                    select={pick}
                    position={position}
                    locate={locate}
                    issues={issues}
                    checking={dirty && !offline}
                    reviewed={reviewed}
                    assist={offline || busy || pending ? undefined : request}
                    mark={
                      offline
                        ? undefined
                        : () =>
                            store.edit((d) => {
                              const id = draft.lessons[index].island;
                              d.reviewed = reviewed.includes(id)
                                ? reviewed.filter((x) => x !== id)
                                : [...reviewed, id];
                            })
                    }
                    change={(fn) => {
                      store.edit((d) => {
                        fn(d.draft!);
                        d.brief = structuredClone(d.draft!.brief);
                      });
                    }}
                    regenerate={
                      offline || pending
                        ? undefined
                        : () => {
                            only(true);
                            open('generate');
                          }
                    }
                  />
                </>
              )}
              {step === 'Review' && !current && (
                <section>
                  <p>{explainError()}</p>
                  <button onClick={() => go('Draft')}>Go to Create lessons</button>
                </section>
              )}
              {step === 'Build' && state && (
                <section>
                  <span className="eyebrow">05 · Build &amp; share</span>
                  <div className="line">
                    <h2>{heading}</h2>
                  </div>
                  {current && draft ? (
                    <Release
                      store={store}
                      state={state}
                      draft={draft}
                      busy={busy}
                      run={run}
                      review={(i) => {
                        pick(i);
                        go('Review');
                      }}
                      fix={fix}
                      configure={() => open('voices')}
                      problem={explainError()}
                    />
                  ) : (
                    <p className="problem">{explainError()}</p>
                  )}
                  <BuildActions
                    state={state}
                    current={valid}
                    busy={busy}
                    run={run}
                    refresh={() => store.refresh()}
                  />
                  <button className="quiet" onClick={() => download(doc, 'studio-course.json')}>
                    Download editable project
                  </button>
                  <small>Private backup with teaching notes. Share the player ZIP instead.</small>
                </section>
              )}
            </>
          )
        )}
      </main>
      {(notice || store.error) && (
        <div id="status" role="alert">
          {store.error || notice}
          {store.error ? (
            <>
              <button className="text" onClick={() => download(doc, 'unsaved-course.json')}>
                Download edits
              </button>
              <button className="text" disabled={store.saving} onClick={() => void store.flush()}>
                Retry save
              </button>
              <button
                className="text"
                onClick={() =>
                  run(async () => {
                    await createProject({ document: doc });
                  })
                }
              >
                Save a copy
              </button>
              <button className="text" onClick={() => location.reload()}>
                Reload
              </button>
            </>
          ) : (
            <button className="text" onClick={() => report('')}>
              Dismiss
            </button>
          )}
        </div>
      )}
      {!showLibrary && b && doc && (
        <footer>
          <div className="wrap line">
            {!offline && (
              <button
                className="quiet"
                onClick={() => (step === 'Course' ? openLibrary() : go(steps[steps.indexOf(step) - 1]))}
              >
                Back
              </button>
            )}
            <button className="text undo" disabled={!store.canUndo} onClick={store.undo}>
              Undo
            </button>
            <span role="status" className="saveState">
              {busy ? 'Working…' : saveLabel}
            </span>
            <div className="push row">
              {offline ? (
                <>
                  <button className="quiet" onClick={() => open('preview')}>
                    Preview
                  </button>
                  <button
                    onClick={() => {
                      download(draft, `${b.id}-edited.json`);
                      store.dirty = false;
                      report('Downloaded. Run the review command to check the file before building.');
                    }}
                  >
                    Download edited draft
                  </button>
                </>
              ) : (
                <>
                  <button className="quiet" onClick={() => open('preview')}>
                    Preview
                  </button>
                  {step !== 'Build' && (
                    <button
                      disabled={busy || (step === 'Draft' && !current) || (step === 'Review' && !current)}
                      onClick={next}
                    >
                      <b>
                        {step === 'Review' && issues.length
                          ? 'Fix next item'
                          : stepNames[steps[steps.indexOf(step) + 1]]}{' '}
                        →
                      </b>
                      <em>
                        {step === 'Review' && issues.length
                          ? 'Fix'
                          : step === 'Course'
                            ? 'Islands'
                            : step === 'Islands'
                              ? 'Lessons'
                              : step === 'Draft'
                                ? 'Edit'
                                : 'Share'}{' '}
                        →
                      </em>
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </footer>
      )}
      {dialog === 'agent' && state && (
        <AgentPrompt
          state={state}
          index={showLibrary ? undefined : index}
          position={position}
          close={close}
        />
      )}
      {(dialog === 'settings' || dialog === 'voices') && state && (
        <Settings
          voices={dialog === 'voices'}
          state={state}
          close={close}
          done={(value, warning) => {
            if ('ai' in value) setProvider(value.ai ? 'endpoint' : 'cli');
            store.settings(value);
            report(warning);
            close();
          }}
        />
      )}
      {dialog === 'preview' && b && (
        <Preview
          initial={
            step === 'Review' ? position.tab : step === 'Islands' && current ? 'Practice' : 'Course card'
          }
          pageIndex={position.page}
          brief={b}
          draft={current && draft ? draft : undefined}
          index={index}
          goal={Math.max(0, position.goal)}
          close={close}
        />
      )}
      {dialog === 'more' && state && doc && (
        <Modal title="Project options" close={close}>
          <div className="stack">
            <button className="quiet" onClick={() => download(doc, 'studio-course.json')}>
              Download editable project
            </button>
            <small>
              Includes unfinished work and private teaching notes. Don’t share this backup with players.
            </small>
            <button
              className="quiet"
              onClick={() => {
                nameCopy(`${doc.brief.title} copy`);
                open('copy');
              }}
            >
              Duplicate course
            </button>
            <button className="quiet" onClick={() => open('history')}>
              Version history
            </button>
            <button className="quiet" onClick={() => open('data')}>
              Advanced · Course JSON
            </button>
          </div>
          <details>
            <summary>Local workspace</summary>
            <code>{state.workspace}</code>
            <p>Draft revision: {state.revision ?? 'Not built yet'}</p>
            {state.builds.map((item) => (
              <p key={item.name}>{item.name}</p>
            ))}
          </details>
        </Modal>
      )}
      {dialog === 'copy' && doc && (
        <Modal title="Duplicate course" close={close}>
          <Field label="New course title" value={copyTitle} change={nameCopy} />
          <button
            disabled={busy || !copyTitle.trim()}
            onClick={() => {
              close();
              run(async () => {
                if (!(await store.flush())) return;
                await createProject({ document: titledCourse(doc, copyTitle.trim(), true) });
              });
            }}
          >
            Create copy
          </button>
        </Modal>
      )}
      {dialog === 'history' && state && (
        <Modal title="Version history" close={close}>
          <p className="note">Up to 50 earlier saves. Restoring keeps the current work in history.</p>
          {!state.history.length && <p>No earlier saves yet.</p>}
          {state.history.map((name) => (
            <div className="line" key={name}>
              <span>{new Date(Number(name.split('-')[0])).toLocaleString()}</span>
              <button
                className="quiet"
                onClick={() => {
                  if (confirm('Restore this saved version?')) {
                    close();
                    run(async () => {
                      await store.restore(name);
                      pick(0);
                      go('Course');
                    });
                  }
                }}
              >
                Restore
              </button>
            </div>
          ))}
        </Modal>
      )}
      {dialog === 'data' && doc && (
        <Advanced
          doc={doc}
          close={close}
          apply={(next, original) => {
            if (store.doc !== original)
              throw new Error('The course changed. Reopen Course JSON before applying edits.');
            store.edit((d) => Object.assign(d, next));
            choose(0);
            go('Course');
          }}
        />
      )}
      {dialog === 'manual' && b && (
        <Modal title={draft ? 'Update the draft?' : 'Write your lessons'} close={close}>
          <p>
            {draft
              ? 'Keep matching pages, dialogue and questions. New objectives and incompatible practice questions start blank. You can restore the old draft in version history.'
              : 'Start with five lesson pages, a glossary and practice and final questions per island. You can fill these in one at a time.'}
          </p>
          <button
            onClick={() => {
              write(manualDraft(b, draft ?? null));
              pick(0);
              go('Review');
            }}
          >
            {draft ? 'Update draft' : 'Start writing'}
          </button>
        </Modal>
      )}
      {dialog === 'generate' && state && b && (
        <Modal
          title={single ? `Regenerate ${port(b.route[index].island).name}` : 'Generate lessons'}
          close={close}
        >
          {state.ai && (
            <Select
              label="Lesson writer"
              value={provider}
              options={[
                ['endpoint', state.ai.model],
                ['cli', 'Copilot CLI'],
              ]}
              change={setProvider}
            />
          )}
          <p>
            The {single ? 'selected island plan' : 'course plan'} and island guide will go to{' '}
            {service ? new URL(service.endpoint).host : 'the signed-in Copilot CLI'}. This may use paid
            credits and take several minutes. You can review the result before replacing anything.
          </p>
          <button disabled={busy || pending || !ready} onClick={generate}>
            Generate suggestion
          </button>
        </Modal>
      )}
      {dialog === 'assist' && state && (
        <Modal title="Ask the lesson writer" close={close}>
          <p>
            Send{' '}
            {assistant.action === 'quality'
              ? 'the full draft, including answer keys and guidance'
              : step === 'Review'
                ? 'this objective, teaching notes, page and questions'
                : 'this course plan and the island guide'}{' '}
            to{' '}
            {state.ai
              ? `${new URL(state.ai.endpoint).host} (${state.ai.model})`
              : 'the signed-in Copilot CLI'}
            ? This can use paid credits. No changes are applied automatically.
          </p>
          <button disabled={busy} onClick={assist}>
            Get suggestion
          </button>
        </Modal>
      )}
      {proposal && (
        <Proposal
          {...proposal}
          before={doc ?? undefined}
          close={() => {
            if (proposal.draft && job) ignore(job.started);
            suggest(null);
          }}
          apply={() => {
            if (proposal.draft) {
              if (!generated || JSON.stringify(proposal.draft) !== JSON.stringify(generated)) {
                report('The course changed. Generate a fresh suggestion.');
                suggest(null);
                return;
              }
              ignore(job!.started);
              write(proposal.draft);
              go('Review');
            } else if (proposal.base !== state?.stamp || dirty) {
              report('The course changed. Request a fresh suggestion.');
            } else if (proposal.replacement) {
              write(proposal.replacement);
              suggest(null);
            } else if (proposal.brief) {
              edit((x) => Object.assign(x, proposal.brief));
              if (assistant.action === 'island') pick(proposal.brief.route.length - 1);
            }
            suggest(null);
          }}
        />
      )}
    </>
  );
}

function friendly(error: string, b: Brief) {
  if (error.startsWith('draft.briefing'))
    return 'On the first island, open Juno’s introduction and write a welcome.';
  const page = error.match(/^draft\.lessons\[(\d+)\]\.sections\[(\d+)\]\.(title|text)/);
  if (page)
    return `${port(b.route[Number(page[1])].island).name}: open Lesson, then page ${Number(page[2]) + 1}. Enter the ${page[3] === 'title' ? 'page title' : 'lesson text'}.`;
  const part = error.match(/^draft\.lessons\[(\d+)\]\.(title|welcome|minutes|glossary|tasks)/);
  if (part) {
    const field = part[2];
    const where = port(b.route[Number(part[1])].island).name;
    if (field === 'tasks') return `${where}: fill in the spoken dialogue for each learning objective.`;
    return `${where}: open Lesson and complete the ${field === 'welcome' ? 'arrival message' : field}.`;
  }
  const goal = b.route.flatMap((s) => s.goals).find((g) => error.startsWith(g.id + '.'));
  if (goal) {
    const message = error.slice(goal.id.length + 1).replace(/^(trial|practice)[.:]?\s*/, '');
    const label = message.startsWith('options')
      ? 'Enter an answer for each choice.'
      : message.startsWith('prompt')
        ? 'Enter the question.'
        : message.startsWith('explain')
          ? 'Explain both correct and incorrect answers.'
          : message.startsWith('hints')
            ? 'Complete all three hints.'
            : message.replace('should match \\S', 'cannot be empty');
    return `Check “${goal.objective}” · ${error.includes('.trial') ? 'Trial' : 'Practice'}: ${label}`;
  }
  return error
    .replace(/lessons\[(\d+)\]/g, (_, n) => `Island ${Number(n) + 1}`)
    .replace(/sections\[(\d+)\]/g, (_, n) => `Page ${Number(n) + 1}`)
    .replace('draft.', '')
    .replace('should match \\S', 'cannot be empty');
}

const root = createRoot(document.getElementById('app')!);
async function start() {
  const state = studio ? await loadState() : null;
  let warning = '';
  if (state && !state.ai) {
    try {
      const saved = preferences(state.scope);
      if (saved) Object.assign(state, await api<Connection>('ai', saved));
    } catch (error) {
      warning = `Could not restore AI settings. ${describe(error)} You can still work without AI.`;
    }
  }
  if (state && !state.speech.configured) {
    try {
      if (localStorage.getItem(speechPreference(state.scope)) === 'yes')
        state.speech = await api<State['speech']>('speech-key', {});
    } catch (e) {
      warning += ` Could not restore ElevenLabs. ${describe(e)} Free Kokoro voices are still available.`;
    }
  }
  root.render(<App store={new Workspace(state)} warning={warning} />);
}
void start().catch((e) =>
  root.render(
    <main className="wrap">
      <p role="alert">{describe(e)}</p>
      <a href="/">Return to courses</a>
    </main>,
  ),
);
