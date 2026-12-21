import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { CourseMeta, IslandHooks } from '../../src/course/catalog';
import { ISLAND_SIGNS, SEAL_CUES, type IslandQuestsFile } from '../../src/course/pack';
import { STATIONS, challengeId } from '../../src/course/challenges';
import { islandEntry } from '../../src/islands/registry';
import { STORY_CONDITIONS, STORY_EVENTS } from '../../src/game/story';
import type { ScriptStep } from '../../src/game/script';
import { chapterLock, glossaryLock, type CourseLock } from '../../src/learn/course/lock';
import type { ChapterContent, SourceRef } from '../../src/learn/types';
import type { Objective } from '../../src/learn/learning';
import type { LinesFile, VoiceLineDefinition } from '../voice/lines';
import { atlas, hash, type Draft } from './topic';

export function write(path: string, data: unknown) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof data === 'string' ? data : JSON.stringify(data));
}

/** Juno's line about the chart: how many islands, in order, and what finishing one earns. */
export function routeLine(names: readonly string[]): string {
  const order =
    names.length === 1 ? names[0] : `${names.slice(0, -1).join(', ')}, then ${names[names.length - 1]}`;
  const count = names.length === 1 ? "There's one island" : `There are ${names.length} islands`;
  return `${count} on our chart: ${order}. Finish an island's quests to earn its Seal.`;
}

