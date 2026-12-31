import { useMemo, type ComponentPropsWithRef } from 'react';
import { ratios, type Focus, type Ratio, type Triangle, type Unknown } from '../../learn/explorer';
import { type measurements, number, sideNames } from '../../learn/cable-problem';
import { createCanopy, deckY } from './canopy';
import { SceneCanvas } from './SceneCanvas';
import { project, type View } from './camera';

export function fraction(t: Triangle, r: Ratio) {
  const [a, b] = ratios[r];
  return `${number(t[a])} ÷ ${number(t[b])}`;
}

type Props = {
  shape: Triangle;
  focus: Focus;
  reveal: number;
  view: View;
  surface: ComponentPropsWithRef<'div'>;
  delivery: number;
  size: number;
  swap?: (upper: boolean) => void;
  testing: boolean;
  hidden?: Unknown;
  labels: ReturnType<typeof measurements>;
  surveyBeat?: number;
  sight?: number;
};
export function CableTable({
  shape: t,
  focus,
  reveal,
  view,
  surface,
  delivery,
  size,
  swap,
  testing,
  hidden,
  labels,
  surveyBeat,
  sight,
}: Props) {
  const suffix = (value: string) => (value === '–' || (compact && value !== '?') ? '' : ` · ${value}`);
  const fit = Math.min(5.9 / t.run, 3.72 / t.rise);
  const span = t.run * fit * size,
    climb = t.rise * fit * size;
  const { yaw, pitch, zoom } = view;
  const pose = useMemo(
    () => ({ span, climb, yaw, pitch, zoom, delivery }),
    [span, climb, yaw, pitch, zoom, delivery],
  );
  const { x: a, y: ay } = project(view, -span / 2, deckY);
  const { x: b, y: by } = project(view, span / 2, deckY + climb);
  const { y: corner } = project(view, span / 2, deckY);
  const base = (ay + corner) / 2;
  const angle = Math.atan2(ay - by, b - a);
  const tilt = Math.atan2(corner - ay, b - a);
  const radius = Math.min(62, Math.hypot(b - a, by - ay) * 0.42);
  const sightPoint = (degrees: number, distance: number) => {
    const radians = (degrees * Math.PI) / 180;
    return project(view, -span / 2 + distance * Math.cos(radians), deckY + distance * Math.sin(radians));
  };
  const pointer = sight === undefined ? undefined : sightPoint(sight, Math.hypot(span, climb));
  if (pointer && pointer.y < 22) {
    pointer.x = a + ((pointer.x - a) * (ay - 22)) / (ay - pointer.y);
    pointer.y = 22;
  }
  const arcAngle = sight === 0 ? -tilt : pointer ? Math.atan2(ay - pointer.y, pointer.x - a) : angle;
  const arcMid = t.upper ? (Math.PI / 2 + angle) / 2 : (arcAngle - tilt) / 2;
  const anchorX = t.upper ? b - radius * Math.cos(arcMid) : a + radius * Math.cos(arcMid);
  const anchorY = t.upper ? by + radius * Math.sin(arcMid) : ay - radius * Math.sin(arcMid);
  const readingX = t.upper ? b + 96 : Math.min(180, a - 96);
  const readingY = t.upper ? Math.max(38, by - 38) : ay - 82;
  const mark = Math.min(0.28, 0.28 * span, 0.28 * climb);
  const tick = project(view, span / 2 - mark, deckY);
  const height = ((corner - by) * mark) / climb;
  const arc = t.upper
    ? `M${b} ${by + radius} A${radius} ${radius} 0 0 1 ${b - radius * Math.cos(angle)} ${by + radius * Math.sin(angle)}`
    : `M${a + radius * Math.cos(tilt)} ${ay + radius * Math.sin(tilt)} A${radius} ${radius} 0 0 0 ${a + radius * Math.cos(arcAngle)} ${ay - radius * Math.sin(arcAngle)}`;
  const visible = focus !== 'scene' || testing;
  const run = focus === 'run' ? reveal : 1;
  const rise = focus === 'run' ? 0 : focus === 'rise' ? reveal : 1;
  const roles =
    !testing && surveyBeat === undefined && sight === undefined && !['scene', 'run', 'rise'].includes(focus);
  const tracing = surveyBeat === 4;
  const showAngle = surveyBeat === undefined || surveyBeat >= 3;
  const reading =
    sight !== undefined && surveyBeat === undefined
      ? `${sight.toFixed(2)}°`
      : labels.angle === '?'
        ? 'θ = ?'
        : labels.angle;
  const compact = b - a < 208 || corner - by < 85 || angle > 1 || t.hypotenuse >= 100 || b > 558;
  const mid = (ay + by) / 2;
  const steep = compact && angle > 0.7;
  const cableX = steep ? 314 : 400;
  const cableY = steep ? mid - 14 : compact ? Math.min(ay, by) - 40 : mid - 31;
  const highlighted = focus === 'scale' ? 'sin' : focus;
  const names = sideNames(t.upper);
  function emphasis(name: string) {
    if (testing || !Object.hasOwn(ratios, highlighted)) return 1;
    const [n, d] = ratios[highlighted as Ratio];
    return names[n] === name || names[d] === name ? 1 : 0.35;
  }
  return (
    <div className="cx-world" {...surface}>
      <SceneCanvas create={createCanopy} pose={pose} />
      <svg
        viewBox="0 0 800 450"
        aria-label={`Right triangle. Run ${labels.run}, rise ${labels.rise}, cable ${labels.cable}. Angle at ${t.upper ? 'B' : 'A'}: ${labels.angle}.${surveyBeat === 6 ? ' Adjacent = x.' : ''}`}
        role="img"
      >
        <defs>
          <linearGradient id="cx-fill" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor="#81f8da" stopOpacity=".09" />
            <stop offset="1" stopColor="#5fd4ff" stopOpacity=".26" />
          </linearGradient>
        </defs>
        {visible && (
          <>
            <path d={`M${a} ${ay} L${b} ${corner} L${b} ${by}Z`} fill="url(#cx-fill)" opacity={rise} />
            <g className="cx-rule">
              <path
                d={`M${a} ${ay}L${b} ${corner}`}
                pathLength={1}
                strokeDasharray={`${run} 1`}
                stroke={tracing ? 'var(--accent)' : 'var(--run)'}
                strokeWidth={tracing ? 10 : undefined}
                opacity={emphasis('Run')}
              />
              <path
                d={`M${b} ${corner}V${by}`}
                pathLength={1}
                strokeDasharray={`${rise} 1`}
                stroke="var(--rise)"
                opacity={emphasis('Rise')}
              />
              {rise > 0 && (
                <path
                  d={`M${tick.x} ${tick.y}v${-height}L${b} ${corner - height}`}
                  stroke="white"
                  strokeWidth="2"
                  opacity={rise}
                />
              )}
              <path
                d={`M${b} ${by}L${a} ${ay}`}
                pathLength={1}
                strokeDasharray={`${focus === 'cable' ? reveal : 1} 1`}
                stroke="var(--cable)"
                opacity={emphasis('Cable')}
              />
              {(surveyBeat === undefined || surveyBeat >= 2) && sight !== 0 && (
                <path d={arc} stroke="var(--accent)" strokeWidth="4" />
              )}
            </g>
            {pointer && (
              <g stroke="var(--accent)" strokeWidth="3" fill="none">
                <path d={`M${a} ${ay}L${pointer.x} ${pointer.y}`} strokeDasharray="9 6" strokeWidth="5" />
                <circle cx={pointer.x} cy={pointer.y} r="14" />
                <path d={`M${pointer.x - 20} ${pointer.y}h40 M${pointer.x} ${pointer.y - 20}v40`} />
                {Array.from({ length: 19 }, (_, i) => {
                  const p = sightPoint(i * 5, 1.32),
                    q = sightPoint(i * 5, i % 3 === 0 ? 1.56 : 1.43);
                  return <line key={i} x1={p.x} y1={p.y} x2={q.x} y2={q.y} />;
                })}
              </g>
            )}
            {showAngle && (
              <g className="cx-reading">
                <path
                  d={`M${readingX} ${readingY}L${anchorX} ${anchorY}`}
                  stroke="var(--accent)"
                  strokeWidth="2"
                  strokeDasharray="4 4"
                />
                <circle cx={anchorX} cy={anchorY} r="4" fill="var(--accent)" />
                <rect
                  x={readingX - 63}
                  y={readingY - 23}
                  width="126"
                  height="46"
                  rx="15"
                  fill="#102b36"
                  stroke="var(--accent)"
                  strokeWidth="2"
                />
                <text x={readingX} y={readingY + 9} fill="var(--accent)" textAnchor="middle">
                  {reading}
                </text>
              </g>
            )}
            {compact && (
              <path
                d={`M400 ${mid}L${steep ? cableX + 60 : cableX} ${cableY + 6}`}
                stroke="var(--cable)"
                strokeWidth="2"
                strokeDasharray="4 3"
              />
            )}
            <g className="cx-labels">
              {(surveyBeat === undefined || surveyBeat >= 5) && (
                <text
                  x="400"
                  y={base + 52}
                  transform={`rotate(${(tilt * 180) / Math.PI} 400 ${base + 52})`}
                  fill="var(--run)"
                  opacity={run}
                >
                  {surveyBeat !== undefined
                    ? surveyBeat === 6
                      ? 'Adjacent = x'
                      : 'Adjacent'
                    : hidden === 'adjacent' && !t.upper && roles
                      ? 'Adjacent = x'
                      : `${roles ? (t.upper ? 'Opposite' : 'Adjacent') : 'Run'}${suffix(labels.run)}`}
                </text>
              )}
              <text
                x={b + 34}
                y={(corner + by) / 2 + 10}
                textAnchor="start"
                fill="var(--rise)"
                opacity={surveyBeat === undefined ? rise : 0}
              >
                {roles ? (t.upper ? 'Adjacent' : 'Opposite') : 'Rise'}
                {suffix(labels.rise)}
              </text>
              <text
                x={cableX}
                y={cableY}
                transform={compact ? undefined : `rotate(${(-angle * 180) / Math.PI} 400 ${cableY})`}
                fill="var(--cable)"
              >
                {roles ? 'Hypotenuse' : 'Cable'}
                {suffix(labels.cable)}
              </text>
            </g>
          </>
        )}
      </svg>
      {([false, true] as const).map((upper) => (
        <button
          type="button"
          key={String(upper)}
          className="cx-pin"
          data-highlight={!upper && surveyBeat === 1}
          style={{ left: `${(upper ? b : a) / 8}%`, top: `${(upper ? by : ay) / 4.5}%` }}
          aria-pressed={upper === t.upper}
          aria-label={`Stand at ${upper ? 'B' : 'A'}`}
          disabled={!swap}
          onClick={() => swap?.(upper)}
        >
          {upper ? 'B' : 'A'}
        </button>
      ))}
    </div>
  );
}
