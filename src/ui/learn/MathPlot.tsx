import { useState, type ReactNode } from 'react';
import { plots, type Plot } from '../../learn/plots';

const rad = Math.PI / 180;
const show = (n: number) => Number(n.toFixed(2));
const ink = '#ebf7fa';
const gold = '#ffda8c';
const water = '#79d9ff';

function label(x: number, y: number, text: string, fill = ink) {
  return (
    <text
      x={x}
      y={y}
      fill={fill}
      stroke={fill === '#092536' ? 'none' : '#092536'}
      strokeWidth="3"
      paintOrder="stroke"
      textAnchor="middle"
    >
      {text}
    </text>
  );
}

function line(d: string, stroke = ink, width = 2, dashed = false) {
  return (
    <path
      d={d}
      fill="none"
      stroke={stroke}
      strokeWidth={width}
      strokeDasharray={dashed ? '5 4' : undefined}
      strokeLinejoin="round"
      strokeLinecap="round"
    />
  );
}

function point(x: number, y: number) {
  return <circle cx={x} cy={y} r="5" fill={gold} stroke="#092536" strokeWidth="2" />;
}

function dial(degrees: number) {
  const a = degrees * rad;
  return (
    <>
      <circle cx="155" cy="82" r="57" fill="none" stroke={ink} strokeOpacity=".5" />
      {line('M85 82H225M155 15V149', ink, 1)}
      {line(`M155 82L${155 + 57 * Math.cos(a)} ${82 - 57 * Math.sin(a)}`, gold, 4)}
      {point(155 + 57 * Math.cos(a), 82 - 57 * Math.sin(a))}
    </>
  );
}

function trianglePlot(kind: Plot, n: number) {
  const leg = kind === 'leg',
    scale = kind === 'scale';
  const base = scale ? 2 * n : leg ? 12 : 4;
  const rise = kind === 'corners' ? base * Math.tan(n * rad) : scale ? 3 * n : leg ? 5 : 3;
  const angle = Math.atan2(rise, base) / rad;
  const length = Math.hypot(base, rise);
  const unit = scale ? 8 : Math.min(180 / base, 104 / rise);
  const x = 64 + base * unit,
    y = 128 - rise * unit;
  const ratio = kind === 'sine' || kind === 'cosine' || kind === 'tangent';
  const opposite = n === 0 ? rise : base,
    adjacent = n === 0 ? base : rise;
  const numerator = kind === 'cosine' ? adjacent : opposite;
  const denominator = kind === 'tangent' ? adjacent : length;
  const quotient = numerator / denominator;
  const readout = ratio
    ? `${n === 0 ? 'A' : 'B'} (${show(n ? 90 - angle : angle)}°): ${kind} = ${show(numerator)} ÷ ${show(denominator)} ${show(quotient) === quotient ? '=' : '≈'} ${show(quotient)}`
    : scale
      ? `${n}× size · base: 2 × ${n} = ${base} · height: 3 × ${n} = ${rise}`
      : kind === 'corners'
        ? `${n}° + ${90 - n}° + 90° = 180°`
        : leg
          ? ['AB = 13 m, BC = 5 m. Find AC.', '13² − 5² = 169 − 25 = 144', 'AC = √144 = 12 m'][n]
          : ['AC = 4 m, BC = 3 m. Find AB.', '3² + 4² = 9 + 16 = 25', 'AB = √25 = 5 m'][n];
  const runLabel = ratio ? `${n ? 'Opposite' : 'Adjacent'} · 4` : leg && n < 2 ? '?' : String(base);
  const riseLabel = ratio ? `${n ? 'Adjacent' : 'Opposite'} · 3` : String(show(rise));
  return {
    readout,
    graphic: (
      <>
        {scale && line('M64 128H128V32Z', ink, 1, true)}
        {kind === 'diagonal' && line(`M64 128V${y}H${x}`, ink, 1, true)}
        {line(`M64 128H${x}`, water, 3)}
        {line(`M${x} 128V${y}`, ink, 3, true)}
        {line(`M64 128L${x} ${y}`, gold, 3)}
        {line(`M${x - 8} 128v-8h8`, ink, 1)}
        {(!ratio || n === 0) && point(64, 128)}
        {(!ratio || n === 1) && point(x, y)}
        {scale ? (
          <>
            {label(219, 60, `Base: ${base}`, water)}
            {label(219, 82, `Height: ${rise}`)}
            {label(219, 104, `Slope: ${rise / base}`, gold)}
          </>
        ) : (
          <>
            {label(45, 133, 'A', ratio && !n ? gold : ink)}
            {label(x + 16, y + 5, 'B', ratio && n ? gold : ink)}
            {label(x + 15, 139, 'C')}
          </>
        )}
        {kind === 'corners' ? (
          <>
            {label(87, 150, `${n}°`, water)}
            {label(x - 20, y - 8, `${90 - n}°`, gold)}
          </>
        ) : (
          <>
            {label((64 + x) / 2, 150, runLabel, water)}
            {ratio ? (
              <g transform={`translate(${x + 27} ${(128 + y) / 2}) rotate(-90)`}>{label(0, 5, riseLabel)}</g>
            ) : (
              label(x + 22, (128 + y) / 2 + 5, riseLabel)
            )}
            {!scale && (
              <g transform={`translate(${(64 + x) / 2} ${(128 + y) / 2}) rotate(${-angle})`}>
                {label(
                  0,
                  -10,
                  kind === 'diagonal' && n < 2 ? '?' : `${ratio ? 'Hypotenuse · ' : ''}${show(length)}`,
                  gold,
                )}
              </g>
            )}
          </>
        )}
      </>
    ),
  };
}

