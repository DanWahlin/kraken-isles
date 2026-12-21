import { useEffect } from 'react';
import { COURSE, isDedicatedCourse, PLAYABLE_COURSES } from '../../course/catalog';
import type { GameBridge, UiState } from '../bridge';
import { prefetchUnchartedChapters } from '../chart/UnchartedFog';
import { MenuButton } from '../components/MenuButton';

export function TitleScreen({ state, bridge }: { state: UiState; bridge: GameBridge }) {
  // The Chart's course list loads while the title idles, so the Chart opens in one paint.
  useEffect(() => {
    const idle = (globalThis as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => number })
      .requestIdleCallback;
    const run = () => void prefetchUnchartedChapters();
    if (idle) idle(run, { timeout: 4000 });
    else window.setTimeout(run, 2000);
  }, []);
  return (
    <main className="ci-title-shell" aria-labelledby="title-wordmark">
      <div className="ci-wordmark-block">
        <p className="ci-kicker">A pirate island adventure</p>
        <h1 id="title-wordmark">KRAKEN ISLES</h1>
        <div id="title-wordmark-gull" className="ci-title-gull" aria-hidden="true" />
        <p className="ci-course-banner">
          <span>{COURSE.title}</span>
        </p>
      </div>
      <nav className="ci-menu-list" aria-label="Main menu">
        <MenuButton onClick={bridge.chooseCaptain} initial={!state.hasSave}>
          New Voyage
        </MenuButton>
        {state.hasSave && (
          <MenuButton
            onClick={bridge.continueVoyage}
            detail={`${state.save?.questsDone ?? 0} quests done`}
            initial
          >
            Continue · {state.save?.location ?? 'Anchorage Cay'}
          </MenuButton>
        )}
        <MenuButton onClick={bridge.openAbout}>About this course</MenuButton>
        <MenuButton onClick={bridge.openChart}>Chart</MenuButton>
        {/* With one course, the list is where a course is added by its package's URL. A package's own
            URL (`?package=`) plays that course alone, so it has no list. */}
        {!isDedicatedCourse(COURSE.id) && (
          <MenuButton onClick={bridge.chooseCourse}>
            {PLAYABLE_COURSES.length >= 2 ? 'Change course' : 'Add a course'}
          </MenuButton>
        )}
        <MenuButton onClick={bridge.openSettings}>Settings</MenuButton>
        <MenuButton onClick={bridge.openControls}>Controls</MenuButton>
        <MenuButton onClick={bridge.openCredits}>Credits</MenuButton>
      </nav>
    </main>
  );
}
