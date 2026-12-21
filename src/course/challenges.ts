import type { IslandId } from '../islands/registry';
import { numericCorrect } from '../learn/numeric';
import type { Quiz, SightFigure } from '../learn/types';
import type { IslandQuestsFile } from './pack';

/** The course selects a control. Only the game can supply its position, camera and effects. */
export const CHALLENGE_TYPES = {
  choice: ['mc', 'scenario'],
  classify: ['multi'],
  match: ['matching'],
  sequence: ['ordering'],
  measurement: ['numeric'],
  dial: ['mc'],
} as const satisfies Record<string, readonly Quiz['type'][]>;

type Mechanic = keyof typeof CHALLENGE_TYPES;
export interface ChallengeSpec {
  mechanic: Mechanic;
  difficulty: 'guided' | 'standard' | 'expert';
  rule?: 'height-from-elevation' | 'cable-length';
  /** Additional readings, chosen once per voyage. The practice figure is the first reading. */
  variants?: readonly { distance: number; angle: number; reference?: number }[];
}

export interface Challenge extends ChallengeSpec {
  site: string;
  quiz: string;
}

interface Station {
  island: IslandId;
  label: string;
  effect: string;
  /** For a circuit, the actual lamp at which the player works. */
  place?: string;
  /** A dial's stops, in order; each option's id is one. */
  positions?: readonly string[];
  /** What a dial's stops are, so option text can name them. */
  stops?: string;
  /** The only stop that completes the station's effect, when there is one. */
  finish?: string;
}

export const STATIONS: Readonly<Record<string, Station>> = {
  lighthouse: { island: 'anchorage', label: 'Point lighthouse', effect: 'Light the beacon' },
  crane: { island: 'anchorage', label: 'Crane capstan', effect: 'Turn the jib and raise the banner' },
  sluice: { island: 'anchorage', label: 'Mill gate', effect: 'Raise the sluice gate' },
  'mole-light': { island: 'meridian', label: 'Harbour lookout', effect: 'Light the harbour beacon' },
  'flag-hoist': { island: 'thousand-bough', label: 'Signal mast', effect: 'Raise the signal flag' },
  'drydock-ring': {
    island: 'keelhaven',
    place: 'lookout',
    label: 'Drydock lookout',
    effect: 'Light the lookout lamp',
  },
  'lock-flight': {
    island: 'keelhaven',
    place: 'gate1',
    label: 'First lock gate',
    effect: 'Raise the lock and move the hull',
  },
  'pattern-book': { island: 'guildcrest', place: 'desk', label: 'Copy desk', effect: 'Open the copied page' },
  toolbelt: { island: 'guildcrest', place: 'roll', label: 'Roll board', effect: 'Raise the guild banner' },
  'mirror-beams': {
    island: 'sunspire',
    place: 'mirror',
    label: 'Signal mirror',
    effect: 'Direct the beam to the spire',
    positions: ['cliff', 'butte', 'dunes', 'sea', 'town', 'spire'],
    stops: 'places the beam can reach',
    finish: 'spire',
  },
  'sealed-crate': { island: 'sunspire', place: 'bench', label: 'Crate bench', effect: 'Open the crate' },
  'borrowed-board': { island: 'inkwell', place: 'card', label: 'Notice board', effect: 'Move the card' },
  'two-hands': { island: 'inkwell', place: 'mate', label: 'Shared slate', effect: 'Add the second mark' },
  'shared-chart': { island: 'inkwell', place: 'soundings', label: 'Soundings desk', effect: 'Ink the chart' },
  'the-lever': { island: 'tidewheel', place: 'lever', label: 'Great lever', effect: 'Run the wheel works' },
  'gears-and-bells': {
    island: 'tidewheel',
    place: 'ring',
    label: 'Clock crank',
    effect: 'Set the lighthouse clock',
    positions: ['8', '9', '10', '11', '12'],
    stops: 'clock hours',
  },
};

function stationAt(island: string, site: string): Station | undefined {
  const station = Object.hasOwn(STATIONS, site) ? STATIONS[site] : undefined;
  return station?.island === island ? station : undefined;
}

export const challengeId = (quest: string) => `station:${quest}`;

/** Same geometry as the sight. The reference height is not part of a sloping cable. */
export function sightMeasurement(figure: Pick<SightFigure, 'distance' | 'angle' | 'reference'>) {
  const rise = figure.distance * Math.tan((figure.angle * Math.PI) / 180);
  return { rise, height: rise + (figure.reference ?? 0), cable: Math.hypot(figure.distance, rise) };
}

/** Construct the actual question from a bounded reading, never a course-supplied expression. */
export function challengeQuiz(spec: ChallengeSpec, quiz: Quiz, variant: number): Quiz {
  const hints = spec.difficulty === 'expert' ? undefined : quiz.hints;
  if (spec.mechanic !== 'measurement') return { ...quiz, hints };
  if (quiz.type !== 'numeric' || !quiz.figure || !spec.rule)
    throw new Error('A measurement needs a numeric sight');
  const reading = variant === 0 ? quiz.figure : spec.variants?.[variant - 1];
  if (!reading) throw new Error('Unknown puzzle variant');
  const figure = { ...quiz.figure, ...reading };
  const { height, cable } = sightMeasurement(figure);
  const value = spec.rule === 'height-from-elevation' ? height : cable;
  const answer = Number(value.toFixed(quiz.decimals));
  const given = `Distance: ${figure.distance} m · Elevation: ${figure.angle}° · Eye height: ${figure.reference ?? 0} m.`;
  return {
    ...quiz,
    answer,
    hints,
    prompt: `${given} ${quiz.prompt}`,
    figure: spec.difficulty === 'expert' ? undefined : figure,
    explain: {
      ...quiz.explain,
      correct: `${quiz.explain.correct} ${answer.toFixed(quiz.decimals)} ${quiz.unit}.`,
    },
  };
}