function survey(kind: Plot, n: number) {
  const included = kind === 'cosine-rule';
  const A = kind === 'sine-rule' ? 30 : 50;
  const B = kind === 'sine-rule' ? 60 : 70;
  const C = included ? 60 + n * 15 : 180 - A - B;
  const a = included ? 5 : kind === 'sine-rule' ? 10 : (100 * Math.sin(A * rad)) / Math.sin(C * rad);
  const b = included ? 7 : (a * Math.sin(B * rad)) / Math.sin(A * rad);
  const c = Math.hypot(b - a * Math.cos(C * rad), a * Math.sin(C * rad));
  const scale = Math.min(170 / c, (96 * c) / (a * b * Math.sin(C * rad)));
  const x0 = 155 - (c * scale) / 2,
    x1 = 310 - x0;
  const x = x0 + (scale * (b * b + c * c - a * a)) / (2 * c);
  const y = 132 - (scale * a * b * Math.sin(C * rad)) / c;
  // What each step emphasizes: sides a (BC), b (AC), c (AB) and the angles A, B, C, by index 0–2.
  const emphasis: { sides: number[]; angles: number[] } =
    kind === 'survey'
      ? { sides: [n], angles: [n] }
      : kind === 'sine-rule'
        ? n === 0
          ? { sides: [0], angles: [0] }
          : { sides: [1], angles: [1] }
        : included
          ? { sides: [2], angles: [2] }
          : [
              { sides: [2], angles: [0, 1] },
              { sides: [], angles: [2] },
              { sides: [0], angles: [0, 2] },
            ][n];
  const side = (i: number): [string, number] => (emphasis.sides.includes(i) ? [gold, 4] : [ink, 2]);
  const angle = (i: number) => (emphasis.angles.includes(i) ? gold : ink);
  const readout =
    kind === 'survey'
      ? ['A faces BC (a)', 'B faces AC (b)', 'C faces AB (c)'][n]
      : included
        ? `c² = 5² + 7² − 2 × 5 × 7 × cos(${C}°), so c ≈ ${show(c)} m`
        : kind === 'sine-rule'
          ? [
              'Match 10 m with 30° across from it.',
              'b ÷ sin(60°) = 10 ÷ sin(30°)',
              `b = 10 × sin(60°) ÷ sin(30°) ≈ ${show(b)} m`,
            ][n]
          : [
              'Start with AB and the two shore angles.',
              'C = 180° − 50° − 70° = 60°',
              `BC = 100 × sin(50°) ÷ sin(60°) ≈ ${a.toFixed(1)} m`,
            ][n];
  const baseline = kind === 'baseline';
  return {
    readout,
    graphic: (
      <>
        {line(`M${x1} 132L${x} ${y}`, ...side(0))}
        {line(`M${x0} 132L${x} ${y}`, ...side(1))}
        {line(`M${x0} 132H${x1}`, ...side(2))}
        {label(x0 - 24, 135, included ? 'A' : `A ${A}°`, angle(0))}
        {label(x1 + 25, 135, included ? 'B' : `B ${B}°`, angle(1))}
        {label(x, y - 10, baseline && !n ? 'C ?' : `C ${C}°`, angle(2))}
        {label(155, 154, included ? `c ≈ ${show(c)} m` : baseline ? 'c = 100 m' : 'c')}
        {label(
          (x0 + x) / 2 - 22,
          (y + 132) / 2 - 5,
          included ? `${b} m` : kind === 'sine-rule' && n === 2 ? `${show(b)} m` : 'b',
        )}
        {label(
          (x1 + x) / 2 + 22,
          (y + 132) / 2 - 5,
          included || kind === 'sine-rule' ? `${a} m` : baseline && n === 2 ? `${a.toFixed(1)} m` : 'a',
        )}
        {emphasis.angles.map((i) => (
          <g key={i}>{point([x0, x1, x][i], i === 2 ? y : 132)}</g>
        ))}
      </>
    ),
  };
}

