import type { SeasonsExplorer } from './seasons';

export type Ratio = 'sin' | 'cos' | 'tan';
export type Side = 'opposite' | 'adjacent' | 'hypotenuse';
export const stages = ['problem', 'choose', 'substitute', 'isolate', 'calculate', 'answer'] as const;
export type Stage = (typeof stages)[number];
export const unknowns = ['adjacent', 'opposite', 'hypotenuse', 'angle'] as const;
export type Unknown = (typeof unknowns)[number];
export type Focus = 'scene' | 'run' | 'rise' | 'cable' | 'swap' | 'scale' | 'measure' | Ratio | Stage;
export type CameraShot = 'front' | 'scenic' | 'left' | 'right';
export interface NarratedStep {
  title: string;
  say: string;
  cue?: string;
  hold?: boolean;
}
export interface StoryStep extends NarratedStep {
  focus: Focus;
  camera?: CameraShot;
  beats?: string[];
  unknown?: Unknown;
  origin?: string;
}
export interface ConceptCheck {
  prompt: string;
  target: Side | Ratio | `find-${Unknown}`;
  angle?: number;
  cable?: number;
  upper?: boolean;
  scale?: number;
  hint: string;
  explain: string;
}
export type Explorer = CableExplorer | SeasonsExplorer;
export interface CableExplorer {
  model: 'cable';
  unknown?: Unknown;
  title: string;
  run: number;
  rise: number;
  steps: StoryStep[];
  checks: ConceptCheck[];
}

export const explorerLine = (pageId: string, index: number) => `${pageId}.scene${index}`;
export const ratios: Record<Ratio, readonly [Side, Side]> = {
  sin: ['opposite', 'hypotenuse'],
  cos: ['adjacent', 'hypotenuse'],
  tan: ['opposite', 'adjacent'],
};
const measurementBeats = [
  'Stand at A',
  'Trace the angle',
  'Show the reading',
  'Trace the level side',
  'Name the adjacent leg',
  'Label x',
];

export function workedUnknown(lesson: CableExplorer, index: number) {
  for (let i = index; i >= 0; i--) {
    const step = lesson.steps[i];
    if (step.focus === 'problem') return step.unknown ?? lesson.unknown ?? 'adjacent';
  }
  return lesson.unknown ?? 'adjacent';
}

export function beatLabels(focus: Focus) {
  if (focus === 'measure') return measurementBeats;
  if (focus === 'calculate') return ['First value', 'Operation', 'Second value', 'Fourth key', 'Last key'];
  return [];
}

export function workedReview(lesson: Explorer) {
  const warnings: string[] = [];
  const split = Math.ceil(lesson.checks.length / 2);
  if (lesson.model === 'seasons') {
    if (!lesson.steps.some((s) => s.tilt === 0)) warnings.push('Compare the tilted axis with zero tilt.');
    if (
      !lesson.steps.some((s) => s.phase === 90 && s.tilt > 0) ||
      !lesson.steps.some((s) => s.phase === 270 && s.tilt > 0)
    )
      warnings.push('Compare June and December with a tilted axis.');
    if (
      lesson.checks
        .slice(split)
        .every((c) =>
          lesson.checks
            .slice(0, split)
            .some((g) => c.phase === g.phase && c.tilt === g.tilt && c.target === g.target),
        )
    )
      warnings.push('Give the learner a different prediction for independent practice.');
    return warnings;
  }
  const problems = lesson.steps.flatMap((step, i) => (step.focus === 'problem' ? [i] : []));
  if (!problems.length) warnings.push('Start with a problem and explain the source of each known value.');
  for (const [i, start] of problems.entries()) {
    const steps = lesson.steps.slice(start, problems[i + 1]);
    const target = workedUnknown(lesson, start);
    const warn = (text: string) => warnings.push(`Step ${start + 1} (${target}): ${text}`);
    if (!steps[0].origin?.trim())
      warn('explain where the known values come from: given, measured or calculated.');
    const worked = steps.filter((s) => stages.some((stage) => stage === s.focus));
    if (worked.length !== stages.length || worked.some((s, n) => s.focus !== stages[n]))
      warn('show the unknown, method, substitution, rearrangement, calculation and result in order.');
    if (worked.some((s) => s.focus !== 'problem' && !s.cue && !s.beats?.length))
      warn('tie each equation change to a spoken cue.');
    if (target === 'adjacent' && !steps.some((s) => s.focus === 'measure'))
      warn('introduce the angle and label the unknown before using x.');
    if (worked.some((s) => s.focus === 'calculate' && !s.beats?.length))
      warn('match the calculator keys to the spoken instructions.');
    const tests = lesson.checks.slice(split).filter((c) => c.target === `find-${target}`);
    if (!tests.length) warn('ask the learner to solve the demonstrated unknown independently.');
    else if (
      tests.every((c) =>
        lesson.checks
          .slice(0, split)
          .some(
            (g) =>
              g.target === c.target &&
              g.angle === c.angle &&
              g.cable === c.cable &&
              g.scale === c.scale &&
              !!g.upper === !!c.upper,
          ),
      )
    )
      warn('use different measurements for independent practice.');
  }
  return warnings;
}

