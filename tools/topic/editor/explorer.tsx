import { useMemo, useState } from 'react';
import { ExplorerLaunch } from '../../../src/ui/explorer/Launch';
import {
  cueIndex,
  beatLabels,
  workedReview,
  explorerProblem,
  unknowns,
  stages,
  type Explorer,
  type CableExplorer,
  type Unknown,
  type CameraShot,
  type Focus,
  type ConceptCheck,
} from '../../../src/learn/explorer';
import type { Narration } from '../../../src/ui/explorer/transport';
import type { VoiceWordTiming } from '../../../src/audio/voice/player';
import { Field, Order, Select } from './controls';
import { move } from './model';
import { api } from './workspace';
import { selectedVoice, supportsKokoro, type Casting } from '../voices';
import { targetOf } from '../../../src/learn/cable-problem';
import {
  quarters,
  type SeasonsExplorer,
  type SeasonPosition,
  type SeasonStep,
} from '../../../src/learn/seasons';

const focuses: Record<Focus, string> = {
  problem: 'Hide the unknown',
  measure: 'Measure the angle at A',
  choose: 'Choose the ratio',
  substitute: 'Substitute the givens',
  isolate: 'Isolate the unknown',
  calculate: 'Demonstrate calculator keys',
  answer: 'Reveal the result',
  scene: 'Introduce the scene',
  run: 'Trace the run',
  rise: 'Trace the rise',
  cable: 'Trace the cable',
  swap: 'Switch to platform B',
  sin: 'Show sine',
  cos: 'Show cosine',
  tan: 'Show tangent',
  scale: 'Double the triangle',
};
const targets: ConceptCheck['target'][] = [
  'opposite',
  'adjacent',
  'hypotenuse',
  'sin',
  'cos',
  'tan',
  ...unknowns.map((k) => `find-${k}` as const),
];
export function StoryPreview({
  lesson,
  initial,
  voices,
  language,
}: {
  lesson: Explorer;
  initial?: number;
  voices?: Casting;
  language: string;
}) {
  const voice = selectedVoice(voices, 'kokoro', 'Wingman');
  const sample = useMemo<Narration>(() => {
    const clips = new Map<string, Awaited<ReturnType<Narration>>>();
    return async (_, step) => {
      const cached = clips.get(step.say);
      if (cached) return cached;
      const { audio, words } = await api<{ audio: string; words: VoiceWordTiming[] }>('listen', {
        voice,
        text: step.say,
      });
      const result = { url: audio, words };
      clips.set(step.say, result);
      return result;
    };
  }, [voice]);
  const local = !!studio && supportsKokoro(language);
  return (
    <ExplorerLaunch
      lesson={lesson}
      initial={initial}
      sample={local ? sample : undefined}
      label={local ? '▶ Preview 3D · Free Kokoro' : '▶ Preview 3D · Captions'}
    />
  );
}

