import { useState, type ReactNode } from 'react';
import { CHALLENGE_TYPES, type ChallengeSpec } from '../../../src/course/challenges';
import type { Brief } from '../topic';
import { Face, Field, Help, Instructor, Modal, Order, Scene, Select } from './controls';
import {
  addStop,
  difficulties,
  environments,
  goalProblem,
  mechanics,
  move,
  newGoal,
  port,
  questions,
  setPuzzle,
  stationFor,
  type Goal,
  type Port,
  type Stop,
} from './model';

export type ChangePlan = (update: (b: Brief) => void) => void;
type Assist = (action: string, index?: number) => void;

function IslandGallery({
  brief,
  choose,
  close,
}: {
  brief: Brief;
  choose: (p: Port) => void;
  close: () => void;
}) {
  return (
    <Modal wide title="Choose an island" close={close}>
      <p className="note">Each island is a chapter. The player earns its seal to open the next island.</p>
      <div className="gallery">
        {courseData.atlas.map((p) => {
          const used = brief.route.some((s) => s.island === p.island);
          return (
            <button key={p.island} className="postcard" disabled={used} onClick={() => choose(p)}>
              <Scene id={p.island} />
              <span className="posttext">
                <b>{p.name}</b>
                <small>{used ? 'Already on your route' : environments[p.island]}</small>
                <span className="cast">
                  {p.instructors.slice(0, 3).map((n) => (
                    <Face key={n.id} id={n.id} />
                  ))}
                  <span>{p.instructors.length} instructors</span>
                </span>
                <small>{p.stations.map((s) => s.effect).join(' · ')}</small>
              </span>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}

export function Route({
  brief,
  index,
  select,
  children,
  actions,
  review,
}: {
  brief: Brief;
  index: number;
  select: (i: number) => void;
  children: ReactNode;
  actions?: ReactNode;
  review?: string[];
}) {
  const status = (s: Stop) =>
    review
      ? review[brief.route.indexOf(s)]
      : s.goals.some((g) => goalProblem(brief, g))
        ? 'Needs attention'
        : `✓ ${s.goals.length} ${s.goals.length === 1 ? 'objective' : 'objectives'}`;
  const place = port(brief.route[index].island);
  return (
    <div className="layout">
      <aside>
        <div className="caption eyebrow">
          Course route
          <Help title="Course route">
            Each island is one lesson. Complete its final questions to earn a seal. The numbers show the order
            in which players visit the islands.
          </Help>
        </div>
        <nav aria-label="Islands" className="ports">
          {brief.route.map((s, i) => (
            <button key={s.island} aria-current={i === index ? 'step' : undefined} onClick={() => select(i)}>
              <Scene id={s.island} />
              <span>
                {i + 1}. {port(s.island).name}
                <small>{status(s)}</small>
              </span>
            </button>
          ))}
        </nav>
        <div className="mobile">
          <Select
            label="Current island"
            value={String(index)}
            change={(v) => select(Number(v))}
            options={brief.route.map((s, i) => [
              String(i),
              `${i + 1}. ${port(s.island).name} · ${status(s)}`,
            ])}
          />
        </div>
        {actions}
      </aside>
      <section className="islandEditor" key={place.island}>
        <div className="panorama">
          <Scene id={place.island} />
          <div>
            <span className="eyebrow">
              {review ? 'Review' : 'Island'} {index + 1} of {brief.route.length}
            </span>
            <h2>{place.name}</h2>
          </div>
        </div>
        {children}
      </section>
    </div>
  );
}

export function Readings({
  puzzle,
  change,
}: {
  puzzle: ChallengeSpec;
  change: (value: ChallengeSpec) => void;
}) {
  const items = puzzle.variants ?? [];
  function update(variants: typeof items) {
    change({ ...puzzle, variants: variants.length ? variants : undefined });
  }
  return (
    <details>
      <summary>Alternative measurements ({items.length})</summary>
      <p className="note">
        Each voyage uses the main reading or one of these sets of values. Keep specific numbers out of
        question text.
      </p>
      {items.map((r, i) => (
        <div className="grid" key={i}>
          {(['distance', 'angle', 'reference'] as const).map((k, j) => (
            <Field
              key={k}
              label={['Distance (m)', 'Angle (°)', 'Eye height (m)'][j]}
              value={r[k]}
              type="number"
              change={(v) =>
                update(
                  items.map((item, n) =>
                    i === n ? { ...r, [k]: !v && k === 'reference' ? undefined : Number(v) } : item,
                  ),
                )
              }
            />
          ))}
          <button className="quiet" onClick={() => update(items.filter((_, n) => i !== n))}>
            Remove reading
          </button>
        </div>
      ))}
      <button
        className="quiet"
        disabled={items.length >= 15}
        onClick={() => update([...items, { distance: 30 + items.length * 5, angle: 35, reference: 1.5 }])}
      >
        + Add reading
      </button>
    </details>
  );
}

function Activity({ stop, g, change }: { stop: Stop; g: Goal; change: (fn: (g: Goal) => void) => void }) {
  const place = port(stop.island);
  const station = stationFor(stop, g);
  const occupied = stop.goals.filter((t) => t !== g && t.puzzle).map((t) => t.site);
  const places = new Map(
    place.sites.filter((s) => s.npc === g.npc).map((s) => [s.site, s.site.replaceAll('-', ' ')]),
  );
  for (const s of place.stations) if (s.npc === g.npc) places.set(s.site, `${s.label} · ${s.effect}`);
  const puzzle = g.puzzle;
  const types = puzzle ? CHALLENGE_TYPES[puzzle.mechanic] : (Object.keys(questions) as Goal['activity'][]);
  const clear = () =>
    !puzzle || confirm('This change removes the current puzzle and its settings. Continue?');
  return (
    <>
      <Instructor
        place={place}
        id={g.npc}
        change={(npc) => {
          if (
            npc === g.npc ||
            ((g.site || puzzle) &&
              !confirm('Changing the instructor removes this location and its puzzle settings. Continue?'))
          )
            return;
          change((x) => {
            x.npc = npc;
            delete x.site;
            delete x.puzzle;
          });
        }}
      />
      {places.size > 0 && (
        <Select
          label="Game location"
          help="Choose where the activity takes place. A conversation needs no puzzle. A playable location can change the world when the player succeeds."
          value={g.site ?? ''}
          options={[['', 'Conversation with the instructor'], ...places]}
          change={(site) => {
            if (clear())
              change((x) => {
                x.site = site || undefined;
                delete x.puzzle;
              });
          }}
        />
      )}
      {station &&
        (occupied.includes(g.site) ? (
          <p className="note">
            Another objective uses this puzzle. Choose another location or use a conversation.
          </p>
        ) : (
          <label className="check">
            <input
              type="checkbox"
              checked={!!puzzle}
              onChange={() => {
                if (clear())
                  change((x) => {
                    if (puzzle) delete x.puzzle;
                    else setPuzzle(x, station.positions ? 'dial' : 'choice');
                  });
              }}
            />
            Play a puzzle to {station.effect.toLowerCase()}
          </label>
        ))}
      {puzzle && station && (
        <>
          <div className="grid">
            <Select
              label="Player activity"
              help={`After the lesson, players go to ${station.label}. When they solve the puzzle, they ${station.effect.toLowerCase()} and return to their instructor.`}
              value={puzzle.mechanic}
              options={station.mechanics.map((m) => [
                m as ChallengeSpec['mechanic'],
                mechanics[m as ChallengeSpec['mechanic']],
              ])}
              change={(v) => {
                if (!puzzle.variants || clear()) change((x) => setPuzzle(x, v));
              }}
            />
            <Select
              label="Level of assistance"
              help="Guided shows a hint immediately. Standard offers hints on request. Expert hides hints and the measurement diagram. The correct answer stays the same."
              value={puzzle.difficulty}
              options={Object.entries(difficulties).map(([v, t]) => [v as ChallengeSpec['difficulty'], t])}
              change={(v) =>
                change((x) => {
                  x.puzzle!.difficulty = v;
                })
              }
            />
          </div>
          {puzzle.mechanic === 'measurement' && (
            <>
              <Select
                label="Calculation"
                help="Height uses the distance and angle, plus eye height. Cable length measures the sloped line from the instrument."
                value={puzzle.rule!}
                options={[
                  ['height-from-elevation', 'Height from an elevation angle'],
                  ['cable-length', 'Sloped cable length'],
                ]}
                change={(rule) =>
                  change((x) => {
                    x.puzzle!.rule = rule;
                  })
                }
              />
              <Readings
                puzzle={puzzle}
                change={(p) =>
                  change((x) => {
                    x.puzzle = p;
                  })
                }
              />
            </>
          )}
        </>
      )}
      {types.length === 1 ? (
        <p className="note">Players answer: {questions[types[0]]}.</p>
      ) : (
        <Select
          label="How players answer"
          help="Choose one answer, apply it to a scenario, choose several answers, put items in order, match pairs or enter a number. A puzzle limits the options."
          value={g.activity}
          options={types.map((t) => [t, questions[t]])}
          change={(v) =>
            change((x) => {
              x.activity = v;
            })
          }
        />
      )}
    </>
  );
}

export function Islands({
  brief,
  previous,
  expanded,
  setExpanded,
  index,
  select,
  change,
  assist,
}: {
  brief: Brief;
  previous?: Brief;
  expanded: number;
  setExpanded: (goal: number) => void;
  index: number;
  select: (i: number) => void;
  change: ChangePlan;
  assist?: Assist;
}) {
  const [gallery, setGallery] = useState<'add' | 'copy' | 'replace' | null>(null);
  const stop = brief.route[index];
  const full = brief.route.length === courseData.atlas.length;
  const open = (i: number) => {
    select(i);
    setExpanded(0);
  };
  function choose(p: Port) {
    if (gallery === 'replace') {
      if (
        !confirm(
          'Keep the learning objectives but reset all instructors, locations and puzzles on this island?',
        )
      )
        return;
      change((b) => {
        const s = b.route[index];
        s.island = p.island;
        for (const g of s.goals) {
          g.npc = p.instructors[0].id;
          delete g.site;
          delete g.puzzle;
        }
      });
    } else {
      change((b) => addStop(b, p, gallery === 'copy' ? stop : undefined, previous));
      open(brief.route.length);
    }
    setGallery(null);
  }
  if (!stop)
    return (
      <section>
        <h2>Where does the voyage begin?</h2>
        <p className="note">Choose your first island. You can add more at any time.</p>
        <button onClick={() => setGallery('add')}>Choose an island</button>
        {gallery && <IslandGallery brief={brief} choose={choose} close={() => setGallery(null)} />}
      </section>
    );
  const edit = (f: (s: Stop, b: Brief) => void) => change((b) => f(b.route[index], b));
  function add(g?: Goal) {
    edit((s, b) => s.goals.push(newGoal(b, port(s.island), g, previous)));
    setExpanded(stop.goals.length);
    requestAnimationFrame(() => document.querySelector<HTMLElement>('.objective textarea')?.focus());
  }
  const issues = stop.goals.map((g) => goalProblem(brief, g));
  return (
    <Route
      brief={brief}
      index={index}
      select={open}
      actions={
        !full && (
          <div className="stack">
            <button className="quiet" onClick={() => setGallery('add')}>
              + Add island
            </button>
            {assist && (
              <button className="text" onClick={() => assist('island')}>
                ✧ Suggest next island
              </button>
            )}
          </div>
        )
      }
    >
      {gallery && <IslandGallery brief={brief} choose={choose} close={() => setGallery(null)} />}
      <div className="line island-tools">
        <strong>
          {issues.filter((x) => !x).length} of {issues.length} ready
        </strong>
        <div className="island-navigation">
          <button className="text" disabled={!index} onClick={() => open(index - 1)}>
            ← Previous island
          </button>
          <button
            className="text"
            disabled={index === brief.route.length - 1}
            onClick={() => open(index + 1)}
          >
            Next island →
          </button>
        </div>
        <Order
          label="island"
          i={index}
          count={brief.route.length}
          move={(to) => {
            change((b) => move(b.route, index, to));
            open(to);
          }}
        />
        <details className="menu">
          <summary>Island options</summary>
          {!full && (
            <>
              <button className="text" onClick={() => setGallery('replace')}>
                Change island
              </button>
              <button className="text" onClick={() => setGallery('copy')}>
                Copy goals to another island
              </button>
            </>
          )}
          <button
            className="text danger"
            disabled={brief.route.length === 1}
            onClick={() => {
              if (confirm(`Remove ${port(stop.island).name} and its objectives?`)) {
                change((b) => b.route.splice(index, 1));
                open(Math.max(0, index - 1));
              }
            }}
          >
            Remove island
          </button>
        </details>
      </div>
      {stop.goals.map((g, j) => {
        const update = (f: (x: Goal) => void) => edit((s) => f(s.goals[j]));
        const person = port(stop.island).instructors.find((n) => n.id === g.npc);
        return (
          <div className="objective" key={j}>
            <button
              className="opener"
              aria-expanded={expanded === j}
              onClick={() => setExpanded(expanded === j ? -1 : j)}
            >
              <span className="ordinal">{j + 1}</span>
              <span>
                {g.objective || 'New learning objective'}
                <small>
                  {issues[j] ||
                    [person?.name, stationFor(stop, g)?.label, questions[g.activity]]
                      .filter(Boolean)
                      .join(' · ')}
                </small>
              </span>
              <span className="push">{expanded === j ? '−' : '+'}</span>
            </button>
            {expanded === j && (
              <div className="inside">
                <Field
                  area
                  label="What should the player learn?"
                  help={
                    <>
                      <p>
                        A learning objective describes one thing the player can do after this lesson. Start
                        with an action.
                      </p>
                      <p>
                        Example: Calculate the height of a lighthouse using an angle and a distance. Each
                        objective gets practice and a final question.
                      </p>
                    </>
                  }
                  value={g.objective}
                  placeholder="Calculate the height of a lighthouse…"
                  change={(v) =>
                    update((x) => {
                      x.objective = v;
                    })
                  }
                />
                <Activity stop={stop} g={g} change={update} />
                {assist && (
                  <div className="row">
                    {[
                      ['objective', 'Improve objective'],
                      ['activity', 'Suggest activity'],
                      ['difficulty', 'Adapt difficulty'],
                    ].map(([act, title]) => (
                      <button key={act} className="text" onClick={() => assist(act, j)}>
                        ✧ {title}
                      </button>
                    ))}
                  </div>
                )}
                <details>
                  <summary>Teaching notes &amp; advanced settings</summary>
                  <Field
                    label="Instructions for the lesson writer"
                    area
                    help="Optional guidance for AI or Copilot. Include facts, examples and limits. For example: Use whole numbers. Explain angles in degrees. Avoid calculus. Players do not see these notes."
                    value={g.guidance}
                    change={(v) =>
                      update((x) => {
                        x.guidance = v.trim() ? v : undefined;
                      })
                    }
                  />
                  <Field
                    label="Objective ID"
                    help="The Studio creates a unique reference for each objective. Keep it unchanged so the draft can match your lesson to this objective."
                    value={g.id}
                    change={(v) =>
                      update((x) => {
                        x.id = v;
                      })
                    }
                  />
                </details>
                {issues[j] && <p className="error">{issues[j]}</p>}
                <div className="row">
                  <Order
                    label="objective"
                    i={j}
                    count={stop.goals.length}
                    move={(to) => {
                      edit((s) => move(s.goals, j, to));
                      setExpanded(to);
                    }}
                  />
                  <button className="quiet" onClick={() => add(g)}>
                    Copy objective
                  </button>
                  <button
                    className="text danger"
                    disabled={stop.goals.length === 1}
                    onClick={() => {
                      if (confirm('Remove this objective?')) {
                        edit((s) => s.goals.splice(j, 1));
                        setExpanded(0);
                      }
                    }}
                  >
                    Remove
                  </button>
                </div>
              </div>
            )}
          </div>
        );
      })}
      <button className="quiet" onClick={() => add()}>
        + Add objective
      </button>
    </Route>
  );
}
