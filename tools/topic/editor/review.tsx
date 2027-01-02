import { useState } from 'react';
import { CourseAbout } from '../../../src/ui/components/CourseAbout';
import { Rich } from '../../../src/ui/components/Rich';
import { SightTriangle } from '../../../src/ui/learn/SightTriangle';
import { DiagramView } from '../../../src/ui/learn/DiagramView';
import { FunctionPlot } from '../../../src/ui/learn/FunctionPlot';
import { plots, type Plot } from '../../../src/learn/plots';
import type { Brief, Draft, Lesson, DraftIssue } from '../topic';
import { tabs, type Position } from './navigation';
import { Face, Field, Help, Modal, Scene, Select } from './controls';
import { Route, Readings } from './islands';
import { checklist, port, stationFor, questions, type Goal, type Stop, type Task } from './model';
import { Figure, QuestionEditor, TryQuestion } from './questions';
import { Listen } from './speech';
import { selectedVoice, supportsKokoro } from '../voices';
import { PlayDraft } from './play';
import { StoryEditor, StoryPreview } from './explorer';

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
  pageIndex = 0,
  close,
}: {
  brief: Brief;
  draft?: Draft;
  index: number;
  goal: number;
  initial: View;
  pageIndex?: number;
  close: () => void;
}) {
  const [page, setPage] = useState<View>(initial);
  const [i, pick] = useState(index);
  const [j, select] = useState(Math.min(goal, (brief.route[index]?.goals.length ?? 1) - 1));
  const [n, section] = useState(
    Math.max(0, Math.min(pageIndex, (draft?.lessons[index]?.sections.length ?? 1) - 1)),
  );
  const s = brief.route[i];
  const l = draft?.lessons[i];
  const t = l?.tasks[j];
  const g = s?.goals[j];
  const lesson = l?.sections[n];
  const person = s && port(s.island).instructors.find((a) => a.id === g?.npc);
  return (
    <Modal title="Preview" close={close}>
      {draft && (
        <PlayDraft
          draft={draft}
          index={i}
          page={n}
          goal={j}
          initial={
            page === 'Lesson'
              ? 'page'
              : page === 'Dialogue'
                ? 'talk'
                : page === 'Practice'
                  ? 'practice'
                  : page === 'Trial'
                    ? 'question'
                    : 'beginning'
          }
        />
      )}
      <Select
        label="Quick preview"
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
                  {lesson.plot && <FunctionPlot key={`${i}-${n}`} plot={lesson.plot} />}
                  {lesson.diagram && <DiagramView key={`${i}-${n}`} diagram={lesson.diagram} />}
                  {lesson.explorer && (
                    <StoryPreview lesson={lesson.explorer} voices={draft?.voices} language={brief.language} />
                  )}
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
function LessonPages({
  lesson,
  draft,
  update,
  page,
  select,
}: {
  lesson: Lesson;
  draft: Draft;
  update: (fn: (l: Lesson) => void) => void;
  page: number;
  select: (n: number) => void;
}) {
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
        <details key={i} className="sheet" data-page={i} open={page === i}>
          <summary
            onClick={(event) => {
              event.preventDefault();
              select(page === i ? -1 : i);
            }}
          >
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
          <Select<Plot | ''>
            label="Interactive plot"
            value={s.plot ?? ''}
            options={[
              ['', 'None'],
              ...Object.entries(plots).map(([id, title]) => [id as Plot, title] as const),
            ]}
            change={(v) =>
              update((l) => {
                l.sections[i].plot = v || undefined;
              })
            }
          />
          {s.plot && <FunctionPlot key={s.plot} plot={s.plot} />}
          {s.diagram && <DiagramView key={`${i}-diagram`} diagram={s.diagram} />}
          <StoryEditor
            lesson={s.explorer}
            voices={draft.voices}
            language={draft.brief.language}
            change={(value) =>
              update((l) => {
                l.sections[i].explorer = value;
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
      <button
        className="quiet"
        onClick={() => {
          select(lesson.sections.length);
          update((l) => l.sections.push({ title: '', text: '' }));
        }}
      >
        + Add page
      </button>
      <details className="sheet" data-glossary>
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
  position,
  locate,
  issues,
  checking,
  reviewed,
  mark,
  assist,
}: {
  draft: Draft;
  index: number;
  select: (i: number) => void;
  change: Change;
  regenerate?: () => void;
  position: Position;
  locate: (p: Position) => void;
  issues: DraftIssue[];
  checking: boolean;
  reviewed: string[];
  mark?: () => void;
  assist?: (action: string, goal: number) => void;
}) {
  const { tab, goal: j, page } = position;
  const setGoal = (goal: number) =>
    locate({ ...position, goal, page: draft.lessons[index].tasks[goal].section - 1 });
  const [intro, setIntro] = useState(!draft.briefing);
  const lesson = draft.lessons[index];
  const progress = draft.lessons.map((_, i) =>
    studio
      ? Object.fromEntries(tabs.map((t) => [t, !issues.some((x) => x.island === i && x.tab === t)]))
      : checklist(draft, i),
  );
  const stop = draft.brief.route[index];
  const selected = Math.max(0, Math.min(j, stop.goals.length - 1));
  const g = stop.goals[selected];
  const task = lesson.tasks[selected];
  const update = (fn: (g: Goal, t: Task) => void) =>
    change((d) => fn(d.brief.route[index].goals[selected], d.lessons[index].tasks[selected]));
  const kind = tab === 'Trial' ? 'trial' : 'practice';
  return (
    <Route
      review={progress.map((item, i) => {
        if (checking) return 'Checking…';
        const count = Object.values(item).filter(Boolean).length;
        return count === 4
          ? reviewed.includes(draft.lessons[i].island)
            ? '✓ Reviewed'
            : 'Ready for review'
          : `${count} of 4 sections filled`;
      })}
      brief={draft.brief}
      index={index}
      select={select}
    >
      <div className="lesson-heading">
        <strong>
          {lesson.title} · {lesson.minutes} min
        </strong>
        <div className="line">
          <button className="text" disabled={!index} onClick={() => select(index - 1)}>
            ← Previous island
          </button>
          <button
            className="text"
            disabled={index === draft.lessons.length - 1}
            onClick={() => select(index + 1)}
          >
            Next island →
          </button>
        </div>
        {mark && (
          <label className="check">
            <input
              type="checkbox"
              checked={reviewed.includes(lesson.island)}
              disabled={checking || issues.some((x) => x.island === index)}
              onChange={mark}
            />
            I’ve reviewed this island · {reviewed.length} of {draft.lessons.length}
          </label>
        )}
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
        {tabs.map((v) => (
          <button key={v} aria-pressed={v === tab} onClick={() => locate({ ...position, tab: v })}>
            {!checking && progress[index][v] && <span aria-hidden="true">✓ </span>}
            {v}
          </button>
        ))}
      </div>
      <div className="objective-nav">
        <button
          className="quiet square"
          aria-label="Previous objective"
          disabled={!selected}
          onClick={() => setGoal(selected - 1)}
        >
          ‹
        </button>
        <Select
          label="Learning objective"
          value={String(selected)}
          change={(v) => setGoal(Number(v))}
          options={stop.goals.map((x, i) => [String(i), `${i + 1}. ${x.objective}`])}
        />
        <button
          className="quiet square"
          aria-label="Next objective"
          disabled={selected === stop.goals.length - 1}
          onClick={() => setGoal(selected + 1)}
        >
          ›
        </button>
      </div>
      <p className="note">
        Objective {selected + 1} of {stop.goals.length} ·{' '}
        {port(stop.island).instructors.find((n) => n.id === g.npc)?.name} ·{' '}
        {stationFor(stop, g)?.label ?? 'Conversation'}
      </p>
      {issues
        .filter(
          (x) =>
            x.island === index &&
            x.tab === tab &&
            (x.goal === undefined || x.goal === selected) &&
            (x.page === undefined || x.page === page),
        )
        .slice(0, 2)
        .map((x, i) => (
          <p className="error" key={i}>
            {x.message}
          </p>
        ))}
      {tab === 'Lesson' ? (
        <LessonPages
          lesson={lesson}
          draft={draft}
          page={page}
          select={(n) => locate({ ...position, page: n })}
          update={(fn) => change((d) => fn(d.lessons[index]))}
        />
      ) : tab === 'Dialogue' ? (
        <>
          <Dialogue s={stop} g={g} task={task} lesson={lesson} update={update} />
          {studio && supportsKokoro(draft.brief.language) && (
            <Listen
              key={`${g.npc}-${task.dialogue}`}
              text={task.dialogue}
              voice={selectedVoice(
                draft.voices,
                'kokoro',
                port(stop.island).instructors.find((n) => n.id === g.npc)!.speaker,
              )}
            />
          )}
        </>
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
      {assist && (
        <div className="row">
          {tab === 'Dialogue' ? (
            <button className="text" onClick={() => assist('dialogue', selected)}>
              ✧ Suggest dialogue
            </button>
          ) : tab === 'Lesson' ? (
            <button className="text" onClick={() => assist('quality', selected)}>
              ✧ Review course quality
            </button>
          ) : (
            ['question', 'explanation', 'hints'].map((action) => (
              <button key={action} className="text" onClick={() => assist(action, selected)}>
                ✧ Suggest {action}
              </button>
            ))
          )}
        </div>
      )}
      {regenerate && (
        <button className="text" onClick={regenerate}>
          ✧ Regenerate this lesson
        </button>
      )}
    </Route>
  );
}
