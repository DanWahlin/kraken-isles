import { useState } from 'react';
import type { Page } from '../../learn/types';
import { MathPlot } from './MathPlot';

const fixed = (n: number) => Number(n.toFixed(3));
/** "= 0.5" when the value is exact to three places, "≈ 0.866" when it was rounded. */
export const equals = (n: number) => `${Math.abs(fixed(n) - n) < 1e-9 ? '=' : '≈'} ${fixed(n)}`;
const level = (hour: number) => 3 + 2 * Math.cos((hour * Math.PI) / 6);
const wave = Array.from({ length: 145 }, (_, i) => `${28 + i * 1.8},${130 - 22 * level(i / 6)}`).join(' ');

/** The point and the readout use the same angle or time, including at the axes. */
export function FunctionPlot({ plot }: { plot: NonNullable<Page['plot']> }) {
  return plot === 'unit-circle' || plot === 'tide' || plot === 'clearance' ? (
    <CyclePlot key={plot} plot={plot} />
  ) : (
    <MathPlot key={plot} kind={plot} />
  );
}

function CyclePlot({ plot }: { plot: 'unit-circle' | 'tide' | 'clearance' }) {
  const circle = plot === 'unit-circle';
  const clearance = plot === 'clearance';
  const [position, set] = useState(circle ? 30 : 0);
  const radians = (position * Math.PI) / 180;
  const x = Math.cos(radians),
    y = Math.sin(radians);
  const cx = 150 + 64 * x,
    cy = 82 - 64 * y;
  const max = circle ? 360 : 24;
  const step = circle ? 15 : 1;
  const readout = circle
    ? `${position}° ${equals(radians)} rad · cos ${equals(x)} · sin ${equals(y)} · tan ${Math.abs(x) < 1e-9 ? 'is undefined' : equals(y / x)}`
    : clearance
      ? `${position} h · 32 m − ${level(position).toFixed(2)} m = ${(32 - level(position)).toFixed(2)} m above water`
      : `${position} h · ${position * 30}° · Water: ${level(position).toFixed(2)} m`;
  return (
    <figure className="ci-sight">
      <svg
        viewBox="0 0 310 165"
        role="img"
        aria-label={`${circle ? 'Unit circle, counterclockwise from the right' : clearance ? 'The light stays at 32 m as water rises and falls.' : 'Model water level over 24 hours, peaks at 0, 12 and 24 hours'}. ${readout}`}
      >
        <g fill="none" stroke="currentColor" strokeWidth="1.5">
          {circle ? (
            <>
              <circle cx="150" cy="82" r="64" />
              <path d="M65 82H235M150 8V156" opacity=".65" />
              <path d={`M150 82H${cx}V${cy}`} strokeDasharray="4 3" />
              <path d={`M150 82L${cx} ${cy}`} strokeWidth="3" />
              <path d={`M150 82H${cx}`} strokeWidth="4" stroke="var(--ci-gold)" />
            </>
          ) : clearance ? (
            <>
              <path d="M34 144H278M65 144V16H115" />
              <rect
                x="34"
                y={144 - 4 * level(position)}
                width="244"
                height={4 * level(position)}
                fill="currentColor"
                opacity=".35"
              />
              <path d={`M34 ${144 - 4 * level(position)}H278`} strokeWidth="3" />
              <path d={`M120 16H175V${144 - 4 * level(position)}H120`} strokeDasharray="5 3" />
            </>
          ) : (
            <>
              <path d="M28 8V130H292" />
              <path d="M28 64H288" strokeDasharray="5 4" />
              <polyline points={wave} strokeWidth="2.5" />
              <path d={`M${28 + position * 10.8} 130V${130 - level(position) * 22}`} strokeDasharray="4 3" />
            </>
          )}
        </g>
        <g fill="currentColor" fontSize="12" textAnchor="middle">
          {circle ? (
            <>
              <text x="252" y="86">
                0°
              </text>
              <text x="174" y="13">
                90°
              </text>
              <text x="46" y="86">
                180°
              </text>
              <text x="174" y="160">
                270°
              </text>
              <text x="268" y="30">
                x = cos
              </text>
              <text x="268" y="49">
                y = sin
              </text>
              <text x="267" y="127">
                {position % 90 === 0
                  ? 'On axis'
                  : `Quadrant ${['I', 'II', 'III', 'IV'][Math.floor(position / 90)]}`}
              </text>
            </>
          ) : clearance ? (
            <>
              <text x="217" y="20">
                Light · 32 m
              </text>
              <text x="232" y="76">
                Gap
              </text>
              <text x="232" y="94">
                {(32 - level(position)).toFixed(2)} m
              </text>
              <text x="72" y="114" textAnchor="start">
                Water · {level(position).toFixed(2)} m
              </text>
              <text x="158" y="160">
                Shared zero
              </text>
            </>
          ) : (
            <>
              {[1, 3, 5].map((m) => (
                <text x="13" y={134 - m * 22} key={m}>
                  {m} m
                </text>
              ))}
              {[0, 6, 12, 18, 24].map((h) => (
                <text key={h} x={28 + h * 10.8} y="148">
                  {h} h
                </text>
              ))}
            </>
          )}
        </g>
        {!clearance && (
          <circle
            cx={circle ? cx : 28 + position * 10.8}
            cy={circle ? cy : 130 - level(position) * 22}
            r="5"
            fill="var(--ci-gold, #edb03d)"
            stroke="currentColor"
          />
        )}
      </svg>
      <figcaption>
        <div aria-live="polite">{readout}</div>
        <div className="ci-sight-controls">
          <button type="button" className="ci-btn" disabled={!position} onClick={() => set(position - step)}>
            −{step}
            {circle ? '°' : ' h'}
          </button>
          <button
            type="button"
            className="ci-btn"
            disabled={position === max}
            onClick={() => set(position + step)}
          >
            +{step}
            {circle ? '°' : ' h'}
          </button>
          <button type="button" className="ci-btn" onClick={() => set(circle ? 30 : 0)}>
            Reset
          </button>
        </div>
      </figcaption>
    </figure>
  );
}