export function StoryEditor({
  lesson,
  change,
  voices,
  language,
}: {
  lesson?: Explorer;
  change: (lesson?: Explorer) => void;
  voices?: Casting;
  language: string;
}) {
  const [index, pick] = useState(0);
  if (!lesson)
    return (
      <div className="row">
        {courseData.explorers.map((template) => (
          <button
            key={template.model}
            className="quiet"
            onClick={() => {
              pick(0);
              change(structuredClone(template));
            }}
          >
            + Add 3D lesson · {template.model === 'cable' ? 'Canopy cable' : 'Seasons'} template
          </button>
        ))}
      </div>
    );
  const i = Math.min(index, lesson.steps.length - 1);
  if (lesson.model === 'seasons')
    return (
      <SeasonEditor lesson={lesson} change={change} i={i} pick={pick} voices={voices} language={language} />
    );
  const step = lesson.steps[i];
  const labels = beatLabels(step.focus);
  const update = (edit: (copy: CableExplorer) => void) => {
    const copy = structuredClone(lesson);
    edit(copy);
    change(copy);
  };
  const problem = explorerProblem(lesson);
  const valid =
    !problem &&
    lesson.steps.every((s) => s.say.trim() && s.title.trim()) &&
    lesson.run > 0 &&
    lesson.rise > 0;
  return (
    <details className="sheet">
      <summary>
        Concept Explorer · {lesson.steps.length} scenes · {lesson.checks.length} challenges
      </summary>
      <p className="note">
        Start with a problem. Show one idea per scene. Wingman reads the narration. The animation starts when
        he says the cue phrase.
      </p>
      <Field label="3D lesson title" value={lesson.title} change={(title) => change({ ...lesson, title })} />
      <div className="grid">
        {(['run', 'rise'] as const).map((key) => (
          <Field
            key={key}
            label={key === 'run' ? 'Horizontal run (m)' : 'Vertical rise (m)'}
            type="number"
            min={1}
            max={100}
            value={lesson[key]}
            change={(v) => change({ ...lesson, [key]: Number(v) })}
          />
        ))}
      </div>
      <small>After changing lengths, check every spoken number, question and explanation.</small>
      {lesson.steps.some((s) => stages.some((stage) => stage === s.focus)) && (
        <Select
          label="Worked example · missing value"
          value={lesson.unknown ?? 'adjacent'}
          options={unknowns.map((k) => [k, k])}
          change={(unknown) => change({ ...lesson, unknown })}
        />
      )}
      <Select
        label="Storyboard step"
        value={String(i)}
        options={lesson.steps.map((s, n) => [String(n), `${n + 1}. ${s.title}`])}
        change={(v) => pick(Number(v))}
      />
      <Field
        label="Step title"
        value={step.title}
        change={(v) =>
          update((c) => {
            c.steps[i].title = v;
          })
        }
      />
      <Select
        label="Visual action"
        options={Object.entries(focuses).map(([k, v]) => [k as Focus, v])}
        value={step.focus}
        change={(v) =>
          update((c) => {
            const current = c.steps[i];
            current.focus = v;
            delete current.beats;
            if (v === 'measure') current.beats = beatLabels(v).map(() => '');
            if (v !== 'problem') {
              delete current.origin;
              delete current.unknown;
            }
          })
        }
      />
      {step.focus === 'problem' && (
        <>
          <Select<Unknown | ''>
            label="Missing value for this example"
            value={step.unknown ?? ''}
            options={[['', 'Use lesson default'], ...unknowns.map((k) => [k, k] as const)]}
            change={(v) =>
              update((c) => {
                if (v) c.steps[i].unknown = v;
                else delete c.steps[i].unknown;
              })
            }
          />
          <Field
            label="Where do the known values come from?"
            value={step.origin}
            change={(v) =>
              update((c) => {
                c.steps[i].origin = v || undefined;
              })
            }
          />
        </>
      )}
      <Field
        label="Step narration"
        area
        value={step.say}
        change={(v) =>
          update((c) => {
            c.steps[i].say = v;
          })
        }
      />
      {step.focus === 'calculate' && (
        <label className="check">
          <input
            type="checkbox"
            checked={!!step.beats}
            onChange={(e) =>
              update((c) => {
                if (e.target.checked) c.steps[i].beats = labels.map(() => '');
                else delete c.steps[i].beats;
              })
            }
          />{' '}
          Match each key to a spoken phrase
        </label>
      )}
      {step.beats && (
        <div className="sheet">
          <p className="note">Use a different phrase from the narration for each action, in order.</p>
          {labels.map((label, n) => (
            <Field
              key={label}
              label={`${n + 1}. ${label}`}
              value={step.beats?.[n]}
              change={(v) =>
                update((c) => {
                  c.steps[i].beats![n] = v;
                })
              }
            />
          ))}
        </div>
      )}
      <Field
        label="Cue phrase (optional)"
        value={step.cue}
        error={cueIndex(step) < 0 ? 'Use words from the narration.' : undefined}
        change={(v) =>
          update((c) => {
            c.steps[i].cue = v || undefined;
          })
        }
      />
      <Select<CameraShot | ''>
        label="Camera at cue"
        help="Automatic starts straight on, turns toward B when you switch platforms and returns to the front for measurements. Choose a view to override this step."
        options={[
          ['', 'Automatic'],
          ['front', 'Front view'],
          ['scenic', '3D view'],
          ['left', 'From the left'],
          ['right', 'From the right'],
        ]}
        value={step.camera ?? ''}
        change={(shot) =>
          update((c) => {
            if (shot) c.steps[i].camera = shot;
            else delete c.steps[i].camera;
          })
        }
      />
      <label className="check">
        <input
          type="checkbox"
          checked={!!step.hold}
          onChange={(e) =>
            update((c) => {
              c.steps[i].hold = e.target.checked;
            })
          }
        />{' '}
        Wait for the learner after this step
      </label>
      <div className="row">
        <Order
          label="step"
          i={i}
          count={lesson.steps.length}
          move={(to) => {
            update((c) => move(c.steps, i, to));
            pick(to);
          }}
        />
        <button
          className="quiet"
          disabled={lesson.steps.length >= 20}
          onClick={() => {
            update((c) => c.steps.splice(i + 1, 0, { title: 'New step', focus: 'scene', say: '' }));
            pick(i + 1);
          }}
        >
          + Add step
        </button>
        <button
          className="text danger"
          disabled={lesson.steps.length === 1}
          onClick={() => update((c) => c.steps.splice(i, 1))}
        >
          Remove step
        </button>
      </div>
      {valid ? (
        <StoryPreview lesson={lesson} initial={i} voices={voices} language={language} />
      ) : (
        <p className="problem">
          {problem ?? 'Finish the storyboard and check the measurements before previewing.'}
        </p>
      )}
      <h3>Practice and independent checks</h3>
      {workedReview(lesson).map((warning) => (
        <p key={warning} className="note">
          {warning}
        </p>
      ))}
      <small>The first half shows hints. The rest waits for a wrong answer before offering help.</small>
      {lesson.checks.map((q, n) => (
        <details className="sheet" key={n}>
          <summary>
            {n < Math.ceil(lesson.checks.length / 2) ? 'Try it' : 'Prove it'} · {q.prompt}
          </summary>
          <Field
            area
            label="Challenge question"
            value={q.prompt}
            change={(v) =>
              update((c) => {
                c.checks[n].prompt = v;
              })
            }
          />
          <Select
            label="Challenge target"
            value={q.target}
            options={targets.map((k) => [k, k.replace('find-', 'Calculate ')])}
            change={(v) =>
              update((c) => {
                const check = c.checks[n];
                check.target = v;
                if (targetOf(check)) {
                  delete check.scale;
                  check.angle ??= 60;
                  check.cable ??= 14;
                } else {
                  delete check.angle;
                  delete check.cable;
                }
              })
            }
          />
          <Select
            label="Reference platform"
            options={[
              ['A', 'A · Lower'],
              ['B', 'B · Upper'],
            ]}
            value={q.upper ? 'B' : 'A'}
            change={(v) =>
              update((c) => {
                c.checks[n].upper = v === 'B';
              })
            }
          />
          {targetOf(q) ? (
            <div className="grid">
              <Field
                label="Reference angle (°)"
                type="number"
                min={10}
                max={75}
                value={q.angle}
                change={(v) =>
                  update((c) => {
                    c.checks[n].angle = Number(v);
                  })
                }
              />
              <Field
                label="Cable length (m)"
                type="number"
                min={1}
                max={100}
                value={q.cable}
                change={(v) =>
                  update((c) => {
                    c.checks[n].cable = Number(v);
                  })
                }
              />
            </div>
          ) : (
            <Select
              label="Size"
              value={String(q.scale ?? 1)}
              options={['1', '2', '3'].map((v) => [v, `${v}×`])}
              change={(v) =>
                update((c) => {
                  c.checks[n].scale = Number(v);
                })
              }
            />
          )}
          <Field
            label="Hint"
            value={q.hint}
            change={(v) =>
              update((c) => {
                c.checks[n].hint = v;
              })
            }
          />
          <Field
            label="Solution"
            value={q.explain}
            change={(v) =>
              update((c) => {
                c.checks[n].explain = v;
              })
            }
          />
          <Order
            label="challenge"
            i={n}
            count={lesson.checks.length}
            move={(to) => update((c) => move(c.checks, n, to))}
          />
          <button
            className="quiet"
            disabled={lesson.checks.length >= 12}
            onClick={() => update((c) => c.checks.splice(n + 1, 0, structuredClone(q)))}
          >
            Copy challenge
          </button>
          <button
            className="text danger"
            disabled={lesson.checks.length <= 2}
            onClick={() => update((c) => c.checks.splice(n, 1))}
          >
            Remove challenge
          </button>
        </details>
      ))}
      <RemoveLesson remove={() => change()} />
    </details>
  );
}

