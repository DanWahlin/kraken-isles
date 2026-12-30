import { triangle, unknowns, type ConceptCheck, type Ratio, type Triangle, type Unknown } from './explorer';

export const number = (v: number) => String(Number(v.toFixed(3)));
export const sideNames = (upper: boolean) => ({
  opposite: upper ? 'Run' : 'Rise',
  adjacent: upper ? 'Rise' : 'Run',
  hypotenuse: 'Cable',
});
export const ratioNames: Record<Ratio, string> = { sin: 'Sine', cos: 'Cosine', tan: 'Tangent' };
export const targetOf = (check: ConceptCheck) => unknowns.find((key) => check.target === `find-${key}`);

export function fromCable(angle: number, cable: number, upper = false) {
  const rad = (angle * Math.PI) / 180;
  const near = cable * Math.cos(rad),
    far = cable * Math.sin(rad);
  return triangle(upper ? far : near, upper ? near : far, upper);
}

export function calculate(key: Ratio | 'atan' | '×' | '÷', a: number, b = 0) {
  switch (key) {
    case '×':
      return a * b;
    case '÷':
      return a / b;
    case 'atan':
      return (Math.atan(a) * 180) / Math.PI;
    default:
      return Math[key]((a * Math.PI) / 180);
  }
}

// Only the measurements printed on the table are inputs, never a hidden, more precise value.
export function problem(t: Triangle, target: Unknown, decimals = 1) {
  const names = sideNames(t.upper);
  const a = number(t.adjacent),
    o = number(t.opposite),
    h = number(t.hypotenuse),
    theta = number(t.angle);
  const name = target === 'angle' ? 'Angle' : names[target];
  const unit = target === 'angle' ? '°' : 'm';
  const ratio: Ratio = target === 'angle' ? 'tan' : target === 'opposite' ? 'sin' : 'cos';
  const trig = calculate(ratio, Number(theta));
  const solve = () => {
    switch (target) {
      case 'angle': {
        const quotient = Number(o) / Number(a);
        const exact = Number(number(quotient)) === quotient;
        return {
          givens: `Opposite ${o} m · Adjacent ${a} m`,
          why: 'Tangent compares the two legs. Its inverse takes a ratio back to an angle.',
          formula: 'tan θ = opposite ÷ adjacent',
          substitute: `tan θ = ${o} ÷ ${a} ${exact ? '=' : '≈'} ${number(quotient)}`,
          undo: 'Use inverse tangent on the ratio. This is not one divided by tangent.',
          isolate: `θ = tan⁻¹(${exact ? number(quotient) : `${o} ÷ ${a}`})`,
          keys: [o, '÷', a, '=', 'tan⁻¹'],
          result: calculate('atan', quotient),
          check: 'The angle must be between 0° and 90°.',
        };
      }
      case 'hypotenuse':
        return {
          givens: `Angle ${theta}° · Adjacent ${a} m`,
          why: 'Cosine connects the adjacent leg to the unknown cable length.',
          formula: 'cos θ = adjacent ÷ hypotenuse',
          substitute: `cos(${theta}°) = ${a} ÷ x`,
          undo: `Multiply both sides by x. Now x × cos(${theta}°) = ${a}. Divide both sides by the cosine.`,
          isolate: `x = ${a} ÷ cos(${theta}°)`,
          keys: [a, '÷', theta, 'cos', '='],
          result: Number(a) / trig,
          check: `The cable must be longer than ${a} m.`,
        };
      case 'opposite':
      case 'adjacent':
        return {
          givens: `Angle ${theta}° · Cable ${h} m`,
          why: `${ratioNames[ratio]} connects the ${target} leg to the hypotenuse.`,
          formula: `${ratio} θ = ${target} ÷ hypotenuse`,
          substitute: `${ratio}(${theta}°) = x ÷ ${h}`,
          undo: `Multiply both sides by ${h} to undo division by ${h}.`,
          isolate: `x = ${h} × ${ratio}(${theta}°)`,
          keys: [h, '×', theta, ratio, '='],
          result: Number(h) * trig,
          check: `This leg must be shorter than the ${h} m cable.`,
        };
    }
  };
  const work = solve();
  return { ...work, name, target, unit, ratio, answer: Number(work.result.toFixed(decimals)) } as const;
}
export type Problem = ReturnType<typeof problem>;

export function measurements(t: Triangle, hidden?: Unknown) {
  const leg = (key: 'opposite' | 'adjacent') => {
    if (hidden === key) return '?';
    if (hidden === 'angle' || !hidden || (hidden === 'hypotenuse' && key === 'adjacent'))
      return `${number(t[key])} m`;
    return '–';
  };
  return {
    angle: hidden === 'angle' ? '?' : `${number(t.angle)}°`,
    run: leg(t.upper ? 'opposite' : 'adjacent'),
    rise: leg(t.upper ? 'adjacent' : 'opposite'),
    cable: hidden === 'hypotenuse' ? '?' : hidden === 'angle' ? '–' : `${number(t.hypotenuse)} m`,
  };
}
export function answerMatches(value: string, task: Problem) {
  const raw = value.trim().replace(',', '.');
  return /^\d+(?:\.\d+)?$/.test(raw) && Number(raw) === task.answer;
}