/** Generate only game-owned wiring. Lesson words, assessment keys and the route come from the review. */
export function compile(draft: Draft, dir: string) {
  const { brief, lessons, briefing } = draft;
  const { id, version, title, description, why, audience, tagline, language, license, copyright } = brief;
  const save = (path: string, data: unknown) => write(join(dir, path), data);
  const lines: VoiceLineDefinition[] = [];
  function say(id: string, speaker: string, text: string) {
    lines.push({ id, speaker, text });
    return id;
  }
  const chapters = lessons.map(({ island, title }, i) => {
    const num = String(i).padStart(2, '0');
    return { id: `${num}-${island}`, short: `ch${num}`, title };
  });
  const glossary = lessons
    .flatMap((l) => l.glossary)
    .map((g) => `## ${g.term}\n\n${g.definition}\n`)
    .join('\n');
  const notice = `${copyright}\n${license}\n`;
  const lock: CourseLock = {
    $comment: 'Bundled source. sha is the first 40 digits of the reviewed draft SHA-256.',
    repo: `bundled/${id}`,
    ref: `v${version}`,
    sha: hash(JSON.stringify(draft)).slice(0, 40),
    syncedAt: new Date().toISOString(),
    catalog: chapters.map(({ id, title }) => ({ id, title, num: id.slice(0, 2) })),
    chapters: {},
    glossary: glossaryLock(glossary, hash),
    license: { hash: hash(notice).slice(0, 12) },
    images: {},
  };
  save('public/course/GLOSSARY.md', glossary);
  save('public/course/LICENSE', notice);
  save(
    'public/course/README.md',
    `# ${title}\n\n${description}\n\n${chapters.map((c) => `- [${c.title}](./${c.short}/README.md)`).join('\n')}\n\n${notice}`,
  );
  const objectives: Objective[] = [];
  const hooks: Record<string, IslandHooks> = {};
  const labels: Record<string, unknown> = {};
  const meta: CourseMeta = {
    id,
    version,
    title,
    tagline,
    description,
    about: {
      ...(why ? { why } : {}),
      learn: [...new Set(brief.route.flatMap((r) => r.goals.map((g) => g.objective)))].slice(0, 6),
      audience,
    },
    language,
    voice: false,
    source: { kind: 'bundled', license, copyright, chapters },
    voyage: 'route',
    islands: lessons.map((lesson, i) => ({
      island: lesson.island,
      chapter: chapters[i].id,
      label: `${chapters[i].id.slice(0, 2)} · ${lesson.title}`,
      minutes: lesson.minutes,
      seal: `Seal of ${islandEntry(lesson.island).name}`,
      topics: brief.route[i].goals.map((g) => g.objective),
      arrival: { eyebrow: lesson.title, line: lesson.welcome },
    })),
    hooks: {
      briefing: {
        lines: [
          say('intro', 'Juno', briefing),
          ...(why ? [say('why', 'Juno', why)] : []),
          say('route', 'Juno', routeLine(lessons.map((l) => islandEntry(l.island).name))),
        ],
        chest: say('chest', 'Juno', 'Open the chest to start your voyage.'),
      },
      sail: { line: say('sail', 'Wingman', 'Check your chart for the next destination.') },
      islands: hooks,
      npcVoiced: {},
      setPieces: {},
      battles: {},
    },
  };
  const tips = {
    nav: say('nav', 'Wingman', 'Follow the compass to your next task.'),
    starfish: say('fish', 'Wingman', 'Look for starfish along the way.'),
  };
  for (const [i, lesson] of lessons.entries()) {
    const { island, title, sections, tasks } = lesson;
    const { goals } = brief.route[i];
    const place = atlas.find((p) => p.island === island)!;
    const { id: chapter, short } = chapters[i];
    const num = chapter.slice(0, 2);
    const prefix = `lesson${num}`;
    const markdown =
      `# ${title}\n\n` +
      sections
        .map((s, j) => {
          const aims = tasks.flatMap((t, k) => (t.section === j + 1 ? [goals[k].objective] : []));
          return `## ${s.title}\n\n${[...aims, s.text].join('\n\n')}\n`;
        })
        .join('\n');
    save(`public/course/${short}/README.md`, markdown);
    const doc = chapterLock(markdown, chapter, title, short, hash, () => null);
    lock.chapters[chapter] = doc;
    const anchors = Object.keys(doc.sections).filter((a) => doc.sections[a].level === 2);
    if (anchors.length !== sections.length) throw new Error(`${chapter}: expected one heading per section`);
    const source = (j: number): SourceRef => ({
      chapter,
      anchor: anchors[j],
      hash: doc.sections[anchors[j]].hash,
    });
    const pages = sections.map(({ title, text, figure }, j) => ({
      id: `${prefix}.page${j}`,
      title,
      caption: text,
      figure,
      source: source(j),
    }));
    const terms = lesson.glossary.map((g, j) => ({ ...g, id: `term${num}-${j}` }));
    const trial = `${prefix}.trial`;
    const voiced: Record<string, SourceRef> = {};
    const welcome = say(`${prefix}.welcome`, 'Wingman', lesson.welcome);
    hooks[island] = { welcome: [welcome, '@nav', '@starfish'], tips };
    voiced[welcome] = source(0);
    labels[`arrival:${island}`] = {
      game: 'arrival',
      k: place.name,
      t: title,
      b: lesson.welcome,
      ch: num,
      c: title,
      source: source(0),
    };
    const scripts: Record<string, ScriptStep[]> = {};
    const targets: Record<string, { ids: string[]; label: string }> = {};
    const ids = goals.map((_, j) => `${prefix}.${j}`);
    const quizzes = tasks.flatMap((task, j) => {
      const quest = ids[j];
      const { npc, objective, id, site, puzzle } = goals[j];
      const instructor = place.instructors.find((n) => n.id === npc)!;
      const ref = source(task.section - 1);
      const practice = `${quest}.practice`;
      const test = `${quest}.test`;
      const line = say(`${quest}.teach`, speakerFor(npc, instructor.name), task.dialogue);
      voiced[line] = ref;
      objectives.push({
        id,
        chapter,
        text: objective,
        source: ref,
        covers: { quests: [quest], quizzes: [practice, test] },
      });
      targets[`${quest}:start`] = { ids: [`npc:${npc}`], label: instructor.name };
      let steps: ScriptStep[] = [{ say: line }];
      if (!j) steps.push(...terms.map((t) => ({ term: t.id })));
      steps.push({ page: pages[task.section - 1].id });
      if (puzzle && site) {
        const station = STATIONS[site];
        targets[`${quest}:puzzle`] = { ids: [challengeId(quest)], label: station.label };
        targets[`${quest}:solved`] = targets[`${quest}:start`];
        labels[`puzzle:${quest}`] = {
          game: 'puzzle',
          k: station.label,
          t: objective,
          b: station.effect,
          ch: num,
          c: title,
          source: ref,
        };
        steps.push({ quest, step: 'puzzle' });
        scripts[quest] = steps;
        // Back from the station: the instructor notes the solve and points to what's next.
        const after = goals[j + 1];
        const nextName = after && place.instructors.find((n) => n.id === after.npc)!.name;
        const back = say(
          `${quest}.return`,
          speakerFor(npc, instructor.name),
          !after
            ? 'Nicely done. Now for the Trial.'
            : after.npc === npc
              ? 'Nicely done. Talk to me again for the next job.'
              : `Nicely done. ${nextName} has the next job for you.`,
        );
        voiced[back] = ref;
        steps = [{ say: back }];
      } else steps.push({ quiz: practice });
      if (j === tasks.length - 1) {
        steps.push(...pages.map((p) => ({ file: p.id })), { trial });
        // Steps after a trial run only once it's passed: the island's Seal moment, then the cheer.
        if (SEAL_CUES[island]) steps.push({ cue: SEAL_CUES[island] });
        steps.push({ cue: 'celebrate' });
      }
      steps.push({ quest, step: 'done' });
      if (ids[j + 1]) steps.push({ quest: ids[j + 1], step: 'start' });
      scripts[puzzle ? `${quest}.return` : quest] = steps;
      return [
        { ...task.practice, id: practice, source: ref },
        { ...task.trial, id: test, source: ref },
      ];
    });
    const content: ChapterContent = {
      chapter,
      images: [],
      quizzes,
      pages,
      glossary: terms,
      voiced,
      chests: place.treasure.map((id, j) => ({
        id,
        page: pages[j % pages.length].id,
        doubloons: 5,
        kind: id.startsWith('B') ? 'bottle' : 'chest',
      })),
      trials: [
        {
          id: trial,
          title: `${title} Trial`,
          items: ids.map((q) => `${q}.test`),
          reward: { seal: meta.islands[i].seal!, doubloons: 10 },
        },
      ],
    };
    save(`chapters/${chapter}.json`, content);
    const last = ids[ids.length - 1];
    const next = lessons[i + 1];
    const quests: IslandQuestsFile = {
      island,
      tracker: {
        chapter: meta.islands[i].label,
        goal: title,
        next: next ? `Sail to ${islandEntry(next.island).name}.` : 'You’ve earned every Seal.',
      },
      quests: goals.map((g, j) => ({
        id: ids[j],
        ...(g.puzzle && g.site
          ? { challenge: { ...g.puzzle, site: g.site, quiz: `${ids[j]}.practice` } }
          : {}),
        title: g.objective,
        task: g.objective,
        steps: {
          start: `Talk to ${targets[`${ids[j]}:start`].label}.`,
          ...(g.puzzle && g.site
            ? {
                puzzle: `Use the ${STATIONS[g.site].label}.`,
                solved: `Return to ${targets[`${ids[j]}:start`].label}.`,
              }
            : {}),
          done: 'Complete.',
        },
      })),
      targets,
      scripts,
      beats: goals.flatMap((g, j) => [
        {
          npc: g.npc,
          script: ids[j],
          when: { ...(j ? { [ids[j - 1]]: 'done' } : {}), [ids[j]]: [null, 'start'] },
        },
        ...(g.puzzle ? [{ npc: g.npc, script: `${ids[j]}.return`, when: { [ids[j]]: 'solved' } }] : []),
      ]),
      // Everyone on the island has something to say, so no resident stands silent.
      barks: Object.fromEntries(
        place.residents.map((n) => {
          const guide = place.instructors.find((p) => p.id === goals[0].npc)!;
          const pointer =
            n.id === guide.id
              ? `Come find me when you're ready for the ${title} lessons.`
              : `Here for the ${title} lessons? ${guide.name}'s the one to see.`;
          return [n.id, ['Good sailing, Captain!', pointer, 'Fine day for it. Enjoy the island!']];
        }),
      ),
      signs: Object.fromEntries(
        (ISLAND_SIGNS[island] ?? []).map((key, j) => [key, sections[j % sections.length].title]),
      ),
      story: {
        conditions: Object.fromEntries(
          STORY_CONDITIONS[island].map((c) => [
            c,
            c === 'firstVisit'
              ? { [ids[0]]: [null, 'start'] }
              : c === 'trialStarted'
                ? { [last]: 'start' }
                : ['gondolaOpen', 'secondBridge', 'basketOpen'].includes(c)
                  ? {}
                  : { [last]: 'done' },
          ]),
        ),
        events: Object.fromEntries(
          STORY_EVENTS[island].map((e) => [
            e,
            e === 'landed' ? [{ when: { [ids[0]]: null }, set: { [ids[0]]: 'start' } }] : [],
          ]),
        ),
      },
    };
    save(`quests/${island}.json`, quests);
    for (const { site, mechanic } of place.sites)
      save(`puzzles/${site}.json`, { id: site, mechanic, disabled: true });
  }
  save('course.json', meta);
  save('labels.json', { labels });
  save('learning.json', {
    labels: { kicker: 'Practice', checklist: 'Activities', tool: title },
    objectives,
    appTasks: [],
    reflections: [],
    learned: {},
  });
  save('boards.json', {
    header: { sign: ['Course notices', 'Chapter {num} · {title}'], kicker: 'Course notices · Chapter {num}' },
    pins: [
      {
        link: 'chapter',
        label: 'This chapter',
        sign: '{num} · {title}',
        text: '{num} · {title}',
        aria: 'Chapter {num}, {title}',
      },
      { link: 'home', label: 'The whole course', sign: 'Course guide', text: title, aria: title },
    ],
    skip: { anchors: [], titlePrefixes: [] },
  });
  save('lock.json', lock);
  save('voice/lines.json', { set: id, lines } satisfies LinesFile);
  return { meta, lines };
}

function speakerFor(npc: string, name: string) {
  const names: Record<string, string> = {
    rhea: 'Rhea',
    oak: 'Oak',
    elder: 'Maren',
    stroud: 'Stroud',
    elspeth: 'Elspeth',
    aidan: 'Aidan',
    brigid: 'Brigid',
    ewan: 'Ewan',
    fergus: 'Fergus',
    seren: 'Seren',
    noor: 'Noor',
    paloma: 'Paloma',
    calla: 'Calla',
    doran: 'Doran',
    iris: 'Iris',
    agnes: 'Agnes',
    ansel: 'Ansel',
    greta: 'Greta',
    silas: 'Silas',
  };
  return names[npc] ?? name.split(' ')[0];
}
