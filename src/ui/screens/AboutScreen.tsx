import { COURSE } from '../../course/catalog';
import { islandEntry, isIslandId } from '../../islands/registry';
import { courseHome } from '../../learn/course/chapters';
import type { GameBridge } from '../bridge';
import { CourseAbout } from '../components/CourseAbout';
import { OverlayShell } from '../components/OverlayShell';

/**
 * The title's About this course: the course's own words from its `course.json` (its tagline,
 * description and `about`), then its route on the chart, island by island, and where its lessons
 * come from.
 */
export function AboutScreen({ bridge }: { bridge: GameBridge }) {
  const course = COURSE;
  const minutes = course.islands.reduce((n, i) => n + i.minutes, 0);
  return (
    <OverlayShell title={course.title} eyebrow="About this course" onBack={bridge.back} wide>
      <div className="ci-about">
        <p className="ci-about-tagline">{course.tagline}</p>
        <p>{course.description}</p>
        {course.about && <CourseAbout about={course.about} />}
        <section>
          <h3>Your route</h3>
          <ol className="ci-about-route">
            {course.islands.map((i) => (
              <li key={i.island}>
                <span>{isIslandId(i.island) ? islandEntry(i.island).name : i.island}</span>
                <small>{`${i.label} · about ${i.minutes} min`}</small>
              </li>
            ))}
          </ol>
          <p className="ci-about-total">{`About ${minutes} minutes in all.`}</p>
        </section>
        <p className="ci-course-license">
          {`${course.source.license} License, ${course.source.copyright} `}
          <a href={courseHome(course)} target="_blank" rel="noreferrer">
            {course.source.kind === 'github' ? `${course.source.repo} ↗` : 'Bundled lessons ↗'}
          </a>
        </p>
      </div>
    </OverlayShell>
  );
}