export function checkMechanic(island: string, site: string, spec: ChallengeSpec, type: Quiz['type']) {
  const station = stationAt(island, site);
  if (!station) throw new Error(`${island}: ${site} has no playable station`);
  const types: readonly string[] = CHALLENGE_TYPES[spec.mechanic];
  if (!types.includes(type)) throw new Error(`${site}: ${spec.mechanic} requires ${types.join(' or ')}`);
  if (spec.mechanic === 'dial' && !station.positions) throw new Error(`${site} has no dial`);
  if (spec.mechanic !== 'dial' && station.positions) throw new Error(`${site} requires a dial`);
  if (spec.mechanic === 'measurement' ? !spec.rule : spec.rule || spec.variants)
    throw new Error(`${site}: only measurements use a calculation rule and readings`);
  return station;
}

/** Run at review, packaging and download. A malformed answer must not leave a quest blocked. */
export function checkChallenge(island: string, spec: Challenge, q: Quiz) {
  const station = checkMechanic(island, spec.site, spec, q.type);
  const fail = (problem: string): never => {
    throw new Error(`${spec.site}: ${problem}`);
  };
  if (spec.difficulty === 'guided' && !q.hints?.[0]?.trim()) fail('guided play needs a first hint');
  if (!q.prompt.trim() || !q.explain.correct.trim() || !q.explain.wrong.trim())
    fail('missing prompt or feedback');
  if ('options' in q) {
    const ids = new Set(q.options.map((o) => o.id));
    const answers = q.type === 'multi' ? q.answers : [q.answer];
    if (
      ids.size !== q.options.length ||
      answers.some((a) => !ids.has(a)) ||
      new Set(answers).size !== answers.length ||
      q.options.some((o) => !o.text.trim()) ||
      new Set(q.options.map((o) => o.text.trim())).size !== q.options.length
    )
      fail('invalid choices');
    if (spec.mechanic === 'dial') {
      const stops = station.positions!;
      if (q.options.length !== stops.length || q.options.some((o, i) => o.id !== stops[i]))
        fail(`dial options must follow ${stops.join(', ')}`);
      if (station.finish && answers[0] !== station.finish)
        fail(`only ${station.finish} completes the station`);
    }
  }
  if (q.type === 'ordering' || q.type === 'matching') {
    const groups =
      q.type === 'ordering' ? [q.items] : [q.pairs.map((p) => p.left), q.pairs.map((p) => p.right)];
    for (const group of groups) {
      if (
        group.some((o) => !o.text.trim()) ||
        new Set(group.map((o) => o.id)).size !== group.length ||
        new Set(group.map((o) => o.text.trim())).size !== group.length
      )
        fail('ambiguous items');
    }
  }
  if (q.type === 'numeric') {
    if (!q.figure?.alt.trim() || q.unit !== 'm') fail('supply a labelled sight in metres');
    if (
      !q.figure ||
      q.figure.distance > 100000 ||
      q.figure.angle < 1 ||
      q.figure.angle > 89 ||
      (q.figure.reference ?? 0) > 1000 ||
      (q.figure.station ?? 0) > 100000
    )
      fail('reading is outside instrument limits');
    if (q.figure && spec.variants?.length) {
      // Each voyage shows one reading, so a fixed value in the words would contradict the figure.
      const values = [q.figure, ...spec.variants].flatMap((r) => [r.distance, r.angle, r.reference ?? 0]);
      const texts = [q.prompt, ...(q.hints ?? []), q.explain.correct, q.explain.wrong];
      for (const value of new Set(values.filter((v) => v > 0)))
        if (
          texts.some((t) =>
            new RegExp(`(?<![\\d.])${String(value).replace('.', '\\.')}(?![\\d]|\\.\\d)`).test(t),
          )
        )
          fail(`a reading (${value}) is written in the question; the game adds each voyage's reading`);
    }
    for (let i = 0; i <= (spec.variants?.length ?? 0); i++) {
      const sample = challengeQuiz(spec, q, i);
      if (
        sample.type !== 'numeric' ||
        !numericCorrect(sample, sample.answer.toFixed(q.decimals)) ||
        sample.answer <= 0 ||
        q.tolerance >= sample.answer
      )
        fail(`unusable measurement ${i + 1}`);
      if (i === 0 && sample.type === 'numeric' && sample.answer !== q.answer)
        fail('answer does not match the calculated first reading');
    }
  }
}

export function checkStations(file: IslandQuestsFile, quizzes: readonly Quiz[]) {
  const used = new Set<string>();
  for (const quest of file.quests) {
    const spec = quest.challenge;
    if (!spec) continue;
    const q = quizzes.find((q) => q.id === spec.quiz);
    const action = (step: string) => file.beats.find((beat) => beat.script && beat.when?.[quest.id] === step);
    const closing = action('solved');
    if (
      !q ||
      used.has(spec.site) ||
      !quest.steps.puzzle ||
      !quest.steps.solved ||
      !file.targets[`${quest.id}:puzzle`]?.ids.includes(challengeId(quest.id)) ||
      !Object.values(file.scripts).some((steps) =>
        steps.some((s) => 'quest' in s && s.quest === quest.id && s.step === 'puzzle'),
      ) ||
      !closing?.script ||
      !file.scripts[closing.script]?.some((s) => 'quest' in s && s.quest === quest.id && s.step === 'done') ||
      !file.targets[`${quest.id}:solved`]?.ids.includes(`npc:${closing.npc}`)
    )
      throw new Error(`${quest.id}: invalid station, quiz or compass target`);
    used.add(spec.site);
    checkChallenge(file.island, spec, q);
  }
}
