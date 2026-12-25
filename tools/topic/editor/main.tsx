import { useEffect, useState, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import type { Brief, Draft } from '../topic';
import { Advanced, Library, Overview, Proposal, Settings } from './course';
import { Field, Modal, Scene, Select } from './controls';
import { Islands, type ChangePlan } from './islands';
import { Preview, Review } from './review';
import { download, goalProblem, manualDraft, overviewErrors, port, slug, type State } from './model';
import { api, createProject, describe, preferences, Workspace, type Connection } from './workspace';

const steps = ['Course', 'Islands', 'Draft', 'Review', 'Build'] as const;
type Step = (typeof steps)[number];
type Dialog =
  'settings' | 'history' | 'data' | 'preview' | 'manual' | 'generate' | 'more' | 'assist' | 'copy';
type Suggestion = { brief?: Brief; draft?: Draft; feedback?: string; base?: string };
function App({ store, warning }: { store: Workspace; warning: string }) {
  useSyncExternalStore(store.subscribe, store.snapshot);
  const state = store.state;
  const doc = store.doc;
  const b = doc?.brief;
  const draft = doc?.draft;
  const offline = !studio;
  const [library, setLibrary] = useState(!offline && location.pathname !== '/review' && !location.search);
  const [step, setStep] = useState<Step>(
    offline || location.pathname === '/review'
      ? 'Review'
      : (steps.find((s) => `#${s}` === location.hash) ?? 'Course'),
  );
  const [island, choose] = useState(0);
  const index = Math.min(island, Math.max(0, (b?.route.length ?? 1) - 1));
  const [dialog, open] = useState<Dialog | null>(null);
  const [notice, report] = useState(warning);
  const [busy, setBusy] = useState(false);
  const [validate, check] = useState(false);
  const [proposal, suggest] = useState<Suggestion | null>(null);
  const [assistant, ask] = useState({ action: '', goal: 0 });
  const [single, only] = useState(false);
  const [provider, setProvider] = useState(state?.ai ? 'endpoint' : 'cli');
  const [approved, approve] = useState('');
  const [speech, record] = useState(false);
  const [copyTitle, nameCopy] = useState('');
  const [ignored, ignore] = useState(0);
  const showLibrary = !offline && (library || !b);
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
  const duration = draft?.lessons.reduce((sum, l) => sum + l.minutes, 0);
  const close = () => open(null);
  function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    report('');
    void task()
      .catch((e) => report(describe(e)))
      .finally(() => setBusy(false));
  }
  useEffect(() => {
    const leave = (e: BeforeUnloadEvent) => {
      if (store.dirty) e.preventDefault();
    };
    const refresh = () => void store.refresh().catch((e) => report(describe(e)));
    window.addEventListener('beforeunload', leave);
    window.addEventListener('focus', refresh);
    const timer = pending ? setInterval(refresh, 1800) : undefined;
    return () => {
      clearInterval(timer);
      window.removeEventListener('beforeunload', leave);
      window.removeEventListener('focus', refresh);
    };
  }, [store, pending]);
  function go(next: Step) {
    setStep(next);
    report('');
    check(false);
    close();
    if (studio) history.replaceState(null, '', `/?project=${state!.id}#${next}`);
    window.scrollTo(0, 0);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('main')?.focus({ preventScroll: true }));
  }
  function pick(i: number) {
    choose(i);
    window.scrollTo(0, 0);
  }
  const edit: ChangePlan = (fn) => {
    approve('');
    store.edit((d) => fn(d.brief));
  };
  function write(next: Draft) {
    approve('');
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
        if (broken >= 0) pick(broken);
        report('Choose an island and complete each learning objective first.');
      }
      return;
    }
    run(async () => {
      if (await store.flush()) go(steps[steps.indexOf(step) + 1]);
    });
  }
  function request(action: string, goal = 0) {
    ask({ action, goal });
    open('assist');
  }
  function assist() {
    close();
    run(async () => {
      if (!(await store.flush())) return;
      const source = store.doc;
      const value = await api<Suggestion>('assist', {
        ...state!.ai,
        base: store.state!.stamp,
        island: index,
        ...assistant,
      });
      if (source !== store.doc) throw new Error('The course changed. Request a new suggestion.');
      suggest({ ...value, base: store.state!.stamp });
    });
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
    <button className="quiet settings" aria-label="AI settings" onClick={() => open('settings')}>
      ⚙ <span>AI settings</span>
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
    if (stale) return 'The plan has changed. Update the lessons in Draft before building.';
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
            <button
              className="text home"
              onClick={() =>
                run(async () => {
                  if (await store.flush()) {
                    setLibrary(true);
                    history.replaceState(null, '', '/');
                    window.scrollTo(0, 0);
                  }
                })
              }
            >
              ‹ Courses
            </button>
            <div className="grow">
              <span className="eyebrow">Kraken Isles · Course Studio</span>
              <h1>{heading}</h1>
            </div>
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
                {s}
                {s === 'Build' && <b> &amp; Play</b>}
              </button>
            ))}
          </div>
        </nav>
      )}
      <main tabIndex={-1} className="wrap">
        {showLibrary && state ? (
          <Library state={state} configure={() => open('settings')} />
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
              {job?.error && (
                <p className="problem" role="alert">
                  {job.error}
                </p>
              )}
              {pending && (
                <p role="status" className="good">
                  {job?.kind === 'draft' ? 'Writing lessons' : 'Building the course'}… You can keep this page
                  open.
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
                  index={index}
                  select={pick}
                  change={edit}
                  assist={state?.ai ? request : undefined}
                />
              )}
              {step === 'Draft' && (
                <section>
                  <span className="eyebrow">03 · Draft</span>
                  <h2>Bring your lessons to life</h2>
                  <p className="note">
                    {b.route.length} islands · {b.route.flatMap((s) => s.goals).length} learning objectives{' '}
                    {current && `· About ${duration} min`}
                  </p>
                  {(!ready || stale || (state?.briefError && !dirty)) && (
                    <div className="problem">
                      {explainError() || friendly(state!.briefError!, b)}{' '}
                      <button className="text" onClick={() => go(errors.length ? 'Course' : 'Islands')}>
                        Edit plan
                      </button>
                    </div>
                  )}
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
                  <div className="row">
                    {state?.ai && (
                      <button className="quiet" disabled={busy || !ready} onClick={() => request('check')}>
                        ✧ Check my course
                      </button>
                    )}
                    {!current && (
                      <button className="quiet" disabled={!ready || busy} onClick={() => open('manual')}>
                        {draft ? 'Update existing lessons' : 'Write lessons myself'}
                      </button>
                    )}
                    <button
                      disabled={busy || pending || !ready}
                      onClick={() => {
                        only(false);
                        open('generate');
                      }}
                    >
                      ✧ {draft ? 'Generate a new draft' : 'Generate lessons'}
                    </button>
                  </div>
                  <small>
                    Write the lessons yourself or use {state?.ai ? 'your AI service or ' : ''}Copilot CLI. You
                    can review all suggestions before you apply them.
                  </small>
                </section>
              )}
              {step === 'Review' && current && draft && (
                <>
                  {state?.draftError && !dirty && <p className="problem">{friendly(state.draftError, b)}</p>}
                  <Review
                    key={`${index}-${draft.lessons[index].island}`}
                    draft={draft}
                    index={index}
                    select={pick}
                    change={(fn) => {
                      approve('');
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
                  <button onClick={() => go('Draft')}>Go to Draft</button>
                </section>
              )}
              {step === 'Build' && state && (
                <section>
                  <span className="eyebrow">05 · Build &amp; Play</span>
                  <h2>{heading}</h2>
                  {!valid ? (
                    <p className="problem">{explainError()}</p>
                  ) : (
                    <>
                      <p>
                        {b.route.length} islands · {duration} min · Version {b.version}
                      </p>
                      {draft!.lessons.map((l, i) => (
                        <button
                          className="routeSummary"
                          key={l.island}
                          onClick={() => {
                            pick(i);
                            go('Review');
                          }}
                        >
                          <Scene id={l.island} />
                          <span>
                            {l.title}
                            <small>
                              {port(l.island).name} · {l.minutes} min
                            </small>
                          </span>
                          <span className="push">Review</span>
                        </button>
                      ))}
                      {state.packages.includes(state.package!) ? (
                        <p className="good">This version is ready to play.</p>
                      ) : (
                        <>
                          <label className="check">
                            <input
                              type="checkbox"
                              checked={approved === state.revision}
                              onChange={(e) => approve(e.target.checked ? state.revision! : '')}
                            />
                            I reviewed the lessons and confirm the copyright and license: {b.copyright} ·{' '}
                            {b.license}.
                          </label>
                          <label className="check">
                            <input
                              type="checkbox"
                              checked={speech}
                              onChange={(e) => record(e.target.checked)}
                            />
                            Generate voice lines (optional, may use paid speech credits)
                          </label>
                          <p className="note">
                            {speech
                              ? 'Requires voice provider access, ffmpeg and Rhubarb.'
                              : 'Captions only. No speech credits needed.'}{' '}
                            Building saves a playable copy locally. It does not publish the course.
                          </p>
                          <button
                            disabled={approved !== state.revision || pending || busy}
                            onClick={() =>
                              run(async () => {
                                await api('build', { approve: approved, speech });
                                approve('');
                                await store.refresh();
                              })
                            }
                          >
                            Build course
                          </button>
                        </>
                      )}
                    </>
                  )}
                  {state.builds.length > 0 && <h3>Playable versions</h3>}
                  {state.builds.map((build) => (
                    <div key={build.name} className="row build">
                      <span className="grow">
                        {build.title} · v{build.version}
                        <small>
                          {new Date(build.created).toLocaleString()}{' '}
                          {valid && build.name === state.package ? '· Current' : '· Earlier build'}
                        </small>
                      </span>
                      {state.preview?.name === build.name ? (
                        <>
                          <a
                            className="button"
                            target="_blank"
                            rel="noopener"
                            href={`${state.preview.url}?package=/__lesson/`}
                          >
                            Play this course ↗
                          </a>
                          <a target="_blank" rel="noopener" href={state.preview.url}>
                            Course list
                          </a>
                        </>
                      ) : (
                        <button
                          disabled={busy}
                          onClick={() =>
                            run(async () => {
                              await api('preview', { name: build.name });
                              await store.refresh();
                            })
                          }
                        >
                          Start preview
                        </button>
                      )}
                    </div>
                  ))}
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
              <button
                className="text"
                onClick={() =>
                  run(async () => {
                    await createProject(doc);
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
                onClick={() =>
                  step === 'Course'
                    ? run(async () => {
                        if (await store.flush()) {
                          setLibrary(true);
                          history.replaceState(null, '', '/');
                        }
                      })
                    : go(steps[steps.indexOf(step) - 1])
                }
              >
                Back
              </button>
            )}
            <button
              className="text"
              disabled={!store.canUndo}
              onClick={() => {
                approve('');
                store.undo();
              }}
            >
              Undo
            </button>
            <span role="status" className="saveState">
              {busy ? 'Working…' : saveLabel}
            </span>
            <div className="push row">
              {offline ? (
                <button
                  onClick={() => {
                    download(draft, `${b.id}-edited.json`);
                    store.dirty = false;
                    report('Downloaded. Run the review command to check the file before building.');
                  }}
                >
                  Download edited draft
                </button>
              ) : (
                <>
                  <button
                    className="text"
                    disabled={busy || store.saving}
                    onClick={() =>
                      run(async () => {
                        if (await store.flush()) report('Saved to this project.');
                      })
                    }
                  >
                    Save
                  </button>
                  <button className="quiet" onClick={() => open('preview')}>
                    Preview
                  </button>
                  {step !== 'Build' && (
                    <button
                      disabled={busy || (step === 'Draft' && !current) || (step === 'Review' && !current)}
                      onClick={next}
                    >
                      Continue →
                    </button>
                  )}
                </>
              )}
            </div>
          </div>
        </footer>
      )}
      {dialog === 'settings' && state && (
        <Settings
          state={state}
          close={close}
          done={(value, warning) => {
            setProvider(value.ai ? 'endpoint' : 'cli');
            store.settings(value);
            report(warning);
            close();
          }}
        />
      )}
      {dialog === 'preview' && b && (
        <Preview
          initial="Course card"
          brief={b}
          draft={current && draft ? draft : undefined}
          index={index}
          goal={0}
          close={close}
        />
      )}
      {dialog === 'more' && state && doc && (
        <Modal title="Project options" close={close}>
          <div className="stack">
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
                const copy = structuredClone(doc);
                const meta = { title: copyTitle, id: slug(copyTitle), version: 1 };
                Object.assign(copy.brief, meta);
                if (copy.draft) Object.assign(copy.draft.brief, meta);
                await createProject(copy);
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
                      approve('');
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
          apply={(next) => {
            store.edit((d) => Object.assign(d, next));
            approve('');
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
      {dialog === 'assist' && state?.ai && (
        <Modal title="Ask your AI service" close={close}>
          <p>
            Send this course plan and the island guide to {new URL(state.ai.endpoint).host} ({state.ai.model}
            )? This can use paid credits. No changes are applied automatically.
          </p>
          <button disabled={busy} onClick={assist}>
            Get suggestion
          </button>
        </Modal>
      )}
      {proposal && (
        <Proposal
          {...proposal}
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
  const state = studio ? await api<State>('state') : null;
  let warning = '';
  if (state && !state.ai) {
    try {
      const saved = preferences(state.scope);
      if (saved) Object.assign(state, await api<Connection>('ai', saved));
    } catch (error) {
      warning = `Could not restore AI settings. ${describe(error)} You can still work without AI.`;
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