export function explorerProblem(explorer: Explorer) {
  const i = explorer.steps.findIndex((step) => cueIndex(step) < 0);
  if (i >= 0) return `Step ${i + 1}: use a cue phrase from the narration.`;
  if (explorer.model === 'seasons') return;
  for (const [n, step] of explorer.steps.entries()) {
    if (step.focus !== 'problem' && (step.unknown || step.origin))
      return `Step ${n + 1}: set the missing value and source on the problem step.`;
    if (
      step.focus === 'measure' &&
      (explorer.steps[n - 1]?.focus !== 'problem' || workedUnknown(explorer, n) !== 'adjacent')
    )
      return `Step ${n + 1}: put the angle measurement directly after a problem about the adjacent side.`;
    if (!step.beats && step.focus === 'measure') return `Step ${n + 1}: add the six measurement cue phrases.`;
    if (!step.beats) continue;
    const count = beatLabels(step.focus).length;
    if (!count || step.beats.length !== count)
      return `Step ${n + 1}: this action needs ${count} timed phrases.`;
    let previous = -1;
    for (const phrase of step.beats) {
      const index = cueIndex(step, phrase);
      if (!phrase.trim() || index <= previous)
        return `Step ${n + 1}: use distinct cue phrases in narration order.`;
      previous = index;
    }
  }
  if (explorer.run === explorer.rise && explorer.checks.some((c) => Object.hasOwn(ratios, c.target)))
    return 'Use unequal lengths so the sine and cosine choices differ.';
  for (const [n, check] of explorer.checks.entries()) {
    if ((check.angle === undefined) !== (check.cable === undefined))
      return `Challenge ${n + 1}: give both the angle and cable length.`;
    if (check.angle !== undefined && (!check.target.startsWith('find-') || check.scale !== undefined))
      return `Challenge ${n + 1}: use custom measurements only for a missing value, instead of a scale.`;
  }
}
export function triangle(run: number, rise: number, upper: boolean) {
  const opposite = upper ? run : rise;
  const adjacent = upper ? rise : run;
  return {
    run,
    rise,
    upper,
    opposite,
    adjacent,
    hypotenuse: Math.hypot(run, rise),
    angle: (Math.atan2(opposite, adjacent) * 180) / Math.PI,
  };
}
export type Triangle = ReturnType<typeof triangle>;
export function cueIndex(step: NarratedStep, phrase = step.cue) {
  if (!phrase) return 0;
  const index = step.say.toLowerCase().indexOf(phrase.toLowerCase());
  return index < 0 ? -1 : step.say.slice(0, index).trim().split(/\s+/).filter(Boolean).length;
}
