import { useState } from 'react';
import { Field, Modal, Scene } from './controls';
import type { State } from './model';
import { api, createProject, describe, openProject } from './workspace';
import { titledCourse } from '../document';
import { playBuild } from './play';

type Card = State['courses'][number];
const labels = {
  menu: 'Course options',
  rename: 'Rename',
  duplicate: 'Duplicate',
  trash: 'Move to trash',
  delete: 'Delete permanently',
  restore: 'Restore',
};
type Action = keyof typeof labels;

function playStatus(course: Card) {
  if (!course.latest) return 'Not built';
  if (course.buildError) return 'Can’t read the last build';
  if (course.currentBuild) return 'Ready to play';
  if (course.playTitle && course.playTitle !== course.name)
    return `Plays as “${course.playTitle}”${course.titleOnly ? '' : ' · Other edits not built'}`;
  return 'Latest edits not in game';
}

function CourseName({ course }: { course: Card }) {
  return (
    <span className="grow course-name">
      <b>{course.name}</b>
      <small>
        {course.count} {course.count === 1 ? 'island' : 'islands'} · Edited{' '}
        {new Date(course.modified).toLocaleDateString()}
        {course.minutes > 0 && ` · ${course.minutes} min`}
      </small>
      <small>
        {course.complete}/{course.count} complete · {course.reviewed} reviewed · {playStatus(course)}
      </small>
      {course.hasProposal && <small className="eyebrow">Agent changes available</small>}
    </span>
  );
}

export function CourseList({ state, refresh }: { state: State; refresh: () => Promise<void> }) {
  const [selection, select] = useState<{ course: Card; action: Action } | null>(null);
  const [title, setTitle] = useState('');
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const [notice, report] = useState('');
  function open(course: Card, action: Action) {
    fail('');
    report('');
    setTitle(action === 'duplicate' ? `${course.name} copy` : course.name);
    select({ course, action });
  }
  async function apply(course: Card, action: Action) {
    if (busy || action === 'menu') return;
    const { key, modified } = course;
    wait(true);
    fail('');
    try {
      if (action === 'rename' || action === 'duplicate') {
        const current = await api<State>('state', undefined, 'GET', key);
        if (!current.brief || current.courses.find((c) => c.key === key)?.modified !== modified)
          throw new Error('This course changed. Refresh the library and try again.');
        const doc = titledCourse(
          {
            brief: current.brief,
            draft: current.document,
            reviewed: current.reviewed,
          },
          title.trim(),
          action === 'duplicate',
        );
        if (action === 'duplicate') return await createProject({ document: doc });
        await api('document', { base: current.stamp, ...doc }, 'PUT', key);
        const hint =
          course.latest && course.playTitle !== doc.brief.title
            ? ' Use Build & share to update the title in the game.'
            : '';
        report(`Renamed to “${doc.brief.title}”.${hint}`);
      } else {
        await api('trash', { action, key, modified }, action === 'delete' ? 'DELETE' : 'POST');
        report(
          action === 'trash'
            ? `Moved “${course.name}” to Trash.`
            : action === 'restore'
              ? `Restored “${course.name}”.`
              : `Permanently deleted “${course.name}”.`,
        );
      }
      select(null);
      await refresh();
    } catch (e) {
      fail(describe(e));
    } finally {
      wait(false);
    }
  }
  const action = selection?.action;
  const needsTitle = action === 'rename' || action === 'duplicate';
  return (
    <>
      {notice && (
        <p role="status" className="good">
          {notice}
        </p>
      )}
      {!selection && error && (
        <p role="alert" className="problem">
          {error}
        </p>
      )}
      {state.courses.length > 0 && (
        <div className="projects">
          {state.courses.map((c) => (
            <div key={c.key} className="project-row">
              <button className="project" onClick={() => openProject(c.key)}>
                <Scene id={c.island ?? 'anchorage'} />
                <CourseName course={c} />
                <span className="push">Continue editing →</span>
              </button>
              {c.latest && (
                <button
                  aria-description={`${c.name} · ${playStatus(c)}`}
                  disabled={busy || c.buildError}
                  onClick={async () => {
                    wait(true);
                    fail('');
                    try {
                      await playBuild(c.latest, c.key);
                    } catch (e) {
                      fail(describe(e));
                    } finally {
                      wait(false);
                    }
                  }}
                >
                  Play
                </button>
              )}
              <button
                className="quiet square"
                aria-haspopup="dialog"
                aria-label={`Course options for ${c.name}, ${c.count} ${c.count === 1 ? 'island' : 'islands'}`}
                onClick={() => open(c, 'menu')}
              >
                •••
              </button>
            </div>
          ))}
        </div>
      )}
      {state.trash.length > 0 && (
        <details className="sheet">
          <summary>Trash ({state.trash.length})</summary>
          {state.trash.map((c) => (
            <div className="row trashed" key={c.key}>
              <CourseName course={c} />
              <button className="quiet" onClick={() => open(c, 'restore')}>
                Restore
              </button>
              <button className="text danger" onClick={() => open(c, 'delete')}>
                Delete permanently
              </button>
            </div>
          ))}
        </details>
      )}
      {selection && (
        <Modal
          key={selection.action}
          title={labels[selection.action]}
          close={() => {
            if (!busy) {
              fail('');
              select(null);
            }
          }}
        >
          <CourseName course={selection.course} />
          {action === 'menu' ? (
            <div className="stack">
              <button className="quiet" onClick={() => open(selection.course, 'rename')}>
                Rename
              </button>
              <button className="quiet" onClick={() => open(selection.course, 'duplicate')}>
                Duplicate
              </button>
              <button className="text danger" onClick={() => open(selection.course, 'trash')}>
                Move to trash
              </button>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void apply(selection.course, selection.action);
              }}
            >
              {needsTitle && <Field label="New course title" value={title} change={setTitle} required />}
              {action === 'duplicate' && (
                <p>
                  Copy the plan, lessons and voice choices into a new project. Saved versions and builds stay
                  with the original.
                </p>
              )}
              {action === 'trash' && (
                <p>
                  This stops this course’s preview. You can restore the course, its history and all builds
                  from Trash.
                </p>
              )}
              {action === 'restore' && <p>Return this course and its saved builds to your library?</p>}
              {action === 'delete' && (
                <p className="problem">
                  This deletes the course, its history, all builds and their audio from this workspace. You
                  can’t undo this.
                </p>
              )}
              {error && (
                <p role="alert" className="problem">
                  {error}
                </p>
              )}
              <div className="row">
                <button type="button" className="quiet" disabled={busy} onClick={() => select(null)}>
                  Cancel
                </button>
                <button
                  className={action === 'delete' ? 'danger quiet' : ''}
                  disabled={busy || (needsTitle && !title.trim())}
                >
                  {labels[selection.action]}
                </button>
              </div>
            </form>
          )}
        </Modal>
      )}
    </>
  );
}
