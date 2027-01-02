import { unpackCourse } from '../../../src/course/unpack';
import type { CourseMeta } from '../../../src/course/catalog';
import type { IslandQuests, PackFiles } from '../../../src/course/pack';
import type { LearningFile } from '../../../src/learn/learning';
import type { ChapterContent, Quiz } from '../../../src/learn/types';

/** Reconstruct only the published lesson content. The server validates the result before import. */
export function readPlayerZip(data: Uint8Array): unknown {
  const files = unpackCourse(data);
  const read = (path: string) => {
    if (!files[path]) throw new Error(`Missing ${path} in course ZIP.`);
    return JSON.parse(new TextDecoder().decode(files[path]));
  };
  if (files['topic.json']) return read('topic.json');
  const meta: CourseMeta = read('course.json');
  const core: PackFiles = read('core.json');
  const objectives = (core['learning.json'] as LearningFile).objectives;
  const lines: { id: string; text: string }[] = read('voice/manifest.json').lines;
  const say = (id: string) => lines.find((l) => l.id === id)?.text;
  const stops = meta.islands.map(({ chapter, island, minutes, arrival }, i) => {
    const part: PackFiles = read(`parts/${chapter}.json`);
    const key = `chapters/${chapter}.json`;
    const { pages, quizzes } = part[key] as ChapterContent;
    const { glossary } = core[key] as ChapterContent;
    const path = `quests/${island}.json`;
    const { scripts, targets } = part[path] as IslandQuests;
    const { quests } = core[path] as IslandQuests;
    function question(id: string) {
      const q: Quiz | undefined = quizzes.find((q) => q.id === id);
      if (!q) throw new Error(`Missing question ${id}.`);
      return Object.fromEntries(Object.entries(q).filter(([key]) => key !== 'id' && key !== 'source'));
    }
    const tasks = quests.map((q) => {
      const obj = objectives.find((o) => o.covers.quests?.includes(q.id));
      const ids = obj?.covers.quizzes;
      const line = scripts[q.id]?.find((step) => 'say' in step);
      if (!obj || !ids || !line || !('say' in line))
        throw new Error('This package does not contain a Studio lesson.');
      return {
        goal: obj.id,
        section: pages.findIndex((p) => p.source.anchor === obj.source.anchor) + 1,
        dialogue: say(line.say),
        practice: question(ids[0]),
        trial: question(ids[1]),
      };
    });
    const goals = quests.map((q, j) => {
      const base = {
        id: tasks[j].goal,
        objective: q.title,
        npc: targets[`${q.id}:start`].ids[0].slice(4),
        activity: tasks[j].practice.type,
      };
      if (!q.challenge) return base;
      const puzzle = Object.fromEntries(
        Object.entries(q.challenge).filter(([key]) => key !== 'site' && key !== 'quiz'),
      );
      return { ...base, site: q.challenge.site, puzzle };
    });
    return {
      route: { island, goals },
      lesson: {
        island,
        title: meta.source.chapters[i].title,
        minutes,
        welcome: arrival?.line,
        sections: pages.map(({ title, caption, figure, plot, diagram, explorer }) => ({
          title,
          text: caption,
          figure,
          plot,
          diagram,
          explorer,
        })),
        glossary: glossary.map(({ term, definition }) => ({ term, definition })),
        tasks,
      },
    };
  });
  const { id, title, version, language, description, tagline, about, source } = meta;
  return {
    brief: {
      id,
      title,
      version,
      language,
      description,
      tagline,
      why: about?.why,
      audience: about?.audience,
      license: source.license,
      copyright: source.copyright,
      route: stops.map((s) => s.route),
    },
    briefing: say(meta.hooks.briefing.lines[0]),
    lessons: stops.map((s) => s.lesson),
  };
}