function RemoveLesson({ remove }: { remove: () => void }) {
  return (
    <button
      className="text danger"
      onClick={() => {
        if (confirm('Remove the 3D lesson and its challenges from this page?')) remove();
      }}
    >
      Remove 3D lesson
    </button>
  );
}

function PositionFields({
  value,
  change,
}: {
  value: SeasonPosition;
  change: (edit: Partial<SeasonPosition>) => void;
}) {
  return (
    <div className="grid">
      <Select
        label="Orbit position"
        value={String(value.phase)}
        options={[...quarters, 'March · next year'].map((name, i) => [String(i * 90), name])}
        change={(v) => change({ phase: Number(v) })}
      />
      <Field
        label="Axial tilt (°)"
        type="number"
        min={0}
        max={30}
        value={value.tilt}
        change={(v) => change({ tilt: Number(v) })}
      />
    </div>
  );
}

function SeasonEditor({
  lesson,
  change,
  i,
  pick,
  voices,
  language,
}: {
  lesson: SeasonsExplorer;
  change: (lesson?: Explorer) => void;
  i: number;
  pick: (i: number) => void;
  voices?: Casting;
  language: string;
}) {
  const step = lesson.steps[i];
  const update = (edit: (copy: SeasonsExplorer) => void) => {
    const copy = structuredClone(lesson);
    edit(copy);
    change(copy);
  };
  const editStep = (patch: Partial<SeasonStep>) => update((copy) => Object.assign(copy.steps[i], patch));
  const error = explorerProblem(lesson);
  return (
    <details className="sheet">
      <summary>
        Concept Explorer · Seasons · {lesson.steps.length} scenes · {lesson.checks.length} challenges
      </summary>
      <Field label="3D lesson title" value={lesson.title} change={(title) => change({ ...lesson, title })} />
      <Field
        label="Port latitude north and south (°)"
        type="number"
        min={1}
        max={60}
        value={lesson.latitude}
        change={(v) => change({ ...lesson, latitude: Number(v) })}
      />
      <p className="note">
        The model calculates daylight and noon Sun height. Check the narration and feedback after changing the
        ports, tilt or date.
      </p>
      <Select
        label="Storyboard step"
        value={String(i)}
        options={lesson.steps.map((s, n) => [String(n), `${n + 1}. ${s.title}`])}
        change={(v) => pick(Number(v))}
      />
      <Field label="Step title" value={step.title} change={(title) => editStep({ title })} />
      <Select<SeasonStep['focus']>
        label="Visual action"
        value={step.focus}
        options={[
          ['axis', 'Show the axis'],
          ['spin', 'Follow one rotation'],
          ['orbit', 'Follow the orbit'],
          ['sunlight', 'Compare light beams'],
        ]}
        change={(focus) => editStep({ focus })}
      />
      <PositionFields value={step} change={editStep} />
      <Field label="Step narration" area value={step.say} change={(say) => editStep({ say })} />
      <Field
        label="Cue phrase (optional)"
        value={step.cue}
        change={(cue) => editStep({ cue: cue || undefined })}
      />
      <label className="check">
        <input type="checkbox" checked={!!step.hold} onChange={(e) => editStep({ hold: e.target.checked })} />{' '}
        Wait for the learner after this step
      </label>
      <div className="row">
        <Order
          label="step"
          i={i}
          count={lesson.steps.length}
          move={(to) => {
            update((c) => move(c.steps, i, to));
            pick(to);
          }}
        />
        <button
          className="quiet"
          disabled={lesson.steps.length >= 20}
          onClick={() => {
            update((c) => c.steps.splice(i + 1, 0, structuredClone(step)));
            pick(i + 1);
          }}
        >
          Copy step
        </button>
        <button
          className="text danger"
          disabled={lesson.steps.length <= 1}
          onClick={() => update((c) => c.steps.splice(i, 1))}
        >
          Remove step
        </button>
      </div>
      {!error &&
      lesson.latitude >= 1 &&
      lesson.latitude <= 60 &&
      lesson.steps.every((s) => s.say.trim() && s.title.trim() && s.tilt >= 0 && s.tilt <= 30) &&
      lesson.checks.every((c) => c.tilt >= 0 && c.tilt <= 30) ? (
        <StoryPreview lesson={lesson} initial={i} voices={voices} language={language} />
      ) : (
        <p className="problem">{error ?? 'Complete each step and check latitude and tilt.'}</p>
      )}
      <h3>Practice and independent checks</h3>
      {workedReview(lesson).map((w) => (
        <p className="note" key={w}>
          {w}
        </p>
      ))}
      {lesson.checks.map((q, n) => (
        <details className="sheet" key={n}>
          <summary>
            {n < Math.ceil(lesson.checks.length / 2) ? 'Try it' : 'Prove it'} · {q.prompt}
          </summary>
          <PositionFields value={q} change={(patch) => update((c) => Object.assign(c.checks[n], patch))} />
          <Select<typeof q.target>
            label="Compare"
            value={q.target}
            options={[
              ['daylight', 'Daylight hours'],
              ['noon', 'Noon Sun height'],
            ]}
            change={(v) => update((c) => (c.checks[n].target = v))}
          />
          {(['prompt', 'hint', 'explain'] as const).map((k) => (
            <Field
              key={k}
              area
              label={{ prompt: 'Challenge question', hint: 'Hint', explain: 'Explanation' }[k]}
              value={q[k]}
              change={(v) => update((c) => (c.checks[n][k] = v))}
            />
          ))}
          <Order
            label="challenge"
            i={n}
            count={lesson.checks.length}
            move={(to) => update((c) => move(c.checks, n, to))}
          />
          <button
            className="quiet"
            disabled={lesson.checks.length >= 12}
            onClick={() => update((c) => c.checks.splice(n + 1, 0, structuredClone(q)))}
          >
            Copy challenge
          </button>
          <button
            className="text danger"
            disabled={lesson.checks.length <= 2}
            onClick={() => update((c) => c.checks.splice(n, 1))}
          >
            Remove challenge
          </button>
        </details>
      ))}
      <RemoveLesson remove={() => change()} />
    </details>
  );
}
