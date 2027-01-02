import { createHash } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import chapterSchema from '../../courses/schemas/chapter.schema.json';
import questSchema from '../../courses/schemas/quests.schema.json';
import {
  CHALLENGE_TYPES,
  STATIONS,
  challengeQuiz,
  checkChallenge,
  checkMechanic,
  type ChallengeSpec,
} from '../../src/course/challenges';
import { ISLAND_LIST, type IslandId } from '../../src/islands/registry';
import { validate, type JsonSchema } from '../../src/util/json-schema';
import type { Quiz, SightFigure } from '../../src/learn/types';
import { exampleAnswer, grade } from '../../src/learn/grade';
import { localVoices, paidVoices, type Casting } from './voices';
import { explorerProblem, type Explorer } from '../../src/learn/explorer';
import { plots, type Plot } from '../../src/learn/plots';
import { diagramProblem, type Diagram } from '../../src/learn/diagram';

// An instructor can introduce a station without running the original course-specific machinery.
const hosts: Record<string, string> = {
  lighthouse: 'nell',
  'mole-light': 'admiral',
  'gear-rack': 'dockhand_b',
  palette: 'nell',
  bard: 'lyra',
  christening: 'nell',
  sluice: 'suri',
  crane: 'pim',
  'first-words': 'juno',
  'crate-yard': 'anders',
  'three-helms': 'rhea',
  'lost-letters': 'pell',
  market: 'oren',
  'channel-routing': 'fen',
  workspaces: 'saffi',
  'flag-hoist': 'oak',
  'practice-session': 'pip',
  'drydock-ring': 'cass',
  'lock-flight': 'stroud',
  retake: 'lyra_keel',
  'pattern-book': 'brigid',
  toolbelt: 'fergus',
  'song-chart': 'lyra_guild',
  'mirror-beams': 'noor',
  'sealed-crate': 'samir',
  'gear-song': 'lyra_sunspire',
  'borrowed-board': 'calla',
  'two-hands': 'petra',
  'shared-chart': 'doran',
  'board-song': 'lyra_inkwell',
  'the-lever': 'ansel',
  'gears-and-bells': 'greta',
  'drum-song': 'lyra_tidewheel',
};

const instructors: Record<IslandId, string[]> = {
  anchorage: ['nell', 'merchant', 'dockhand_b', 'suri', 'pim', 'pol', 'juno', 'lyra'],
  meridian: ['tobias', 'mina', 'lyra_meridian', 'anders', 'rhea', 'oren', 'pell', 'admiral'],
  'thousand-bough': ['tamsin', 'lyra_bough', 'saffi', 'oak', 'fen', 'ines', 'rook', 'pip', 'elder'],
  keelhaven: ['lyra_keel', 'hester', 'dory', 'cass', 'barty', 'stroud', 'arlo', 'ottoline'],
  guildcrest: ['lyra_guild', 'elspeth', 'aidan', 'brigid', 'ewan', 'fergus', 'seren'],
  sunspire: ['lyra_sunspire', 'zahra', 'idris', 'noor', 'samir', 'paloma'],
  inkwell: ['lyra_inkwell', 'thea', 'nikos', 'calla', 'petra', 'doran', 'iris'],
  tidewheel: ['lyra_tidewheel', 'agnes', 'tobin', 'ansel', 'greta', 'nerys', 'silas'],
};

