import type { CourseAbout as About } from '../../course/catalog';

const COMPACT_LEARN = 3;

/**
 * A course's introduction from its `course.json` `about`: why it's worth learning, what you'll be
 * able to do and who it's for. The course card shows it short (`compact`: the first three
 * outcomes, no audience); the title's About this course screen shows it all.
 */
export function CourseAbout({ about, compact = false }: { about: About; compact?: boolean }) {
  const Heading = compact ? 'h4' : 'h3';
  return (
    <div className={`ci-course-about${compact ? ' compact' : ''}`}>
      {about.why &&
        (compact ? (
          <p className="ci-course-why">{about.why}</p>
        ) : (
          <section>
            <Heading>Why it matters</Heading>
            <p className="ci-course-why">{about.why}</p>
          </section>
        ))}
      <section>
        <Heading>You'll learn to</Heading>
        <ul className="ci-course-learn">
          {(compact ? about.learn.slice(0, COMPACT_LEARN) : about.learn).map((outcome) => (
            <li key={outcome}>{outcome}</li>
          ))}
        </ul>
      </section>
      {!compact && about.audience && (
        <section>
          <Heading>Who it's for</Heading>
          <p className="ci-course-audience">{about.audience}</p>
        </section>
      )}
    </div>
  );
}
