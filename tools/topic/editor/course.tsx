import { useState } from 'react';
import type { Brief, Draft } from '../topic';
import type { Document } from '../projects';
import { Field, Help, Modal, Scene } from './controls';
import { blank, download, overviewErrors, port, questions, slug, stationFor, type State } from './model';
import {
  api,
  createProject,
  describe,
  openProject,
  preferences,
  rememberConnection,
  type Connection,
} from './workspace';
import type { ChangePlan } from './islands';
import { CourseCard } from './review';

export function Settings({
  state,
  done,
  close,
}: {
  state: State;
  done: (value: Connection, warning: string) => void;
  close: () => void;
}) {
  const [saved] = useState(() => {
    try {
      return { fields: preferences(state.scope), available: true };
    } catch {
      return { fields: null, available: false };
    }
  });
  const settings = state.ai ?? saved.fields;
  const [endpoint, url] = useState(settings?.endpoint ?? '');
  const [model, choose] = useState(settings?.model ?? 'gpt-5-mini');
  const [remember, setRemember] = useState(saved.available && (!state.ai || state.remembered));
  const reusable = state.ai?.endpoint === endpoint.trim();
  const [key, password] = useState('');
  const [error, fail] = useState('');
  const [busy, wait] = useState(false);
  async function submit(clear: boolean) {
    wait(true);
    try {
      const result = await api<Connection>(
        'ai',
        clear ? { forget: !!saved.fields } : { endpoint, model, key, remember },
        clear ? 'DELETE' : 'PUT',
      );
      password('');
      let warning = '';
      try {
        rememberConnection(state.scope, result);
      } catch {
        warning =
          'The system settings changed, but browser storage could not be updated. Check your browser privacy settings.';
      }
      done(result, warning);
    } catch (e) {
      fail(describe(e));
      wait(false);
    }
  }
  return (
    <Modal title="AI settings" close={close}>
      <p className="note">Use an OpenAI-compatible service for course plans and lessons.</p>
      <form
        autoComplete="off"
        onSubmit={(e) => {
          e.preventDefault();
          void submit(false);
        }}
      >
        <Field
          type="url"
          label="Endpoint URL"
          value={endpoint}
          placeholder="https://api.openai.com/v1"
          required
          change={url}
        />
        <small>Use an API base URL or a full chat/completions URL.</small>
        <Field type="password" label="API key" value={key} required={!reusable} change={password} />
        {reusable && <small>Leave blank to keep the current key.</small>}
        <Field label="Model ID" value={model} required change={choose} />
        <label className="check">
          <input
            type="checkbox"
            checked={remember}
            disabled={!saved.available}
            onChange={(e) => setRemember(e.target.checked)}
          />
          Remember on this device
        </label>
        <small>
          {!saved.available
            ? 'Browser storage is unavailable. Only this server session can use these settings.'
            : remember
              ? 'Your browser remembers the endpoint and model. Your operating system stores the API key.'
              : 'Use these settings until the Studio server stops.'}{' '}
          {!remember && state.remembered ? 'Saving will remove the stored key.' : ''}
        </small>
        {error && (
          <p role="alert" className="problem">
            {error}
          </p>
        )}
        <div className="row">
          <button disabled={busy}>Save settings</button>
          <button type="button" className="quiet" onClick={close}>
            Cancel
          </button>
          {settings && (
            <button type="button" className="text danger" disabled={busy} onClick={() => void submit(true)}>
              Clear settings
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}

export function Proposal({
  brief,
  draft,
  feedback,
  apply,
  close,
}: {
  brief?: Brief;
  draft?: Draft;
  feedback?: string;
  apply: () => void;
  close: () => void;
}) {
  return (
    <Modal title={feedback ? 'Course feedback' : 'Review the suggestion'} close={close} wide>
      {feedback ? (
        <p className="prose">{feedback}</p>
      ) : (
        brief && (
          <>
            <h3>{brief.title}</h3>
            <p>{brief.tagline}</p>
            <p>{brief.description}</p>
            <p>{brief.why}</p>
            <p>For: {brief.audience}</p>
            <small>
              {brief.copyright} · {brief.license} · {brief.language} · Version {brief.version}
            </small>
            {draft && <p>{draft.briefing}</p>}
            {brief.route.map((stop, i) => (
              <div key={stop.island} className="proposed">
                <h3>
                  {i + 1}. {port(stop.island).name}
                </h3>
                {stop.goals.map((g) => (
                  <div key={g.id}>
                    <b>{g.objective}</b>
                    <p className="note">
                      {port(stop.island).instructors.find((n) => n.id === g.npc)?.name} ·{' '}
                      {stationFor(stop, g)?.label ?? g.site ?? 'Conversation'} · {questions[g.activity]}{' '}
                      {g.puzzle && ` · ${g.puzzle.mechanic} · ${g.puzzle.difficulty}`}
                    </p>
                    {g.guidance && <p>{g.guidance}</p>}
                  </div>
                ))}
                {draft && (
                  <details>
                    <summary>
                      {draft.lessons[i].title} · {draft.lessons[i].minutes} min
                    </summary>
                    <p>{draft.lessons[i].welcome}</p>
                    {draft.lessons[i].sections.map((s, j) => (
                      <p key={j}>
                        <b>{s.title}</b> {s.text}
                      </p>
                    ))}
                    {draft.lessons[i].tasks.map((t) => (
                      <div key={t.goal}>
                        <p>{t.dialogue}</p>
                        <p>Practice: {t.practice.prompt}</p>
                        <p>Trial: {t.trial.prompt}</p>
                      </div>
                    ))}
                  </details>
                )}
              </div>
            ))}
            <details>
              <summary>All details (JSON)</summary>
              <pre>{JSON.stringify(draft ?? brief, null, 2)}</pre>
            </details>
          </>
        )
      )}
      <div className="row">
        {!feedback && <button onClick={apply}>Use suggestion</button>}
        <button className="quiet" onClick={close}>
          {feedback ? 'Done' : 'Discard'}
        </button>
      </div>
    </Modal>
  );
}
export function Library({ state, configure }: { state: State; configure: () => void }) {
  const [idea, setIdea] = useState<boolean | null>(null);
  const expanded = idea ?? !!state.ai;
  const [prompt, type] = useState('');
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [suggestion, propose] = useState<Brief | null>(null);
  async function start(kind: string) {
    fail('');
    wait(true);
    try {
      if (kind === 'ai') {
        const data = await api<{ brief: Brief }>('idea', { ...state.ai, prompt });
        propose(data.brief);
      } else
        await createProject(
          kind === 'example'
            ? null
            : { brief: kind === 'apply' && suggestion ? suggestion : blank(), draft: null },
        );
    } catch (e) {
      fail(describe(e));
    } finally {
      wait(false);
    }
  }
  const projects = state.courses;
  return (
    <>
      <div className="line">
        <h2>{projects.length ? 'Your courses' : 'Create your first course'}</h2>
        <button
          className="quiet"
          onClick={() => {
            setIdea(null);
            configure();
          }}
        >
          AI settings
        </button>
      </div>
      {projects.length > 0 && (
        <div className="projects">
          {projects.map((c) => (
            <button key={c.key} className="project" onClick={() => openProject(c.key)}>
              <Scene id={c.island ?? 'anchorage'} />
              <span>
                <b>{c.name}</b>
                <small>
                  {c.count} {c.count === 1 ? 'island' : 'islands'} · Edited{' '}
                  {new Date(c.modified).toLocaleDateString()}
                </small>
              </span>
              <span className="push">Continue editing →</span>
            </button>
          ))}
        </div>
      )}
      <section>
        <h2>{projects.length ? 'Start a new course' : 'Choose a starting point'}</h2>
        <p className="note">
          Plan a route, give each island a lesson, then play your course. Each new course has its own local
          project.
        </p>
        <div className="starts">
          <button aria-expanded={expanded} onClick={() => setIdea(!expanded)}>
            <span className="eyebrow">✧ &nbsp; AI</span>
            <b>Start with an idea</b>
            <small>Describe what you want to teach.</small>
          </button>
          <button disabled={busy} onClick={() => void start('example')}>
            <span className="eyebrow">Example</span>
            <b>Trigonometry at Sea</b>
            <small>Explore two finished lessons in a new copy.</small>
          </button>
          <button disabled={busy} onClick={() => void start('manual')}>
            <span className="eyebrow">Build It Yourself</span>
            <b>Start from scratch</b>
            <small>Choose the islands and write your own content.</small>
          </button>
        </div>
        {expanded &&
          (state.ai ? (
            <div>
              <Field
                area
                label="Course idea"
                value={prompt}
                change={type}
                placeholder="Teach beginners to read a nautical chart. Use two islands and a lighthouse puzzle."
              />
              <p className="note">
                Your idea and the island guide go to {new URL(state.ai.endpoint).host} ({state.ai.model}).
                Your provider may charge for this request.
              </p>
              <button disabled={busy || !prompt.trim()} onClick={() => void start('ai')}>
                {busy ? 'Preparing your plan…' : 'Generate course plan'}
              </button>
            </div>
          ) : (
            <div className="row">
              <span>Set an AI endpoint, API key and model ID to generate a plan.</span>
              <button className="quiet" onClick={configure}>
                Open AI settings
              </button>
            </div>
          ))}
        {error && (
          <p role="alert" className="problem">
            {error}
          </p>
        )}
      </section>
      {suggestion && (
        <Proposal
          brief={suggestion}
          close={() => propose(null)}
          apply={() => {
            propose(null);
            void start('apply');
          }}
        />
      )}
    </>
  );
}
export function Overview({
  brief: b,
  change,
  validate,
}: {
  brief: Brief;
  change: ChangePlan;
  validate: boolean;
}) {
  const problems = validate ? overviewErrors(b) : {};
  const [auto, setAuto] = useState(!b.id);
  const advanced = ['id', 'version', 'language', 'copyright', 'license'].some((k) => problems[k]);
  return (
    <div className="overview">
      <section>
        <span className="eyebrow">01 · Course</span>
        <h2>What will you teach?</h2>
        <Field
          label="Course title"
          value={b.title}
          placeholder="Navigation by the stars"
          help="Give your course a short name. It appears on the game’s title ribbon and the ship’s pennant. Aim for 24 characters or fewer."
          change={(v) =>
            change((x) => {
              x.title = v;
              if (auto) x.id = slug(v);
            })
          }
          error={problems.title}
        />
        <Field
          label="Short description"
          value={b.tagline}
          placeholder="Find your way home without a compass."
          help="This single line appears under your course title in the course list."
          change={(v) =>
            change((x) => {
              x.tagline = v;
            })
          }
          error={problems.tagline}
        />
        <Field
          area
          label="Who is this for?"
          placeholder="Beginning sailors who can read a compass."
          help="Tell players what they should already know. The lesson writer uses this to choose the right difficulty."
          value={b.audience}
          change={(v) =>
            change((x) => {
              x.audience = v;
            })
          }
          error={problems.audience}
        />
        <Field
          area
          label="What will players do?"
          value={b.description}
          help="Describe the adventure. For example: Light the beacon, then predict the next high tide."
          change={(v) =>
            change((x) => {
              x.description = v;
            })
          }
          error={problems.description}
        />
        <Field
          area
          label="Why learn this? (optional)"
          help="Give one practical use for this skill. This appears in the introduction and Juno’s welcome."
          value={b.why}
          change={(v) =>
            change((x) => {
              x.why = v.trim() ? v : undefined;
            })
          }
        />
        <details className="sheet" key={String(advanced)} open={advanced || undefined}>
          <summary>Advanced settings</summary>
          <div className="grid">
            <Field
              label="Course ID"
              help="An internal name for this course. The Studio creates it from your title. Keep the same ID for updates."
              value={b.id}
              error={problems.id}
              change={(v) => {
                setAuto(false);
                change((x) => {
                  x.id = v;
                });
              }}
            />
            <Field
              label="Version"
              help="Start at 1. Increase this number for each published release."
              type="number"
              min={1}
              value={b.version}
              error={problems.version}
              change={(v) =>
                change((x) => {
                  x.version = Number(v);
                })
              }
            />
            <Field
              label="Language code"
              help="Use en for English, es for Spanish, or a regional code such as en-GB."
              value={b.language}
              error={problems.language}
              change={(v) =>
                change((x) => {
                  x.language = v;
                })
              }
            />
            <Field
              label="Copyright"
              help="Name the person or organization that owns the course material."
              value={b.copyright}
              error={problems.copyright}
              change={(v) =>
                change((x) => {
                  x.copyright = v;
                })
              }
            />
            <Field
              label="License"
              help="State how others may reuse your course. Confirm these terms before sharing."
              value={b.license}
              error={problems.license}
              change={(v) =>
                change((x) => {
                  x.license = v;
                })
              }
            />
          </div>
        </details>
      </section>
      <aside>
        <div className="caption eyebrow">
          Course card
          <Help title="Course card">
            This preview updates as you type. Add objectives on the Islands step to show what players will
            learn.
          </Help>
        </div>
        <CourseCard brief={b} compact />
        <p className="note">Next, choose where your players will explore.</p>
      </aside>
    </div>
  );
}
export function Advanced({
  doc,
  apply,
  close,
}: {
  doc: Document;
  apply: (doc: Document) => void;
  close: () => void;
}) {
  const source =
    doc.draft && JSON.stringify(doc.draft.brief) === JSON.stringify(doc.brief) ? doc.draft : doc.brief;
  const [raw, set] = useState(JSON.stringify(source, null, 2));
  const [error, fail] = useState('');
  async function load() {
    try {
      const value = JSON.parse(raw);
      const next: Document = value?.brief
        ? { brief: value.brief, draft: value }
        : { brief: value, draft: null };
      if (studio) await api('validate', next);
      if (confirm('Replace this plan and draft with the checked content?')) apply(next);
    } catch (e) {
      fail(describe(e));
    }
  }
  return (
    <Modal title="Course data" close={close} wide>
      <p className="note">
        Keep a copy, or paste a complete course plan or draft. Applying a plan without lessons removes the
        current draft.
      </p>
      <textarea
        id="raw"
        aria-label="Course JSON"
        className="json"
        spellCheck={false}
        value={raw}
        onChange={(e) => set(e.target.value)}
      />
      {error && <p className="problem">{error}</p>}
      <div className="row">
        {studio && <button onClick={() => void load()}>Check and apply</button>}
        <button className="quiet" onClick={() => download(source, 'course.json')}>
          Download JSON
        </button>
      </div>
    </Modal>
  );
}