export const activities = ['mc', 'scenario', 'multi', 'ordering', 'matching', 'numeric'] as const;
const speakerNames: Record<string, string> = {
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
export const atlas = await Promise.all(
  ISLAND_LIST.map(async (island) => {
    const code = await island.code();
    const cast = code.cast(new Proxy({}, { get: () => ({ x: 0, z: 0 }), has: () => true }));
    return {
      island: island.id,
      name: island.name,
      instructors: instructors[island.id].map((id) => {
        const npc = cast.find((n) => n.id === id);
        if (!npc) throw new Error(`Unknown instructor ${id} on ${island.id}`);
        return { id, name: npc.name, speaker: speakerNames[id] ?? npc.name.split(' ')[0] };
      }),
      sites: Object.entries(island.puzzles).map(([site, mechanic]) => ({ site, mechanic, npc: hosts[site] })),
      // Everyone you can talk to by E. A market keeper talks at the stall's counter instead.
      residents: cast
        .filter((n) => n.id !== island.market?.keeper.npc)
        .map((n) => ({ id: n.id, name: n.name })),
      stations: Object.entries(STATIONS).flatMap(([site, station]) =>
        station.island === island.id
          ? [
              {
                site,
                npc: hosts[site],
                ...station,
                mechanics: Object.keys(CHALLENGE_TYPES).filter((m) =>
                  station.positions ? m === 'dial' : m !== 'dial',
                ),
              },
            ]
          : [],
      ),
      treasure: code.chests,
    };
  }),
);

interface Goal {
  id: string;
  objective: string;
  guidance?: string;
  npc: string;
  site?: string;
  puzzle?: ChallengeSpec;
  activity: (typeof activities)[number];
}
export interface Brief {
  id: string;
  version: number;
  title: string;
  tagline: string;
  description: string;
  /** Why the topic matters, in a sentence or two: the course's About and Juno's cabin briefing. */
  why?: string;
  audience: string;
  language: string;
  copyright: string;
  license: string;
  route: { island: IslandId; goals: Goal[] }[];
}
type Question<Q = Exclude<Quiz, { type: 'hotspot' }>> = Q extends Quiz ? Omit<Q, 'source' | 'id'> : never;
export interface Lesson {
  island: IslandId;
  title: string;
  minutes: number;
  welcome: string;
  sections: {
    title: string;
    text: string;
    figure?: SightFigure;
    plot?: Plot;
    diagram?: Diagram;
    explorer?: Explorer;
  }[];
  glossary: { term: string; definition: string }[];
  tasks: { goal: string; section: number; dialogue: string; practice: Question; trial: Question }[];
}
export interface Draft {
  brief: Brief;
  briefing: string;
  lessons: Lesson[];
  voices?: Casting;
}

export function readModelJson(message: string): unknown {
  return JSON.parse(
    message
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/\s*```$/, ''),
  );
}

/** Use the final message, not terminal output, which can wrap a line inside a JSON string. */
export function readCopilotResponse(jsonl: string): unknown {
  let message = '';
  for (const line of jsonl.split(/\r?\n/)) {
    if (!line.trim()) continue;
    const event = JSON.parse(line);
    if (event.type === 'assistant.message' && typeof event.data?.content === 'string')
      message = event.data.content;
  }
  if (!message) throw new Error('Copilot CLI returned no course draft.');
  return readModelJson(message);
}

export function assembleDraft(brief: Brief, answer: unknown): unknown {
  if (
    !answer ||
    typeof answer !== 'object' ||
    !('briefing' in answer) ||
    typeof answer.briefing !== 'string' ||
    !('lessons' in answer) ||
    !Array.isArray(answer.lessons)
  )
    throw new Error('Copilot did not return a briefing and lessons.');
  // The model can echo the brief's extra readings on the practice question. Only discard exact
  // duplicates. Conflicting readings must remain visible to the author and fail validation.
  for (const [i, port] of brief.route.entries()) {
    for (const [j, goal] of port.goals.entries()) {
      const practice = answer.lessons[i]?.tasks?.[j]?.practice;
      if (goal.puzzle?.variants && isDeepStrictEqual(practice?.variants, goal.puzzle.variants))
        delete practice.variants;
    }
  }
  return { brief, briefing: answer.briefing, lessons: answer.lessons };
}

const text = { type: 'string', pattern: '\\S' };
const id = { type: 'string', pattern: '^[a-z][a-z0-9-]{0,49}$' };
const list = (items: JsonSchema, minItems = 1) => ({ type: 'array', minItems, items });
const record = (properties: Record<string, JsonSchema>, optional: string[] = []) => ({
  type: 'object',
  properties,
  required: Object.keys(properties).filter((k) => !optional.includes(k)),
  additionalProperties: false,
});
export const briefSchema = record(
  {
    id,
    version: { type: 'integer', minimum: 1 },
    title: text,
    tagline: text,
    description: text,
    why: text,
    audience: text,
    language: { type: 'string', pattern: '^[a-z]{2}(-[A-Z]{2})?$' },
    copyright: text,
    license: text,
    route: list(
      record({
        island: { enum: atlas.map((a) => a.island) },
        goals: list(
          record(
            {
              id,
              objective: text,
              guidance: text,
              npc: text,
              site: text,
              puzzle: { type: 'object' },
              activity: { enum: activities },
            },
            ['site', 'guidance', 'puzzle'],
          ),
        ),
      }),
    ),
  },
  ['why'],
);
const lessonSchema = record({
  island: text,
  title: text,
  minutes: { type: 'integer', minimum: 1 },
  welcome: text,
  sections: list(
    record(
      {
        title: text,
        text,
        figure: { type: 'object' },
        plot: { enum: Object.keys(plots) },
        diagram: chapterSchema.$defs.diagram,
        explorer: chapterSchema.$defs.explorer,
      },
      ['figure', 'plot', 'diagram', 'explorer'],
    ),
    5,
  ),
  glossary: list(record({ term: text, definition: text })),
  tasks: list(
    record({
      goal: id,
      section: { type: 'integer', minimum: 1 },
      dialogue: text,
      practice: { type: 'object' },
      trial: { type: 'object' },
    }),
  ),
});

/** A root for a schema that holds page fields: their `$ref`s point into the chapter schema's `$defs`. */
const pageRoot = (schema: JsonSchema) =>
  ({ ...(schema as object), $defs: chapterSchema.$defs }) as JsonSchema;

function requireShape(schema: JsonSchema, value: unknown, path: string) {
  const error = validate(schema, value, pageRoot(schema))[0];
  if (error) throw new Error(`${path}.${error.path} ${error.message}`);
}

export function checkBrief(input: unknown): asserts input is Brief {
  requireShape(briefSchema, input, 'brief');
  const seen = new Set<string>();
  const route = new Set<string>();
  for (const { island, goals } of (input as Brief).route) {
    const stations = new Set<string>();
    if (route.has(island)) throw new Error(`Duplicate island ${island}`);
    route.add(island);
    const place = atlas.find((a) => a.island === island)!;
    for (const goal of goals) {
      if (seen.has(goal.id)) throw new Error(`Duplicate objective ${goal.id}`);
      seen.add(goal.id);
      if (!place.instructors.some((n) => n.id === goal.npc))
        throw new Error(`${island}: unknown instructor ${goal.npc}`);
      if (
        goal.site &&
        ![...place.sites, ...place.stations].some((s) => s.site === goal.site && s.npc === goal.npc)
      )
        throw new Error(`${goal.id}: ${goal.npc} does not host ${goal.site} on ${island}`);
      if (goal.puzzle) {
        if (!goal.site || stations.has(goal.site))
          throw new Error(`${goal.id}: assign one unused site to this puzzle`);
        if ('quiz' in goal.puzzle || 'site' in goal.puzzle)
          throw new Error(`${goal.id}: reserved puzzle field`);
        const error = validate(
          questSchema.$defs.challenge,
          { ...goal.puzzle, site: goal.site, quiz: 'sample' },
          questSchema,
        )[0];
        if (error) throw new Error(`${goal.id}.puzzle.${error.path} ${error.message}`);
        checkMechanic(island, goal.site, goal.puzzle, goal.activity);
        stations.add(goal.site);
      }
    }
  }
}

function checkQuestion(q: Question, path: string) {
  if (!activities.includes(q.type) || 'source' in q || 'id' in q)
    throw new Error(`${path}: invalid activity or reserved field`);
  const sample = practiceQuiz(q, 'sample');
  if (q.type === 'scenario' && !q.situation?.trim())
    throw new Error(`${path}.situation: Describe the situation.`);
  const issue = validate(chapterSchema.properties.quizzes.items, sample, chapterSchema)[0];
  if (issue) throw new Error(`${path}.${issue.path} ${issue.message}`);
  if (!grade(sample, exampleAnswer(sample)).correct)
    throw new Error(`${path}: the reference answer is not accepted`);
  const ids = (items: readonly { id: string }[]) => {
    const options = new Set(items.map((o) => o.id));
    if (options.size !== items.length) throw new Error(`${path}: repeated option ID`);
    return options;
  };
  if ('options' in q) {
    const options = ids(q.options);
    const answers = q.type === 'multi' ? q.answers : [q.answer];
    if (answers.some((a) => !options.has(a)) || new Set(answers).size !== answers.length)
      throw new Error(`${path}: invalid answer key`);
  }
  if (q.type === 'ordering') ids(q.items);
  if (q.type === 'matching') {
    ids(q.pairs.map((p) => p.left));
    ids(q.pairs.map((p) => p.right));
  }
}

const voices = record(
  {
    kokoro: { type: 'object', additionalProperties: { enum: Object.keys(localVoices) } },
    elevenlabs: { type: 'object', additionalProperties: { enum: Object.keys(paidVoices) } },
  },
  ['kokoro', 'elevenlabs'],
);
const draftSchema = record({ brief: briefSchema, briefing: text, lessons: list(lessonSchema), voices }, [
  'voices',
]);

/** Recovery keeps field types and the editor's layout, but permits unfinished values. */
function editable(schema: JsonSchema): JsonSchema {
  return JSON.parse(
    JSON.stringify(schema, (key, value) => {
      if (
        [
          'pattern',
          'minLength',
          'minimum',
          'maximum',
          'exclusiveMinimum',
          'exclusiveMaximum',
          'uniqueItems',
        ].includes(key)
      )
        return undefined;
      if (key === 'type' && value === 'integer') return 'number';
      if (key === 'answers' && value?.type === 'array') return { ...value, minItems: 0 };
      return value;
    }),
  );
}
const editableBrief = editable({
  ...briefSchema,
  properties: {
    ...briefSchema.properties,
    route: Object.assign({}, briefSchema.properties.route, { minItems: 0 }),
  },
});
const editableDraft = editable(draftSchema);
const editableChapter = editable(chapterSchema);
const editableFigure = editable(chapterSchema.$defs.figure);
const editableQuiz = editable(chapterSchema.properties.quizzes.items);
const editableChallenge = editable(questSchema.$defs.challenge);
const editableQuests = editable(questSchema);
export function checkEditable(brief: unknown, draft: unknown) {
  function plan(value: unknown): asserts value is Brief {
    if (!value || typeof value !== 'object' || !('route' in value) || !Array.isArray(value.route))
      throw new Error('Choose a course plan or Studio backup.');
    // An author can save before choosing an island.
    requireShape(editableBrief, value, 'brief');
    for (const stop of (value as Brief).route) {
      const place = atlas.find((p) => p.island === stop.island)!;
      for (const g of stop.goals) {
        if (!place.instructors.some((n) => n.id === g.npc)) throw new Error('Unknown instructor.');
        if (g.puzzle) {
          const issue = validate(
            editableChallenge,
            { ...g.puzzle, site: g.site, quiz: 'sample' },
            editableQuests,
          )[0];
          if (issue || !place.stations.some((s) => s.site === g.site))
            throw new Error('Check the puzzle settings.');
        }
      }
    }
  }
  plan(brief);
  if (draft === null) return { brief, draft };
  requireShape(editableDraft, draft, 'draft');
  const d = draft as Draft;
  plan(d.brief);
  if (d.lessons.length !== d.brief.route.length) throw new Error('Missing lessons.');
  for (const [i, l] of d.lessons.entries()) {
    const stop = d.brief.route[i];
    if (l.island !== stop.island || l.tasks.length !== stop.goals.length)
      throw new Error('Missing lesson activities.');
    for (const s of l.sections)
      if (s.figure && validate(editableFigure, s.figure, editableChapter).length)
        throw new Error('Invalid lesson diagram.');
    for (const [j, task] of l.tasks.entries()) {
      if (task.goal !== stop.goals[j].id || task.practice.type !== stop.goals[j].activity)
        throw new Error(`${l.island}: task ${j + 1} must match its objective ID and activity.`);
      for (const q of [task.practice, task.trial]) {
        if (
          !activities.includes(q.type) ||
          validate(editableQuiz, practiceQuiz(q, 'sample'), editableChapter).length
        )
          throw new Error('Invalid question format.');
      }
    }
  }
  return { brief, draft: d };
}

function checkActivity(goal: Goal, task: Lesson['tasks'][number], island: IslandId) {
  checkQuestion(task.practice, `${goal.id}.practice`);
  if (goal.puzzle) {
    const spec = { ...goal.puzzle, site: goal.site!, quiz: goal.id };
    const base = practiceQuiz(task.practice, goal.id);
    checkChallenge(island, spec, base);
    for (let v = 0; v <= (spec.variants?.length ?? 0); v++) {
      const actual = challengeQuiz(spec, base, v);
      if (!grade(actual, exampleAnswer(actual)).correct)
        throw new Error(`${goal.id}: unsolvable reading ${v + 1}`);
    }
  }
}
function checkTrial(goal: Goal, task: Lesson['tasks'][number]) {
  checkQuestion(task.trial, `${goal.id}.trial`);
  if (task.practice.prompt.trim() === task.trial.prompt.trim())
    throw new Error(`${goal.id}: use a fresh Trial question`);
}

export interface DraftIssue {
  island: number;
  tab: 'Lesson' | 'Dialogue' | 'Practice' | 'Trial';
  goal?: number;
  page?: number;
  field: string;
  message: string;
}
/** One destination per problem, using the same schemas, grading and station checks as a build. */
export function draftIssues(d: Draft): DraftIssue[] {
  const issues: DraftIssue[] = [];
  for (const issue of validate(draftSchema, d, pageRoot(draftSchema))) {
    const [, i, page, j] =
      /^lessons\[(\d+)\](?:\.sections\[(\d+)\]|\.tasks\[(\d+)\])?/.exec(issue.path) ?? [];
    const field = issue.path.split('.').at(-1)!;
    issues.push({
      island: Number(i ?? 0),
      tab: j ? 'Dialogue' : 'Lesson',
      goal: j ? Number(j) : undefined,
      page: page ? Number(page) : undefined,
      field,
      message:
        field === 'briefing'
          ? 'Write Juno’s welcome.'
          : field === 'welcome'
            ? 'Write the arrival message.'
            : field === 'minutes'
              ? 'Enter a whole number of minutes.'
              : j
                ? 'Write the instructor dialogue.'
                : issue.path.includes('glossary')
                  ? 'Complete the glossary entry.'
                  : `Complete the ${field === 'text' ? 'lesson text' : field}.`,
    });
  }
  for (const [island, l] of d.lessons.entries()) {
    for (const [page, s] of l.sections.entries()) {
      if (s.explorer) {
        const message = explorerProblem(s.explorer);
        if (message) issues.push({ island, page, tab: 'Lesson', field: 'explorer', message });
      }
      if (s.diagram) {
        const message = diagramProblem(s.diagram);
        if (message) issues.push({ island, page, tab: 'Lesson', field: 'diagram', message });
      }
      if (s.figure && validate(chapterSchema.$defs.figure, s.figure, chapterSchema).length)
        issues.push({
          island,
          page,
          tab: 'Lesson',
          field: 'figure',
          message: 'Check the diagram and its description.',
        });
    }
    for (const [goal, t] of l.tasks.entries()) {
      const g = d.brief.route[island]?.goals[goal];
      if (!g) continue;
      if (t.section > l.sections.length)
        issues.push({
          island,
          goal,
          tab: 'Dialogue',
          field: 'section',
          message: 'Choose a supporting page.',
        });
      for (const tab of ['Practice', 'Trial'] as const) {
        try {
          if (tab === 'Practice') checkActivity(g, t, l.island);
          else checkTrial(g, t);
        } catch (e) {
          const text = (e instanceof Error ? e.message : String(e))
            .replace(`${g.id}.${tab.toLowerCase()}.`, '')
            .replace(`${g.id}: `, '');
          const field = text.split(/[. :[]/)[0];
          const descriptions: Record<string, string> = {
            prompt: 'Enter a question.',
            options: 'Complete the answer choices.',
            situation: 'Describe the situation.',
            explain: 'Explain the correct and incorrect answers.',
            hints: 'Check the hints.',
            pairs: 'Complete the matching pairs.',
            items: 'Enter the items in order.',
            unit: 'Enter the answer unit.',
          };
          issues.push({ island, goal, tab, field, message: descriptions[field] ?? text });
        }
      }
    }
  }
  return issues;
}

export function checkDraft(input: unknown): asserts input is Draft {
  requireShape(draftSchema, input, 'draft');
  const { brief, lessons } = input as Draft;
  checkBrief(brief);
  if (lessons.length !== brief.route.length) throw new Error('Expected one lesson per island');
  for (const [i, lesson] of lessons.entries()) {
    const { island, goals } = brief.route[i];
    if (lesson.island !== island || goals.length !== lesson.tasks.length)
      throw new Error(`${island}: incorrect route or missing tasks`);
    for (const [n, section] of lesson.sections.entries()) {
      if (section.explorer) {
        const message = explorerProblem(section.explorer);
        if (message) throw new Error(`${island}.sections[${n}].explorer: ${message}`);
      }
      if (section.diagram) {
        const message = diagramProblem(section.diagram);
        if (message) throw new Error(`${island}.sections[${n}].diagram: ${message}`);
      }
      if (section.figure) {
        const issue = validate(chapterSchema.$defs.figure, section.figure, chapterSchema)[0];
        if (issue) throw new Error(`${island}.sections[${n}].figure.${issue.path} ${issue.message}`);
      }
    }
    for (const [j, task] of lesson.tasks.entries()) {
      const goal = goals[j];
      if (
        goal.id !== task.goal ||
        task.practice.type !== goal.activity ||
        task.section > lesson.sections.length
      )
        throw new Error(
          `${island}/${goal.id}: expected ${goal.activity}, a valid section and the planned objective`,
        );
      checkActivity(goal, task, island);
      checkTrial(goal, task);
    }
  }
}

function practiceQuiz(q: Question, id: string): Quiz {
  return { ...q, id, source: { chapter: '00-lesson', anchor: 'sample', hash: '000000000000' } };
}

export const hash = (text: string) => createHash('sha256').update(text).digest('hex');

export function review(draft: Draft): string {
  const { id, title, version, audience, description, why, tagline, language, license, copyright } =
    draft.brief;
  const lines = [
    `${title} | ${id} v${version} | ${language} | ${audience}`,
    tagline,
    description,
    ...(why ? [`Why: ${why}`] : []),
    `${copyright} | ${license}`,
    `Juno: ${draft.briefing}`,
  ];
  for (const [i, lesson] of draft.lessons.entries()) {
    const place = atlas.find((a) => a.island === lesson.island)!;
    lines.push(
      `\n${i + 1}. ${place.name} (${lesson.island}) | ${lesson.minutes} min | ${lesson.title}`,
      `Wingman: ${lesson.welcome}`,
    );
    for (const [j, s] of lesson.sections.entries()) {
      lines.push(`  ${j + 1}. ${s.title}: ${s.text}${s.figure ? ` ${JSON.stringify(s.figure)}` : ''}`);
      if (s.diagram)
        lines.push(
          `    Diagram: ${s.diagram.alt}`,
          ...s.diagram.steps.map((d, k) => `      ${k + 1}. ${d.caption}`),
        );
      if (s.explorer) {
        const explorer = s.explorer;
        if (explorer.model === 'seasons') {
          lines.push(`    Concept Explorer: ${explorer.title} (${explorer.latitude}° north and south)`);
          for (const step of explorer.steps)
            lines.push(
              `    ${step.title} [${step.focus}, orbit ${step.phase}°, tilt ${step.tilt}°]: ${step.say}`,
            );
          for (const check of explorer.checks)
            lines.push(
              `    ${check.prompt} [${check.target}, orbit ${check.phase}°, tilt ${check.tilt}°] ${check.explain}`,
            );
          continue;
        }
        lines.push(
          `    Concept Explorer: ${explorer.title} (${explorer.run} m across, ${explorer.rise} m up)`,
        );
        for (const step of explorer.steps) {
          lines.push(
            `    ${step.title} [${step.focus}${step.camera ? `, camera: ${step.camera}` : ''}]: ${step.say}`,
          );
          if (step.focus === 'problem')
            lines.push(
              `      Find ${step.unknown ?? explorer.unknown ?? 'adjacent'}. ${step.origin ?? ''}`.trimEnd(),
            );
          if (step.beats) lines.push(`      Timed phrases: ${step.beats.join(' → ')}`);
        }
        for (const check of s.explorer.checks)
          lines.push(`    ${check.prompt} [${check.target}] ${check.explain}`);
      }
    }
    for (const g of lesson.glossary) lines.push(`${g.term}: ${g.definition}`);
    for (const [j, t] of lesson.tasks.entries()) {
      const g = draft.brief.route[i].goals[j];
      if (g.puzzle) {
        const station = STATIONS[g.site!];
        lines.push(
          `  Station: ${station.label} · ${g.puzzle.mechanic} · ${g.puzzle.difficulty} → ${station.effect}`,
        );
        if (g.puzzle.rule)
          for (let v = 0; v <= (g.puzzle.variants?.length ?? 0); v++) {
            const q = challengeQuiz(g.puzzle, practiceQuiz(t.practice, g.id), v);
            if (q.type === 'numeric')
              lines.push(
                `  ${g.puzzle.rule} #${v + 1}: ${q.prompt} → ${q.answer.toFixed(q.decimals)} ${q.unit}`,
              );
          }
      }
      lines.push(
        `  ${g.id} | ${g.objective} | §${t.section} | ${g.npc} at ${g.site ?? 'island'} | ${t.practice.type} → Trial: ${t.trial.type}`,
        ...(g.guidance ? [`  Guidance: ${g.guidance}`] : []),
        `  ${t.dialogue}`,
        `  Practice: ${JSON.stringify(t.practice)}`,
        `  Trial: ${JSON.stringify(t.trial)}`,
      );
    }
  }
  lines.push(
    `\n${draft.lessons.length}/${atlas.length} islands. ${draft.lessons.reduce((n, l) => n + l.tasks.length, 0)} objectives with practice and Trial questions. ${draft.brief.route.flatMap((r) => r.goals).filter((g) => g.puzzle).length} playable stations. Other sites are conversation settings.`,
  );
  return lines.join('\n');
}
