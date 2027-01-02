import { useRef, useState } from 'react';
import { VoiceSettings } from './speech';
import { CourseList } from './course-list';
import type { Brief, Draft, Lesson } from '../topic';
import type { Document } from '../projects';
import { Field, Help, Modal, Select, Working } from './controls';
import { readPlayerZip } from './import-course';
import { MAX_ARCHIVE_BYTES } from '../../../src/course/archive';
import {
  blank,
  download,
  overviewErrors,
  port,
  questions,
  stationFor,
  type State,
  type Question,
} from './model';
import { slug } from '../document';
import { api, createProject, describe, preferences, rememberConnection, type Connection } from './workspace';
import type { ChangePlan } from './islands';
import { CourseCard } from './review';

export function Settings({
  state,
  voices = false,
  done,
  close,
}: {
  state: State;
  voices?: boolean;
  done: (value: Connection | Pick<State, 'speech'>, warning: string) => void;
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
  const [voice, showVoice] = useState(voices);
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
    <Modal title="Settings" close={close}>
      <div className="tabs">
        <button disabled={busy} aria-pressed={!voice} onClick={() => showVoice(false)}>
          Course writer
        </button>
        <button disabled={busy} aria-pressed={voice} onClick={() => showVoice(true)}>
          Voices
        </button>
      </div>
      {voice ? (
        <VoiceSettings state={state} done={done} />
      ) : (
        <>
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
                <button
                  type="button"
                  className="text danger"
                  disabled={busy}
                  onClick={() => void submit(true)}
                >
                  Clear settings
                </button>
              )}
            </div>
          </form>
        </>
      )}
    </Modal>
  );
}

function AnswerSummary({ label, q }: { label: string; q: Question }) {
  return (
    <div className="answer-summary">
      <b>
        {label} · {questions[q.type]}
      </b>
      {q.type === 'scenario' && <p>{q.situation}</p>}
      <p>{q.prompt}</p>
      {'options' in q &&
        q.options.map((o) => (
          <div key={o.id}>
            {(q.type === 'multi' ? q.answers.includes(o.id) : q.answer === o.id) ? '✓ ' : '• '}
            {o.text}
          </div>
        ))}
      {q.type === 'ordering' && (
        <ol>
          {q.items.map((o) => (
            <li key={o.id}>{o.text}</li>
          ))}
        </ol>
      )}
      {q.type === 'matching' &&
        q.pairs.map((p) => (
          <div key={p.left.id}>
            {p.left.text} → {p.right.text}
          </div>
        ))}
      {q.type === 'numeric' && (
        <div>
          Answer: {q.answer} {q.unit} ± {q.tolerance}
        </div>
      )}
      <p>Correct: {q.explain.correct}</p>
      <p>Try again: {q.explain.wrong}</p>
      {q.hints && <p>Hints: {q.hints.join(' · ')}</p>}
    </div>
  );
}

function LessonSummary({ lesson, compare }: { lesson: Lesson; compare?: Lesson }) {
  return (
    <div>
      {lesson.welcome !== compare?.welcome && <p>{lesson.welcome}</p>}
      {lesson.sections.map(
        (s, i) =>
          JSON.stringify(s) !== JSON.stringify(compare?.sections[i]) && (
            <p key={i}>
              <b>{s.title}</b> {s.text}
              {s.explorer && (
                <span>
                  {' '}
                  · 3D lesson: {s.explorer.title} ({s.explorer.steps.length} steps)
                </span>
              )}
              {s.diagram && (
                <span>
                  {' '}
                  · Diagram: {s.diagram.alt} ({s.diagram.steps.length} steps)
                </span>
              )}
            </p>
          ),
      )}
      {lesson.tasks.map((t, i) => {
        const prior = compare?.tasks[i];
        return (
          <div key={t.goal}>
            {t.dialogue !== prior?.dialogue && <p>Dialogue: {t.dialogue}</p>}
            {JSON.stringify(t.practice) !== JSON.stringify(prior?.practice) && (
              <AnswerSummary label="Practice" q={t.practice} />
            )}
            {JSON.stringify(t.trial) !== JSON.stringify(prior?.trial) && (
              <AnswerSummary label="Trial" q={t.trial} />
            )}
          </div>
        );
      })}
    </div>
  );
}

