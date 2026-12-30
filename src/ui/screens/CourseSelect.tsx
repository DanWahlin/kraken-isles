import { useEffect, useRef, useState } from 'react';
import { PLAYABLE_COURSES, courseVoiced, type CourseMeta } from '../../course/catalog';
import { importedBase } from '../../course/archive';
import { courseHome } from '../../learn/course/chapters';
import type { GameBridge, UiState } from '../bridge';
import { CourseAbout } from '../components/CourseAbout';
import { OverlayShell } from '../components/OverlayShell';

/**
 * The course list (docs/specs/COURSE-PACKS.md §8). On a first visit with two or more courses it comes
 * before the title (the gate: no Back, a course must be picked); after that the title's Change course
 * opens it. Each card is the course's `course.json` (the title loads nothing else): its title, tagline,
 * chapters and minutes on the chart, whether it's voiced, what it's about (`about`), its license and
 * its source. A course with a
 * saved voyage has its own Continue, so each course keeps its place. "Add a course" lists a package
 * from a URL or a ZIP. Keyboard (the arrows, Enter, Esc), touch (a tap)
 * and a gamepad (the d-pad, A, B) all pick.
 */
export function CourseSelect({ state, bridge }: { state: UiState; bridge: GameBridge }) {
  const root = useRef<HTMLDivElement>(null);
  const gate = state.courseGate === true;
  const back = gate ? undefined : bridge.back;
  usePadPicks(root, back);
  const anySaved = PLAYABLE_COURSES.some((c) => state.savedCourses?.includes(c.id));
  const own = state.ownPackages ?? [];
  const ownUrl = (id: string) => own.find((p) => p.id === id)?.url;
  const unread = own.filter((p) => p.id === null);
  return (
    <OverlayShell
      title="Choose your course"
      eyebrow={gate ? 'Kraken Isles' : anySaved ? 'Start or continue' : 'Change course'}
      onBack={back}
      wide
    >
      <div ref={root} className="ci-course-select">
        <div className="ci-course-list" role="list">
          {PLAYABLE_COURSES.map((c, i) => {
            const url = ownUrl(c.id);
            return (
              <CourseCard
                key={c.id}
                course={c}
                current={!gate && c.id === state.course}
                saved={state.savedCourses?.includes(c.id) ?? false}
                initial={
                  gate
                    ? i === 0
                    : c.id === state.course ||
                      (i === 0 && !PLAYABLE_COURSES.some((x) => x.id === state.course))
                }
                onPick={() => bridge.pickCourse(c.id)}
                onContinue={() => bridge.continueCourse(c.id)}
                onRemove={url && bridge.removeCourse ? () => bridge.removeCourse?.(url) : undefined}
                addedFrom={url && shortUrl(url)}
              />
            );
          })}
          {unread.map((p) => (
            <div key={p.url} role="listitem" className="ci-course-card ci-course-unread">
              <p className="ci-course-desc">
                {importedBase(p.url)
                  ? 'This imported course is unavailable. Import its ZIP again.'
                  : `Couldn't open the course at ${p.url} this time.`}
              </p>
              {bridge.removeCourse && (
                <button
                  className="ci-secondary ci-course-remove"
                  aria-label={`Remove the course at ${p.url}`}
                  onClick={() => bridge.removeCourse?.(p.url)}
                >
                  Remove
                </button>
              )}
            </div>
          ))}
        </div>
        {bridge.addCourse && <AddCourse add={bridge.addCourse} />}
      </div>
      <div className="ci-panel-actions">
        {gate ? (
          <button className="ci-secondary" onClick={bridge.openSettings}>
            Settings
          </button>
        ) : (
          <button className="ci-secondary" onClick={bridge.back}>
            Back
          </button>
        )}
      </div>
    </OverlayShell>
  );
}

function AddCourse({ add }: { add: NonNullable<GameBridge['addCourse']> }) {
  const [url, setUrl] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ text: string; error: boolean } | null>(null);
  const submit = async (source: string | File) => {
    if (busy || !source) return;
    setBusy(true);
    setMessage({
      text: typeof source === 'string' ? 'Checking course…' : 'Checking and importing the ZIP…',
      error: false,
    });
    const result = await add(source);
    setBusy(false);
    if (result.ok) {
      setUrl('');
      setMessage({ text: result.note ?? 'Course added.', error: false });
    } else setMessage({ text: result.message, error: true });
  };
  return (
    <form
      className="ci-course-add"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(url.trim());
      }}
    >
      <label htmlFor="ci-course-url">Add a course</label>
      <div className="ci-course-add-row">
        <input
          hidden
          type="file"
          accept=".zip,application/zip"
          ref={file}
          aria-label="Course pack ZIP"
          onChange={(e) => {
            const zip = e.target.files?.[0];
            e.target.value = '';
            if (zip) void submit(zip);
          }}
        />
        <button
          type="button"
          className="ci-secondary ci-course-add-button"
          disabled={busy}
          onClick={() => file.current?.click()}
        >
          Import course ZIP
        </button>
      </div>
      <p className="ci-course-add-help" id="ci-course-url-help">
        ZIP files stay in this browser. Or paste the https:// address of a course package’s folder.
      </p>
      <div className="ci-course-add-row">
        <input
          id="ci-course-url"
          type="url"
          inputMode="url"
          autoComplete="off"
          spellCheck={false}
          placeholder="https://example.com/my-course/"
          aria-describedby="ci-course-url-help ci-course-url-status"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
        />
        <button className="ci-secondary ci-course-add-button" type="submit" disabled={busy || !url.trim()}>
          {busy ? 'Adding…' : 'Add course'}
        </button>
      </div>
      <p
        id="ci-course-url-status"
        className={`ci-course-add-status${message?.error ? ' error' : ''}`}
        role="status"
        aria-live="polite"
      >
        {message?.text ?? ''}
      </p>
    </form>
  );
}

