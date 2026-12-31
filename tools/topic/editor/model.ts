import { CHALLENGE_TYPES, type ChallengeSpec } from '../../../src/course/challenges';
import type { Brief, Draft, Lesson, atlas } from '../topic';
import type { ProjectState } from '../projects';
import type { Job } from '../studio';
import type { speechConnection } from '../credentials';
import type { Proposal } from '../agent/changes';

declare global {
  const studio: { token: string } | null;
  const courseData: {
    atlas: typeof atlas;
    draft: Draft | null;
    explorers: import('../../../src/learn/explorer').Explorer[];
  };
}
export type State = ProjectState & {
  agent: Proposal | null;
  agentVersion: number;
  speech: ReturnType<ReturnType<typeof speechConnection>['info']>;
  ai: { endpoint: string; model: string } | null;
  remembered: boolean;
  scope: string;
  job: Job | null;
  preview: { url: string; name: string } | null;
};
export type Stop = Brief['route'][number];
export type Goal = Stop['goals'][number];
export type Task = Lesson['tasks'][number];
export type Question = Task['practice'];
export type Port = (typeof atlas)[number];
export const questions = {
  mc: 'Choose one',
  scenario: 'Scenario',
  multi: 'Choose several',
  ordering: 'Put in order',
  matching: 'Match pairs',
  numeric: 'Enter a number',
};
export const mechanics = {
  choice: 'Choose an answer',
  classify: 'Sort items',
  sequence: 'Put in order',
  match: 'Match pairs',
  measurement: 'Measure and calculate',
  dial: 'Turn the dial',
};
export const difficulties = {
  guided: 'Guided · start with a hint',
  standard: 'Standard · hints on request',
  expert: 'Expert · no hints',
};
export const environments: Record<Stop['island'], string> = {
  anchorage: 'A tropical harbor with a lighthouse and a busy pier.',
  meridian: 'A fortified port below a volcanic peak.',
  'thousand-bough': 'A forest village high in the branches of a great tree.',
  keelhaven: 'A shipyard sheltered by steep green cliffs.',
  guildcrest: 'A hillside guild town with a stone abbey.',
  sunspire: 'A sandstone mesa with a solar observatory.',
  inkwell: 'White terraces and a hilltop dome above the sea.',
  tidewheel: 'A volcanic harbor with waterworks and a tide clock.',
};
export function port(id: string) {
  return courseData.atlas.find((p) => p.island === id)!;
}
export function unique(prefix: string, used: string[]) {
  let n = 1;
  while (used.includes(`${prefix}-${n}`)) n++;
  return `${prefix}-${n}`;
}
export function newGoal(brief: Brief, place: Port, copy?: Goal, previous?: Brief): Goal {
  const id = unique(
    'goal',
    [...brief.route, ...(previous?.route ?? [])].flatMap((stop) => stop.goals.map((g) => g.id)),
  );
  return {
    id,
    objective: copy?.objective ?? '',
    ...(copy?.guidance ? { guidance: copy.guidance } : {}),
    npc: place.instructors.find((n) => n.id === copy?.npc)?.id ?? place.instructors[0].id,
    activity: copy?.activity ?? 'mc',
  };
}
export function addStop(brief: Brief, place: Port, copy?: Stop, previous?: Brief) {
  const stop: Stop = { island: place.island, goals: [] };
  brief.route.push(stop);
  for (const g of copy?.goals ?? [undefined]) stop.goals.push(newGoal(brief, place, g, previous));
}
export function blank(): Brief {
  const brief: Brief = {
    id: '',
    title: '',
    version: 1,
    tagline: '',
    description: '',
    audience: '',
    language: 'en',
    copyright: 'Course author',
    license: 'All rights reserved',
    route: [],
  };
  return brief;
}
export function move<T>(list: T[], from: number, to: number) {
  list.splice(to, 0, ...list.splice(from, 1));
}
export function overviewErrors(b: Brief) {
  const errors: Record<string, string> = {};
  for (const [key, message] of Object.entries({
    title: 'Enter a course title.',
    tagline: 'Add a short line for the course card.',
    description: 'Describe what the player will do.',
    audience: 'Tell us who should take this course.',
    copyright: 'Enter the name of the rights holder.',
    license: 'Choose the terms for sharing your course.',
  })) {
    if (!String(b[key as keyof Brief] ?? '').trim()) errors[key] = message;
  }
  if (!/^[a-z][a-z0-9-]{0,49}$/.test(b.id))
    errors.id = 'Use up to 50 lowercase letters, numbers or hyphens. Start with a letter.';
  if (!Number.isInteger(b.version) || b.version < 1) errors.version = 'Enter a whole number starting at 1.';
  if (!/^[a-z]{2}(-[A-Z]{2})?$/.test(b.language))
    errors.language = 'Use a language code such as en or en-GB.';
  return errors;
}
export function goalProblem(b: Brief, g: Goal) {
  if (!g.objective.trim()) return 'Describe one thing the player will learn.';
  if (
    !/^[a-z][a-z0-9-]{0,49}$/.test(g.id) ||
    b.route.flatMap((s) => s.goals).filter((a) => a.id === g.id).length !== 1
  )
    return 'Use a unique objective ID in Advanced settings.';
  if (
    g.puzzle?.variants?.some(
      (v) =>
        v.distance <= 0 ||
        v.distance > 100000 ||
        v.angle < 1 ||
        v.angle > 89 ||
        (v.reference ?? 0) < 0 ||
        (v.reference ?? 0) > 1000,
    )
  )
    return 'Check each distance (over 0 to 100,000 m), angle (1 to 89°) and eye height (0 to 1,000 m).';
  return '';
}

