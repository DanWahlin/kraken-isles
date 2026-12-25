import { useState } from 'react';
import { CourseAbout } from '../../../src/ui/components/CourseAbout';
import { Rich } from '../../../src/ui/components/Rich';
import { SightTriangle } from '../../../src/ui/learn/SightTriangle';
import type { Brief, Draft, Lesson } from '../topic';
import { Face, Field, Help, Modal, Scene, Select } from './controls';
import { Route, Readings } from './islands';
import { checklist, port, stationFor, questions, type Goal, type Stop, type Task } from './model';
import { Figure, QuestionEditor, TryQuestion } from './questions';

export function CourseCard({ brief, compact = false }: { brief: Brief; compact?: boolean }) {
  const learn = [
    ...new Set(brief.route.flatMap((s) => s.goals.map((g) => g.objective).filter(Boolean))),
  ].slice(0, 6);
  return (
    <div className="playerCard">
      {brief.route.length > 0 && <Scene id={brief.route[0].island} />}
      <div className="inside">
        <span className="eyebrow">
          {brief.route.length} {brief.route.length === 1 ? 'island' : 'islands'} · {brief.language}
        </span>
        <h2>{brief.title || 'Your course title'}</h2>
        <p>{compact ? brief.tagline : brief.description}</p>
        <CourseAbout compact={compact} about={{ why: brief.why, learn, audience: brief.audience }} />
      </div>
    </div>
  );
}

const views = ['Course card', 'Introduction', 'Dialogue', 'Lesson', 'Practice', 'Trial'] as const;
type View = (typeof views)[number];
export function Preview({
  brief,
  draft,
  index,
  goal,
  initial,
  close,
}: {
  brief: Brief;
  draft?: Draft;
  index: number;
  goal: number;
  initial: View;
  close: () => void;
}) {
  const [page, setPage] = useState<View>(initial);
  const [i, pick] = useState(index);
  const [j, select] = useState(goal);
  const [n, section] = useState(0);
  const s = brief.route[i];
  const l = draft?.lessons[i];
  const t = l?.tasks[j];
  const g = s?.goals[j];
  const lesson = l?.sections[n];
  const person = s && port(s.island).instructors.find((a) => a.id === g?.npc);
  return (
    <Modal title="Player preview" close={close}>
      <Select
        label="Preview"
        options={views.slice(0, draft ? 6 : 2).map((v) => [v, v])}
        value={page}
        change={setPage}
      />
      {page === 'Course card' ? (
        <CourseCard brief={brief} compact />
      ) : page === 'Introduction' ? (
        <>
          <CourseCard brief={brief} />
          {draft && (
            <p>
              <b>Juno:</b> {draft.briefing}
            </p>
          )}
        </>
      ) : (
        s &&
        l && (
          <>
            <Select
              label="Island"
              options={brief.route.map((r, k) => [String(k), port(r.island).name])}
              value={String(i)}
              change={(v) => {
                pick(Number(v));
                section(0);
                select(0);
              }}
            />
            {page === 'Lesson' && lesson ? (
              <>
                <Select
                  label="Lesson page"
                  options={l.sections.map((a, k) => [String(k), `${k + 1}. ${a.title}`])}
                  value={String(n)}
                  change={(v) => section(Number(v))}
                />
                <div className="paper">
                  <h3>{lesson.title}</h3>
                  <p>
                    <Rich text={lesson.text} />
                  </p>
                  {lesson.figure && <SightTriangle key={`${i}-${n}`} figure={lesson.figure} practice />}
                </div>
              </>
            ) : (
              t && (
                <>
                  <Select
                    label="Learning objective"
                    options={s.goals.map((a, k) => [String(k), a.objective])}
                    value={String(j)}
                    change={(v) => select(Number(v))}
                  />
                  {page === 'Dialogue' ? (
                    <div className="playerCard">
                      <Scene id={s.island} />
                      <div className="inside">
                        <Face id={g.npc} />
                        <h3>{person?.name}</h3>
                        <Rich text={t.dialogue} />
                      </div>
                    </div>
                  ) : (
                    <TryQuestion
                      key={`${page}-${i}-${j}`}
                      question={page === 'Practice' ? t.practice : t.trial}
                      goal={page === 'Practice' ? g : undefined}
                    />
                  )}
                </>
              )
            )}
          </>
        )
      )}
    </Modal>
  );
}