function CourseCard({
  course,
  current,
  saved,
  initial,
  onPick,
  onContinue,
  onRemove,
  addedFrom,
}: {
  course: CourseMeta;
  current: boolean;
  saved: boolean;
  initial: boolean;
  onPick: () => void;
  onContinue: () => void;
  onRemove?: () => void;
  /** Where a course the player added comes from (two packages can have the same title). */
  addedFrom?: string;
}) {
  const charted = course.islands.length;
  const minutes = course.islands.reduce((n, i) => n + i.minutes, 0);
  const chapters = course.source.chapters.length;
  return (
    <div role="listitem" className={`ci-course-card${current ? ' current' : ''}`}>
      <button
        className="ci-course-pick"
        data-course={course.id}
        data-initial-focus={initial && !saved ? 'true' : undefined}
        aria-label={saved ? `${course.title}: choose this course` : undefined}
        onClick={onPick}
      >
        <span className="ci-course-title">{course.title}</span>
        <span className="ci-course-tagline">{course.tagline}</span>
        <small className="ci-course-meta">
          {`${chapters} ${chapters === 1 ? 'chapter' : 'chapters'} · ${charted} on the chart · about ${minutes} min`}
          {courseVoiced(course) ? ' · voiced' : ' · captions only'}
          {saved ? ' · saved voyage' : ''}
        </small>
      </button>
      {saved && (
        <button
          className="ci-primary ci-course-continue"
          data-continue={course.id}
          data-initial-focus={initial ? 'true' : undefined}
          aria-label={`${course.title}: continue voyage`}
          onClick={onContinue}
        >
          Continue voyage
        </button>
      )}
      <p className="ci-course-desc">{course.description}</p>
      {course.about && <CourseAbout about={course.about} compact />}
      <p className="ci-course-license">
        {`${course.source.license} License, ${course.source.copyright} `}
        <a href={courseHome(course)} target="_blank" rel="noreferrer">
          {course.source.kind === 'github' ? `${course.source.repo} ↗` : 'Bundled lessons ↗'}
        </a>
      </p>
      {addedFrom && <p className="ci-course-added-from">{`You added this from ${addedFrom}`}</p>}
      {onRemove && (
        <button
          className="ci-secondary ci-course-remove"
          aria-label={`Remove ${course.title} from the list`}
          onClick={onRemove}
        >
          Remove
        </button>
      )}
    </div>
  );
}

/**
 * The d-pad (or stick) moves between the courses, their buttons and the add form; A presses, B goes
 * back (not in the gate).
 */
function usePadPicks(root: React.RefObject<HTMLDivElement | null>, back: (() => void) | undefined): void {
  useEffect(() => {
    let raf = 0;
    // Buttons already held when the list opened (the press that opened it) don't count.
    let held = new Set<number>(pressed());
    const step = () => {
      const now = new Set(pressed());
      const edge = (b: number) => now.has(b) && !held.has(b);
      const picks = [
        ...(root.current?.querySelectorAll<HTMLElement>(
          '.ci-course-pick, .ci-course-continue, .ci-course-remove, #ci-course-url, .ci-course-add-button:not(:disabled)',
        ) ?? []),
      ];
      const at = picks.indexOf(document.activeElement as HTMLElement);
      if (picks.length && (edge(13) || edge(15))) picks[(at + 1) % picks.length]!.focus();
      if (picks.length && (edge(12) || edge(14))) picks[(at - 1 + picks.length) % picks.length]!.focus();
      if (edge(0) && at >= 0) picks[at]!.click();
      if (edge(1)) back?.();
      held = now;
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [root, back]);
}

function pressed(): number[] {
  const pad = navigator.getGamepads?.().find((p) => p && p.connected && p.mapping === 'standard');
  return pad ? pad.buttons.flatMap((b, i) => (b.pressed ? [i] : [])) : [];
}

/** A package URL without its scheme and last slash: `example.com/my-course`. */
function shortUrl(url: string): string {
  if (importedBase(url)) return 'a ZIP on this device';
  return url.replace(/^https?:\/\//i, '').replace(/\/$/, '');
}