function draw(kind: Plot, n: number): { graphic: ReactNode; readout: string } {
  switch (kind) {
    case 'slope': {
      const slope = 0.5;
      const rise = n * slope;
      const x = 36 + n * 16;
      const y = 126 - rise * 16;
      return {
        readout: `Slope: ${rise} ÷ ${n} = ${slope} · Rise: ${n} × ${slope} = ${rise} m`,
        graphic: (
          <>
            {line('M36 126L228 30', ink, 1, true)}
            {line(`M36 126H${x}`, water, 3)}
            {line(`M${x} 126V${y}`, ink, 3, true)}
            {line(`M36 126L${x} ${y}`, gold, 3)}
            {line(`M${x - 8} 126v-8h8`, ink, 1)}
            {point(x, y)}
            {label((36 + x) / 2, 148, `Run ${n} m`, water)}
            {label(x + 39, (126 + y) / 2 + 4, `Rise ${rise} m`)}
          </>
        ),
      };
    }
    case 'ruler':
    case 'fraction': {
      const part = kind === 'fraction',
        start = part ? 0 : 2,
        end = part ? 2 * n : n;
      return {
        readout: part
          ? `${n}/4 of 8 m = ${n} × 2 m = ${end} m`
          : `${end} − ${start} = ${end - start} m · ${end - start + 1} marks`,
        graphic: (
          <>
            {line('M27 80H283', ink, 7)}
            {part
              ? Array.from({ length: 4 }, (_, i) => (
                  <rect
                    key={i}
                    x={29 + 64 * i}
                    y="67"
                    width="60"
                    height="26"
                    rx="4"
                    fill={i < n ? gold : '#153448'}
                    stroke={ink}
                  />
                ))
              : line(`M${27 + start * 32} 80H${27 + end * 32}`, gold, 14)}
            {Array.from({ length: 9 }, (_, i) => (
              <g key={i}>
                {!part && line(`M${27 + i * 32} 65v30`, ink, 3)}
                {part && i % 2 === 1 && label(27 + i * 32, 85, '2 m', i < end ? '#092536' : ink)}
                {label(27 + i * 32, 115, String(i))}
              </g>
            ))}
            {label(155, 38, part ? '4 equal pieces · 2 m each' : 'Count spaces, not marks', gold)}
            {label(155, 146, 'Meters')}
          </>
        ),
      };
    }
    case 'turn':
    case 'bearing':
    case 'arc':
    case 'ambiguous': {
      const bearing = kind === 'bearing',
        arc = kind === 'arc',
        ambiguous = kind === 'ambiguous';
      const degrees = bearing ? (450 - n) % 360 : ambiguous ? (n ? 150 : 30) : arc ? n / rad : n * 90;
      const readout = bearing
        ? `Bearing ${n}° clockwise from north · math angle ${degrees}°`
        : ambiguous
          ? `B = ${degrees}° gives sin(B) = 0.5. With A = 20°, A + B = ${degrees + 20}°, which ${degrees + 20 >= 180 ? 'leaves no room for C.' : `leaves C = ${160 - degrees}°.`}`
          : arc
            ? `${n} ${n === 1 ? 'radius length' : 'radius lengths'} · ${n} rad ≈ ${show(degrees)}°`
            : `${n}/4 turn = ${degrees}°`;
      return {
        readout,
        graphic: (
          <>
            {dial(degrees)}
            {arc && (
              <circle
                cx="155"
                cy="82"
                r="57"
                fill="none"
                stroke={water}
                strokeWidth="6"
                transform="translate(0 164) scale(1 -1)"
                strokeDasharray={`${57 * n} 400`}
              />
            )}
            {ambiguous && line('M105.64 53.5H204.36', water, 2, true)}
            {label(155, 13, bearing ? 'N' : '90°')}
            {label(240, 87, bearing ? 'E' : '0°')}
            {label(70, 87, bearing ? 'W' : '180°')}
            {label(155, 161, bearing ? 'S' : '270°')}
            {label(266, 32, `${show(degrees)}°`, gold)}
            {bearing && label(55, 32, `${n}° CW`, water)}
          </>
        ),
      };
    }
    case 'square':
      return {
        readout: `${n} × ${n} = ${n * n} square units · √${n * n} = ${n}`,
        graphic: (
          <>
            {Array.from({ length: n * n }, (_, i) => (
              <rect
                key={i}
                x={155 - 8 * n + 16 * (i % n)}
                y={78 - 8 * n + 16 * Math.floor(i / n)}
                width="15"
                height="15"
                fill={i < n ? gold : water}
                opacity={i < n ? 1 : 0.7}
              />
            ))}
            {label(155, 156, `${n} per row · ${n} rows`)}
          </>
        ),
      };
    case 'coordinates': {
      const x = 155 + n * 24;
      return {
        readout: `(${n}, 2) · ${Math.abs(n)} ${n < 0 ? 'left' : n > 0 ? 'right' : 'across'}, then 2 up`,
        graphic: (
          <>
            {Array.from({ length: 11 }, (_, i) => (
              <g key={i}>{line(`M${35 + i * 24} 10V154`, ink, 0.4)}</g>
            ))}
            {Array.from({ length: 7 }, (_, i) => (
              <g key={i}>{line(`M35 ${10 + i * 24}H275`, ink, 0.4)}</g>
            ))}
            {line('M35 82H275M155 10V154')}
            {line(`M155 82H${x}V34`, water, 3, true)}
            {point(x, 34)}
            {label(x + (n < 0 ? -28 : 28), 39, `(${n}, 2)`, gold)}
            {label(169, 100, '0')}
            {label(288, 86, 'x')}
            {label(166, 22, 'y')}
          </>
        ),
      };
    }
    case 'rounding': {
      const value = Math.sin(60 * rad);
      return {
        readout: `sin(60°) ≈ ${value.toFixed(n)} · ${n} decimal ${n === 1 ? 'place' : 'places'}`,
        graphic: (
          <>
            {label(155, 29, 'DEG · sin(60°)')}
            <g fontSize="24">
              {value
                .toFixed(7)
                .split('')
                .map((v, i) => (
                  <g key={i}>{label(54 + 25 * i, 80, v, i === n + 2 ? gold : ink)}</g>
                ))}
            </g>
            {line(`M51 93H${54 + 25 * (n + 1)}`, water, 3)}
            {line(`M${54 + 25 * (n + 2)} 90v23`, gold, 2)}
            {label(155, 135, `Next digit: ${value.toFixed(7)[n + 2]}`, gold)}
          </>
        ),
      };
    }
    case 'survey':
    case 'sine-rule':
    case 'cosine-rule':
    case 'baseline':
      return survey(kind, n);
    default:
      return trianglePlot(kind, n);
  }
}