export function Proposal({
  brief,
  draft,
  before,
  replacement,
  feedback,
  apply,
  close,
}: {
  brief?: Brief;
  draft?: Draft;
  before?: Document;
  replacement?: Draft;
  feedback?: string;
  apply: () => void;
  close: () => void;
}) {
  return (
    <Modal title={feedback ? 'Course feedback' : 'Review the suggestion'} close={close} wide>
      {feedback ? (
        <p className="prose">{feedback}</p>
      ) : replacement && before?.draft ? (
        replacement.lessons.map((l, i) => {
          const old = before.draft!.lessons[i];
          return JSON.stringify(l) === JSON.stringify(old) ? null : (
            <div key={l.island}>
              <h3>{l.title}</h3>
              <div className="compare">
                <div>
                  <b>Before</b>
                  <LessonSummary lesson={old} compare={l} />
                </div>
                <div>
                  <b>After</b>
                  <LessonSummary lesson={l} compare={old} />
                </div>
              </div>
            </div>
          );
        })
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
            {before?.draft && draft && (
              <p className="problem">
                Check the changes below. Applying them replaces the displayed lesson changes, including your
                edits. The previous version stays in history.
              </p>
            )}
            {draft && draft.briefing !== before?.draft?.briefing && (
              <p>
                {before?.draft && (
                  <>
                    Before: {before.draft.briefing}
                    <br />
                    After:{' '}
                  </>
                )}
                {draft.briefing}
              </p>
            )}
            {brief.route.map((stop, i) => (
              <div key={stop.island} className="proposed">
                <h3>
                  {i + 1}. {port(stop.island).name}
                </h3>
                {before && !draft && JSON.stringify(before.brief.route[i]) !== JSON.stringify(stop) && (
                  <>
                    <b>Before</b>
                    {before.brief.route[i]?.goals.map((g) => (
                      <p key={g.id}>
                        {g.objective} · {g.guidance} · {questions[g.activity]} · {g.site ?? g.npc}{' '}
                        {g.puzzle?.difficulty}
                      </p>
                    ))}
                    <b>After</b>
                  </>
                )}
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
                    {before?.draft?.lessons[i] ? (
                      <div className="compare">
                        <div>
                          <b>Before</b>
                          <LessonSummary lesson={before.draft.lessons[i]} />
                        </div>
                        <div>
                          <b>After</b>
                          <LessonSummary lesson={draft.lessons[i]} />
                        </div>
                      </div>
                    ) : (
                      <LessonSummary lesson={draft.lessons[i]} />
                    )}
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
        {!feedback && (
          <button onClick={apply}>
            {before?.draft && draft ? 'Replace with reviewed suggestion' : 'Use suggestion'}
          </button>
        )}
        <button className="quiet" onClick={close}>
          {feedback ? 'Done' : 'Discard'}
        </button>
      </div>
    </Modal>
  );
}
export function Library({
  state,
  agent,
  configure,
  refresh,
}: {
  state: State;
  agent: () => void;
  configure: () => void;
  refresh: () => Promise<void>;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [importError, setImportError] = useState('');
  async function importCourse(source: File) {
    setImportError('');
    wait(true);
    try {
      const zip = /\.zip$/i.test(source.name);
      if (source.size > (zip ? MAX_ARCHIVE_BYTES : 8 * 1024 * 1024))
        throw new Error('Choose a JSON file under 8 MiB or a ZIP under 64 MiB.');
      const input = zip
        ? readPlayerZip(new Uint8Array(await source.arrayBuffer()))
        : JSON.parse(await source.text());
      await createProject({ document: input });
    } catch (e) {
      setImportError(
        e instanceof SyntaxError
          ? 'This is not a valid JSON file. Choose a saved course plan, draft or topic.json.'
          : `Cannot open this course. ${describe(e)}`,
      );
    } finally {
      wait(false);
    }
  }
  const [idea, setIdea] = useState<boolean | null>(null);
  const expanded = idea ?? !!state.ai;
  const [prompt, type] = useState('');
  const [naming, name] = useState(false);
  const [title, setTitle] = useState('');
  const [audience, setAudience] = useState('');
  const [difficulty, setDifficulty] = useState('');
  const [duration, setDuration] = useState('');
  const [islands, setIslands] = useState('');
  function revealIdea() {
    requestAnimationFrame(() => {
      const target =
        document.querySelector<HTMLElement>('.starts + div textarea') ??
        document.querySelector<HTMLElement>('.starts + div button');
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: 'center' });
    });
  }
  const [cli, setCli] = useState(false);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [suggestion, propose] = useState<Brief | null>(null);
  async function start(kind: 'ai' | 'apply' | 'example' | 'manual') {
    fail('');
    wait(true);
    try {
      if (kind === 'ai') {
        const details = [
          audience && `Audience: ${audience}`,
          difficulty && `Difficulty: ${difficulty}`,
          duration && `Total time: ${duration} minutes`,
          islands && `Use exactly ${islands} islands`,
        ];
        const data = await api<{ brief: Brief }>('idea', {
          ...(cli ? { writer: 'cli' } : state.ai),
          prompt: [prompt, ...details].filter(Boolean).join('\n'),
        });
        propose(data.brief);
      } else if (kind === 'example') await createProject({ kind: 'example' });
      else
        await createProject({
          document:
            kind === 'apply' && suggestion
              ? suggestion
              : { ...blank(), title: title.trim(), id: slug(title) },
        });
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
        <button className="quiet push" disabled={busy} onClick={() => file.current?.click()}>
          Open course
        </button>
        <button className="quiet" onClick={agent}>
          ✧ Use my agent
        </button>
        <input
          type="file"
          hidden
          ref={file}
          aria-label="Open course file"
          accept=".json,.zip,application/json,application/zip"
          onChange={(e) => {
            const selected = e.currentTarget.files?.[0];
            e.currentTarget.value = '';
            if (selected) void importCourse(selected);
          }}
        />
        <button
          className="quiet"
          onClick={() => {
            setIdea(null);
            configure();
          }}
        >
          Settings
        </button>
      </div>
      <p className="note">
        Open a Studio backup, plan, draft or game ZIP as an editable copy. A player ZIP won’t restore private
        notes or recordings.
      </p>
      {importError && (
        <p role="alert" className="problem">
          {importError}
        </p>
      )}
      <CourseList state={state} refresh={refresh} />
      <section>
        <h2>{projects.length ? 'Start a new course' : 'Choose a starting point'}</h2>
        <p className="note">
          Plan a route, give each island a lesson, then play your course. Each new course has its own local
          project.
        </p>
        <div className="starts">
          <button
            aria-expanded={expanded}
            onClick={() => {
              setIdea(!expanded);
              if (!expanded) revealIdea();
            }}
          >
            <span className="eyebrow">✧ &nbsp; AI</span>
            <b>Start with an idea</b>
            <small>Describe what you want to teach.</small>
          </button>
          <button disabled={busy} onClick={() => void start('example')}>
            <span className="eyebrow">Example</span>
            <b>Trigonometry at Sea</b>
            <small>Explore the complete eight-island journey in a new copy.</small>
          </button>
          <button disabled={busy} onClick={() => name(true)}>
            <span className="eyebrow">Build It Yourself</span>
            <b>Start from scratch</b>
            <small>Choose the islands and write your own content.</small>
          </button>
        </div>
        {expanded &&
          (state.ai || cli ? (
            <div>
              <div className="row">
                {[
                  [
                    'First steps in fractions',
                    'Teach fractions to beginners with no prior knowledge. Start with sharing a rope equally.',
                  ],
                  [
                    'Coastal navigation',
                    'Teach students to read charts and bearings with a lighthouse survey.',
                  ],
                  ['Water cycle', 'Use island weather to explain evaporation, condensation and rainfall.'],
                ].map(([label, example]) => (
                  <button
                    key={label}
                    className="text"
                    onClick={() => {
                      type(example);
                      revealIdea();
                    }}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <Field
                area
                label="Course idea"
                value={prompt}
                change={type}
                placeholder="Teach beginners to read a nautical chart. Use two islands and a lighthouse puzzle."
              />
              <div className="grid">
                <Field
                  label="Audience (optional)"
                  value={audience}
                  change={setAudience}
                  placeholder="High school students"
                />
                <Select
                  label="Difficulty"
                  value={difficulty}
                  change={setDifficulty}
                  options={[
                    ['', 'Use my idea'],
                    ['Beginner', 'Beginner'],
                    ['Intermediate', 'Intermediate'],
                    ['Advanced', 'Advanced'],
                  ]}
                />
                <Field
                  label="Total minutes (optional)"
                  type="number"
                  min={1}
                  value={duration}
                  change={setDuration}
                />
                <Select
                  label="Number of islands"
                  value={islands}
                  change={setIslands}
                  options={[
                    ['', 'Let AI suggest'],
                    ...courseData.atlas.map((_, i): [string, string] => [String(i + 1), String(i + 1)]),
                  ]}
                />
              </div>
              <p className="note">
                Your idea and the island guide go to{' '}
                {cli || !state.ai ? 'Copilot CLI' : `${new URL(state.ai.endpoint).host} (${state.ai.model})`}.
                This may use credits.
              </p>
              <button
                disabled={
                  busy ||
                  !prompt.trim() ||
                  (!!duration && (!Number.isInteger(Number(duration)) || Number(duration) < 1))
                }
                onClick={() => void start('ai')}
              >
                {busy ? 'Preparing your plan…' : 'Generate course plan'}
              </button>
              {busy && <Working>Planning the island route, objectives and activities…</Working>}
              <button
                className="text"
                disabled={busy}
                onClick={() => {
                  setCli(!cli);
                  revealIdea();
                }}
              >
                {cli ? 'Use AI endpoint' : 'Use Copilot CLI instead'}
              </button>
            </div>
          ) : (
            <div className="row">
              <span>Set an AI endpoint, API key and model ID to generate a plan.</span>
              <button className="quiet" onClick={configure}>
                Open settings
              </button>
              <button
                className="text"
                onClick={() => {
                  setCli(true);
                  revealIdea();
                }}
              >
                Use Copilot CLI instead
              </button>
            </div>
          ))}
        {error && (
          <p role="alert" className="problem">
            {error}
          </p>
        )}
      </section>
      {naming && (
        <Modal title="Name your course" close={() => name(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (title.trim()) void start('manual');
            }}
          >
            <Field label="Course title" required value={title} change={setTitle} />
            <p className="note">
              You can change this later. Studio starts saving when you create the course.
            </p>
            {error && (
              <p role="alert" className="problem">
                {error}
              </p>
            )}
            <button disabled={busy || !title.trim()}>Create course</button>
          </form>
        </Modal>
      )}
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
  apply: (doc: Document, original: Document) => void;
  close: () => void;
}) {
  const [original] = useState(doc);
  const source = !original.draft
    ? original.brief
    : JSON.stringify(original.draft.brief) === JSON.stringify(original.brief)
      ? original.draft
      : original;
  const [raw, set] = useState(JSON.stringify(source, null, 2));
  const [error, fail] = useState('');
  async function load() {
    try {
      const next = await api<Document>('validate', { source: JSON.parse(raw) });
      if (confirm('Replace this plan and draft with the checked content?')) apply(next, original);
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
        <button
          className="quiet"
          onClick={() =>
            download(
              source,
              source === original ? 'studio-course.json' : original.draft ? 'topic.json' : 'brief.json',
            )
          }
        >
          Download JSON
        </button>
      </div>
    </Modal>
  );
}
