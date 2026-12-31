import type { Draft } from './topic';

export const starts = {
  beginning: 'Beginning of the course',
  arrival: 'Island arrival',
  page: 'Lesson page',
  explorer: '3D lesson',
  talk: 'Instructor dialogue',
  practice: 'Practice or puzzle',
  trial: 'Full island Trial',
  question: 'Trial question',
};
export type Start = keyof typeof starts;
export type Point = { island: string; at: string };

/** Both Studio and agents use zero-based checkpoints on the game page. */
export function checkpoint(start: Start, item: number) {
  if (start === 'beginning' || start === 'arrival' || start === 'trial') return start;
  return `${start === 'question' ? 'trial' : start}:${item}`;
}

export function checkPoint(draft: Draft, { island, at }: Point) {
  if (at === 'beginning') return;
  const lesson = draft.lessons.find((l) => l.island === island);
  if (!lesson) throw new Error('Choose an island in this draft.');
  if (at === 'arrival' || at === 'trial') return;
  const [kind, index] = at.split(':');
  if (kind === 'explorer' && !lesson.sections[Number(index)]?.explorer)
    throw new Error('Choose a page with a 3D lesson.');
  if (!(kind === 'page' || kind === 'explorer' ? lesson.sections : lesson.tasks)[Number(index)])
    throw new Error('Choose a page or objective in the current lesson.');
}

export function previewLink(
  { url, mount }: { url: string; mount: string },
  point?: Point,
  studio?: string,
  webgl = false,
) {
  const query = new URLSearchParams({ package: mount });
  if (studio) query.set('studio', studio);
  if (!point || point.at === 'beginning') return `${url}?${query}`;
  if (!studio) query.set('studio', '1');
  query.set('island', point.island);
  query.set('at', point.at);
  query.set('shot', '1');
  query.set('tier', 'medium');
  if (webgl) query.set('webgl', '1');
  return `${url}devpages/play.html?${query}`;
}