const controls: Record<
  Exclude<Plot, 'unit-circle' | 'tide' | 'clearance'>,
  [number, number, number, number, string]
> = {
  ruler: [2, 8, 7, 1, 'm'],
  fraction: [0, 4, 3, 1, 'piece'],
  turn: [0, 4, 1, 1, 'turn step'],
  slope: [2, 12, 6, 2, 'm'],
  corners: [20, 70, 35, 5, '°'],
  square: [1, 8, 5, 1, 'unit'],
  diagonal: [0, 2, 0, 1, 'step'],
  leg: [0, 2, 0, 1, 'step'],
  scale: [1, 4, 1, 1, '×'],
  sine: [0, 1, 0, 1, 'angle'],
  cosine: [0, 1, 0, 1, 'angle'],
  tangent: [0, 1, 0, 1, 'angle'],
  rounding: [1, 4, 2, 1, 'digit'],
  coordinates: [-5, 5, -3, 1, 'x'],
  arc: [1, 6, 1, 1, 'rad'],
  bearing: [0, 345, 120, 15, '°'],
  survey: [0, 2, 0, 1, 'pair'],
  'sine-rule': [0, 2, 0, 1, 'step'],
  'cosine-rule': [0, 4, 0, 1, '15°'],
  ambiguous: [0, 1, 0, 1, 'angle'],
  baseline: [0, 2, 0, 1, 'step'],
};

export function MathPlot({ kind }: { kind: keyof typeof controls }) {
  const [min, max, start, step, unit] = controls[kind];
  const [value, set] = useState(start);
  const { graphic, readout } = draw(kind, value);
  const action = unit === 'step' || unit === 'angle' || unit === 'pair';
  const increment =
    kind === 'cosine-rule'
      ? '15°'
      : kind === 'turn'
        ? '¼ turn'
        : unit === '×'
          ? '1×'
          : unit === '°'
            ? `${step}°`
            : `${step} ${unit}`;
  return (
    <figure className="ci-sight ci-math-plot">
      <svg
        viewBox="0 0 310 166"
        role="img"
        aria-label={`${plots[kind]}. ${readout}`}
        style={{ background: '#092536', borderRadius: 12, font: 'bold 13px system-ui' }}
      >
        {graphic}
      </svg>
      <figcaption>
        <div aria-live="polite">{readout}</div>
        <div className="ci-sight-controls">
          <button type="button" className="ci-btn" disabled={value <= min} onClick={() => set(value - step)}>
            {action ? `Previous ${unit}` : `−${increment}`}
          </button>
          <button type="button" className="ci-btn" disabled={value >= max} onClick={() => set(value + step)}>
            {action ? `Next ${unit}` : `+${increment}`}
          </button>
          <button type="button" className="ci-btn" onClick={() => set(start)}>
            Reset
          </button>
        </div>
      </figcaption>
    </figure>
  );
}
