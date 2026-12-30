import { createRoot } from 'react-dom/client';
import { COURSE, courseVoiceBase, courseVoiced } from '../course/catalog';
import { activateCourse } from '../course/load';
import { openPackage } from '../course/published';
import { ExplorerLaunch } from '../ui/explorer/Launch';
import { Rich } from '../ui/components/Rich';

export async function openExplorer(source: string, island: string, at: string) {
  const index = /^explorer:(\d+)$/.exec(at)?.[1];
  if (!index) throw new Error('Select a 3D lesson page in Course Studio.');
  await openPackage(source);
  const pack = await activateCourse(undefined, { islands: [island] });
  const chapter = COURSE.islands.find((stop) => stop.island === island)?.chapter;
  const page = pack.chapters.find((item) => item.chapter === chapter)?.pages[Number(index)];
  if (!page?.explorer) throw new Error('This page has no 3D lesson. Select another page in Course Studio.');

  document.title = page.explorer.title;
  const game = new URL(location.href);
  game.searchParams.set('at', `page:${index}`);
  const root = createRoot(document.querySelector('.card')!);
  root.render(
    <>
      <h1>{page.title}</h1>
      <p>
        <Rich text={page.caption} />
      </p>
      <ExplorerLaunch
        lesson={page.explorer}
        pageId={page.id}
        base={courseVoiced() ? courseVoiceBase() : undefined}
        autoOpen
      />
      <a href={game.href}>Open this page on the island</a>
    </>,
  );
}