type Change = (fn: (d: Draft) => void) => void;
function LessonPages({ lesson, update }: { lesson: Lesson; update: (fn: (l: Lesson) => void) => void }) {
  return (
    <>
      <div className="grid">
        <Field
          label="Lesson title"
          value={lesson.title}
          change={(v) =>
            update((l) => {
              l.title = v;
            })
          }
        />
        <Field
          type="number"
          min={1}
          label="Minutes"
          value={lesson.minutes}
          change={(v) =>
            update((l) => {
              l.minutes = Number(v);
            })
          }
        />
      </div>
      <Field
        area
        label="Wingman’s arrival message"
        help="Tell the player where to go and who to meet first."
        value={lesson.welcome}
        change={(v) =>
          update((l) => {
            l.welcome = v;
          })
        }
      />
      <p className="note">
        Write at least five short pages, including a worked example. Use a different title for each page.
      </p>
      {lesson.sections.map((s, i) => (
        <details key={i} className="sheet">
          <summary>
            {i + 1}. {s.title || 'Untitled page'}
          </summary>
          <Field
            label="Page title"
            value={s.title}
            change={(v) =>
              update((l) => {
                l.sections[i].title = v;
              })
            }
          />
          <Field
            area
            label="Lesson text"
            value={s.text}
            change={(v) =>
              update((l) => {
                l.sections[i].text = v;
              })
            }
          />
          <Figure
            value={s.figure}
            change={(v) =>
              update((l) => {
                l.sections[i].figure = v;
              })
            }
          />
          {lesson.sections.length > 5 && (
            <button
              className="text danger"
              disabled={lesson.tasks.some((t) => t.section === i + 1)}
              onClick={() =>
                update((l) => {
                  l.sections.splice(i, 1);
                  for (const t of l.tasks) if (t.section > i + 1) t.section--;
                })
              }
            >
              Remove page
            </button>
          )}
        </details>
      ))}
      <button className="quiet" onClick={() => update((l) => l.sections.push({ title: '', text: '' }))}>
        + Add page
      </button>
      <details className="sheet">
        <summary>Glossary · {lesson.glossary.length}</summary>
        {lesson.glossary.map((g, i) => (
          <div className="grid" key={i}>
            <Field
              label="Term"
              value={g.term}
              change={(v) =>
                update((l) => {
                  l.glossary[i].term = v;
                })
              }
            />
            <Field
              label="Definition"
              value={g.definition}
              change={(v) =>
                update((l) => {
                  l.glossary[i].definition = v;
                })
              }
            />
            {lesson.glossary.length > 1 && (
              <button className="text danger" onClick={() => update((l) => l.glossary.splice(i, 1))}>
                Remove term
              </button>
            )}
          </div>
        ))}
        <button
          className="quiet"
          onClick={() => update((l) => l.glossary.push({ term: '', definition: '' }))}
        >
          + Add term
        </button>
      </details>
    </>
  );
}
function Dialogue({
  s,
  g,
  task,
  lesson,
  update,
}: {
  s: Stop;
  g: Goal;
  task: Task;
  lesson: Lesson;
  update: (fn: (g: Goal, t: Task) => void) => void;
}) {
  const p = port(s.island);
  const station = stationFor(s, g);
  const choices: [string, string][] = [];
  for (const n of p.instructors) {
    if (!g.puzzle) choices.push([n.id, n.name]);
    const sites = g.puzzle
      ? p.stations.filter(
          (a) =>
            a.mechanics.includes(g.puzzle!.mechanic) &&
            (!a.positions || a.site === g.site) &&
            !s.goals.some((x) => x !== g && x.puzzle && x.site === a.site),
        )
      : [...p.sites, ...p.stations];
    for (const site of sites.filter((a) => a.npc === n.id)) {
      const key = `${n.id}:${site.site}`;
      if (!choices.some(([k]) => k === key))
        choices.push([
          key,
          `${n.name} · ${p.stations.find((a) => a.site === site.site)?.label ?? site.site}`,
        ]);
    }
  }
  return (
    <>
      <Field
        area
        label="Learning objective"
        value={g.objective}
        change={(v) =>
          update((x) => {
            x.objective = v;
          })
        }
      />
      <Select
        label="Instructor and location"
        help="Only compatible locations are listed. If you change the instructor, check the arrival message and dialogue."
        value={g.site ? `${g.npc}:${g.site}` : g.npc}
        options={choices}
        change={(v) =>
          update((x) => {
            [x.npc, x.site] = v.split(':');
          })
        }
      />
      <Select
        label="Supporting lesson page"
        help="Choose the lesson page that explains this answer. The player can review it in the Logbook."
        value={String(task.section)}
        options={lesson.sections.map((a, i) => [String(i + 1), `${i + 1}. ${a.title}`])}
        change={(v) =>
          update((_, t) => {
            t.section = Number(v);
          })
        }
      />
      <Field
        area
        label="Spoken dialogue"
        value={task.dialogue}
        change={(v) =>
          update((_, t) => {
            t.dialogue = v;
          })
        }
      />
      {station && g.puzzle && (
        <p className="note">
          {station.label} · {station.effect} · {questions[g.activity]}
        </p>
      )}
      {g.puzzle?.mechanic === 'measurement' && (
        <Readings
          puzzle={g.puzzle}
          change={(puzzle) =>
            update((x) => {
              x.puzzle = puzzle;
            })
          }
        />
      )}
      <Field
        area
        label="Instructions for future drafts"
        help="Give the lesson writer a specific example or teaching constraint. These notes are not shown to players."
        value={g.guidance}
        change={(v) =>
          update((x) => {
            x.guidance = v.trim() ? v : undefined;
          })
        }
      />
    </>
  );
}
export function Review({
  draft,
  index,
  select,
  change,
  regenerate,
}: {
  draft: Draft;
  index: number;
  select: (i: number) => void;
  change: Change;
  regenerate?: () => void;
}) {
  const [tab, setTab] = useState<'Lesson' | 'Dialogue' | 'Practice' | 'Trial'>('Lesson');
  const [j, setGoal] = useState(0);
  const [preview, show] = useState(false);
  const [intro, setIntro] = useState(!draft.briefing);
  const lesson = draft.lessons[index];
  const progress = draft.lessons.map((_, i) => checklist(draft, i));
  const stop = draft.brief.route[index];
  const selected = Math.min(j, stop.goals.length - 1);
  const g = stop.goals[selected];
  const task = lesson.tasks[selected];
  const update = (fn: (g: Goal, t: Task) => void) =>
    change((d) => fn(d.brief.route[index].goals[selected], d.lessons[index].tasks[selected]));
  const kind = tab === 'Trial' ? 'trial' : 'practice';
  return (
    <Route
      review={progress.map((item) => {
        const count = Object.values(item).filter(Boolean).length;
        return count === 4 ? '✓ All sections filled' : `${count} of 4 sections filled`;
      })}
      brief={draft.brief}
      index={index}
      select={(i) => {
        setGoal(0);
        select(i);
      }}
    >
      <div className="line">
        <strong>
          {lesson.title} · {lesson.minutes} min
        </strong>
        <button className="quiet" onClick={() => show(true)}>
          Player preview
        </button>
      </div>
      {index === 0 && (
        <details className="sheet" open={intro} onToggle={(e) => setIntro(e.currentTarget.open)}>
          <summary>Juno’s introduction</summary>
          <Field
            label="Welcome aboard"
            area
            value={draft.briefing}
            change={(v) =>
              change((d) => {
                d.briefing = v;
              })
            }
          />
        </details>
      )}
      <div className="tabs">
        {(['Lesson', 'Dialogue', 'Practice', 'Trial'] as const).map((v) => (
          <button key={v} aria-pressed={v === tab} onClick={() => setTab(v)}>
            {progress[index][v] && <span aria-hidden="true">✓ </span>}
            {v}
          </button>
        ))}
      </div>
      {tab !== 'Lesson' && (
        <Select
          label="Learning objective"
          value={String(selected)}
          change={(v) => setGoal(Number(v))}
          options={stop.goals.map((x, i) => [String(i), `${i + 1}. ${x.objective}`])}
        />
      )}
      {tab === 'Lesson' ? (
        <LessonPages lesson={lesson} update={(fn) => change((d) => fn(d.lessons[index]))} />
      ) : tab === 'Dialogue' ? (
        <Dialogue s={stop} g={g} task={task} lesson={lesson} update={update} />
      ) : (
        <>
          <div className="caption">
            {tab === 'Trial' ? 'Final assessment' : 'Practice question'}
            <Help title={tab}>
              {tab === 'Trial'
                ? 'Ask a new question to check the same skill. Players pass every question to earn this island’s seal.'
                : 'Players practice with their instructor or at a puzzle station. Choose the activity type on the Islands step.'}
            </Help>
          </div>
          <QuestionEditor
            key={`${j}-${kind}`}
            stop={stop}
            goal={kind === 'practice' ? g : undefined}
            value={task[kind]}
            change={(q) =>
              update((_, t) => {
                t[kind] = q;
              })
            }
          />
        </>
      )}
      {regenerate && (
        <button className="text" onClick={regenerate}>
          ✧ Regenerate this lesson
        </button>
      )}
      {preview && (
        <Preview
          brief={draft.brief}
          draft={draft}
          initial={tab}
          index={index}
          goal={selected}
          close={() => show(false)}
        />
      )}
    </Route>
  );
}