function complete(q: Question) {
  if (q.type === 'scenario' && !q.situation?.trim()) return false;
  if (!q.prompt.trim() || !q.explain.correct.trim() || !q.explain.wrong.trim()) return false;
  if (
    q.figure &&
    (!q.figure.alt.trim() || q.figure.distance <= 0 || q.figure.angle <= 0 || q.figure.angle >= 90)
  )
    return false;
  switch (q.type) {
    case 'scenario':
    case 'mc':
    case 'multi':
      return (
        q.options.every((o) => o.text.trim()) && (q.type === 'multi' ? q.answers.length > 0 : !!q.answer)
      );
    case 'matching':
      return q.pairs.every((p) => p.left.text.trim() && p.right.text.trim());
    case 'ordering':
      return q.items.every((o) => o.text.trim());
    case 'numeric':
      return (
        !!q.unit.trim() &&
        Number.isInteger(q.decimals) &&
        q.decimals >= 0 &&
        q.decimals <= 6 &&
        q.tolerance >= 0
      );
  }
}

export function checklist(draft: Draft, index: number) {
  const l = draft.lessons[index];
  return {
    Lesson: !!(
      (index || draft.briefing.trim()) &&
      l.title.trim() &&
      l.welcome.trim() &&
      l.minutes > 0 &&
      l.sections.every((s) => s.title.trim() && s.text.trim()) &&
      l.glossary.every((g) => g.term.trim() && g.definition.trim())
    ),
    Dialogue: l.tasks.every((t) => !!t.dialogue.trim()),
    Practice: l.tasks.every(
      (t, j) =>
        complete(t.practice) &&
        (draft.brief.route[index].goals[j].puzzle?.difficulty !== 'guided' ||
          !!t.practice.hints?.[0]?.trim()),
    ),
    Trial: l.tasks.every((t) => complete(t.trial) && t.trial.prompt.trim() !== t.practice.prompt.trim()),
  };
}
export function stationFor(s: Stop, g: Goal) {
  return port(s.island).stations.find((x) => x.site === g.site);
}
export function setPuzzle(g: Goal, mechanic: ChallengeSpec['mechanic']) {
  g.puzzle = {
    mechanic,
    difficulty: g.puzzle?.difficulty ?? 'guided',
    ...(mechanic === 'measurement' ? { rule: 'height-from-elevation' } : {}),
  };
  g.activity = CHALLENGE_TYPES[mechanic][0];
}
export function makeQuestion(type: Question['type'], stop?: Stop, g?: Goal): Question {
  const common = {
    prompt: '',
    explain: { correct: '', wrong: '' },
    ...(g?.puzzle?.difficulty === 'guided' ? { hints: ['', '', ''] as const } : {}),
  };
  const dial = stop && g?.puzzle?.mechanic === 'dial' ? stationFor(stop, g) : undefined;
  const options = (dial?.positions ?? ['a', 'b']).map((id) => ({ id, text: '' }));
  switch (type) {
    case 'mc':
    case 'scenario':
      return {
        ...common,
        type,
        options,
        answer: dial?.finish ?? options[0].id,
        ...(type === 'scenario' ? { situation: '' } : {}),
      };
    case 'multi':
      return { ...common, type, options, answers: ['a'] };
    case 'matching':
      return { ...common, type, pairs: options.map((left) => ({ left, right: { ...left } })) };
    case 'ordering':
      return { ...common, type, items: options };
    case 'numeric':
      return {
        ...common,
        type,
        decimals: 1,
        tolerance: 0.1,
        answer: 0,
        unit: 'm',
        ...(g?.puzzle?.mechanic === 'measurement'
          ? {
              figure: { distance: 40, angle: 45, reference: 0, alt: 'Sight line to the top of the beacon.' },
              answer: g.puzzle.rule === 'cable-length' ? 56.6 : 40,
            }
          : {}),
      };
  }
}
/** Retain the author's work only for the same island, objective and compatible activity. */
export function manualDraft(brief: Brief, old: Draft | null): Draft {
  return {
    brief: structuredClone(brief),
    ...(old?.voices ? { voices: old.voices } : {}),
    briefing: old?.briefing ?? '',
    lessons: brief.route.map((stop) => {
      const lesson = old?.lessons.find((l) => l.island === stop.island);
      const prior = old?.brief.route.find((s) => s.island === stop.island);
      return {
        island: stop.island,
        title: stop.goals[0].objective,
        minutes: 5,
        welcome: '',
        sections: Array.from({ length: 5 }, () => ({ title: '', text: '' })),
        glossary: [{ term: '', definition: '' }],
        ...lesson,
        tasks: stop.goals.map((g) => {
          const t = lesson?.tasks.find((a) => a.goal === g.id);
          const before = prior?.goals.find((a) => a.id === g.id);
          const compatible =
            t &&
            before?.site === g.site &&
            before?.puzzle?.mechanic === g.puzzle?.mechanic &&
            before?.puzzle?.rule === g.puzzle?.rule &&
            t.practice.type === g.activity;
          return {
            goal: g.id,
            dialogue: t?.dialogue ?? '',
            section: t?.section ?? 1,
            practice: compatible ? t.practice : makeQuestion(g.activity, stop, g),
            trial: t?.trial ?? makeQuestion('mc'),
          };
        }),
      };
    }),
  };
}
export function download(data: unknown, filename: string) {
  downloadFile(new Blob([JSON.stringify(data, null, 2) + '\n'], { type: 'application/json' }), filename);
}
export function downloadFile(file: Blob, filename: string) {
  const a = document.createElement('a');
  a.download = filename;
  a.href = URL.createObjectURL(file);
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
