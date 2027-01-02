import { useState } from 'react';
import type { SightFigure } from '../../learn/types';
import { sightMeasurement } from '../../course/challenges';

const RAD = Math.PI / 180;
const STEP = 5;
/** The angle control stays within this many degrees of the figure's angle, and within 5°–75°. */
const SPAN = 15;
const LEFT = 34;
const GROUND = 162;
const TOP = 26;
/** The eye-height bracket is drawn at least this tall, so a small height above the ground stays visible. */
const EYE = 14;
/** With an eye height, the wall moves left to leave room for the height bracket. */
const wallFor = (reference: number) => (reference > 0 ? 236 : 262);

/** The angles a learner can set: the figure's angle ± SPAN, in steps of 5°, kept readable. */
export function sightRange(angle: number) {
  const lo = Math.max(angle - SPAN, Math.min(5, angle));
  const hi = Math.min(angle + SPAN, Math.max(75, angle));
  return { lo, hi };
}

/**
 * One drawing scale for every angle the learner can set, so a fixed run keeps its length on the
 * screen and only the rise changes.
 */
export function sightScale(figure: SightFigure) {
  const { distance, station, reference = 0 } = figure;
  const { hi } = sightRange(figure.angle);
  const tallest = distance * Math.tan(hi * RAD) + reference;
  const eye = reference > 0 ? EYE : 0;
  return Math.min(
    (wallFor(reference) - LEFT) / Math.max(distance, station ?? 0),
    (GROUND - eye - TOP) / (tallest - reference),
  );
}

const fixed = (n: number) => n.toFixed(2);
const a0 = (wall: number, run: number, scale: number) => wall - run * scale;

/** Both sight lines meet at the same point. Only the Logbook reads out the derived quantities. */
export function SightTriangle({ figure, practice = false }: { figure: SightFigure; practice?: boolean }) {
  const { distance, station, reference = 0 } = figure;
  const [angle, setAngle] = useState(figure.angle);
  const [fromB, setFromB] = useState(false);
  const { lo, hi } = sightRange(figure.angle);
  const { rise, height, cable } = sightMeasurement({ distance, angle, reference });
  const scale = sightScale(figure);
  const x = wallFor(reference);
  const y = reference > 0 ? GROUND - Math.max(EYE, reference * scale) : GROUND;
  const left = Math.min(a0(x, distance, scale), station === undefined ? Infinity : a0(x, station, scale));
  const top = y - rise * scale;
  const a = x - distance * scale;
  const b = station === undefined ? undefined : x - station * scale;
  const origin = fromB && b !== undefined ? b : a;
  const run = x - origin;
  const elevation = Math.atan2(y - top, run);
  const corner = Math.max(3, Math.min(8, run / 4, (y - top) / 4));
  const arc = Math.max(10, Math.min(28, run / 2.5));
  const label = arc + 12;
  const shown = fromB && station !== undefined ? (Math.atan2(rise, station) / RAD).toFixed(2) : String(angle);
  // Point labels go below the ground line when there is one.
  const base = reference > 0 ? GROUND : y;
  const runY = base + (run < 56 ? 32 : 16);
  // On a steep triangle, the angle's label goes left of A, clear of the right-angle mark.
  const steep = elevation > 55 * RAD || run < 40;
  const runX = Math.max((origin + x) / 2, origin + 34);
  const close = b !== undefined && Math.abs(b - a) < 22;
  const adjust = (by: number) => setAngle(Math.max(lo, Math.min(hi, Number((angle + by).toFixed(6)))));
  return (
    <figure className="ci-sight">
      <svg viewBox="0 0 306 196" role="img" aria-label={figure.alt}>
        <g fill="none" stroke="currentColor" strokeWidth="2">
          <path d={`M${Math.min(a, b ?? a)} ${y} H${x} V${top}`} />
          <path d={`M${a} ${y} L${x} ${top}`} strokeDasharray={fromB ? '5 3' : undefined} />
          <path d={`M${x - corner} ${y} v${-corner} h${corner}`} />
          <path
            d={`M${origin + arc} ${y} A${arc} ${arc} 0 0 0 ${origin + arc * Math.cos(elevation)} ${y - arc * Math.sin(elevation)}`}
          />
          {reference > 0 && (
            <>
              <path d={`M${left - 24} ${GROUND} H${x + 20}`} strokeWidth="3" />
              <path d={`M${left - 24} ${GROUND + 6} l6 -6 M${x + 8} ${GROUND + 6} l6 -6`} strokeWidth="1.5" />
              <path d={`M${x} ${y} V${GROUND}`} strokeDasharray="3 4" />
              <path
                d={`M${left - 14} ${y} V${GROUND} M${left - 18} ${y} h8 M${left - 18} ${GROUND} h8`}
                strokeWidth="1.5"
              />
              <path
                d={`M${x + 46} ${top} V${GROUND} M${x + 42} ${top} h8 M${x + 42} ${GROUND} h8`}
                strokeWidth="1.5"
              />
            </>
          )}
          {b !== undefined && (
            <path
              d={`M${b} ${y} L${x} ${top}`}
              stroke="var(--good)"
              strokeDasharray={fromB ? undefined : '5 3'}
            />
          )}
        </g>
        <circle cx={x} cy={top} r="5" fill="var(--ci-gold)" />
        <circle cx={a} cy={y} r="4" fill="currentColor" />
        <text x={a} y={base + 16} textAnchor="middle" fill="currentColor">
          A
        </text>
        {b !== undefined && (
          <g fill="var(--good)">
            <circle cx={b} cy={y} r="4" />
            <text x={b} y={base + (close ? 32 : 16)} textAnchor="middle">
              B
            </text>
          </g>
        )}
        <text
          x={steep ? origin - 8 : origin + label * Math.cos(elevation / 2) + 2}
          y={steep ? y - 8 : y - label * Math.sin(elevation / 2) + 5}
          textAnchor={steep ? 'end' : 'start'}
          fill="currentColor"
        >
          {shown}°
        </text>
        <text x={x + 8} y={(y + top) / 2 + 4} fill="currentColor">
          Rise
        </text>
        {practice && (
          <text x={runX} y={runY} fill="currentColor" textAnchor="middle">
            Run
          </text>
        )}
        {reference > 0 && (
          <>
            <text x={left - 22} y={(y + GROUND) / 2 + 4} fill="currentColor" fontSize="12" textAnchor="end">
              Eye {reference} m
            </text>
            <text
              x={x + 58}
              y={(top + GROUND) / 2}
              fill="currentColor"
              fontSize="12"
              textAnchor="middle"
              transform={`rotate(-90 ${x + 58} ${(top + GROUND) / 2})`}
            >
              Height
            </text>
          </>
        )}
      </svg>
      <figcaption>
        <div aria-live="polite" aria-atomic="true">
          <div className={!fromB ? 'selected' : ''}>
            Run from A: {distance} m · Angle at A: {angle}°
          </div>
          {!practice && angle !== figure.angle && <div>Original angle: {figure.angle}°</div>}
          {station !== undefined && (
            <div className={fromB ? 'selected' : ''}>
              Run from B: {station} m
              {practice && ` · Angle at B: ${(Math.atan2(rise, station) / RAD).toFixed(2)}°`}
            </div>
          )}
          {reference > 0 && <div>Eye height above the ground: {reference} m</div>}
          {practice && (
            <div>
              Rise: {fixed(rise)} m
              {reference > 0 && ` · Height: ${fixed(rise)} + ${reference} = ${fixed(height)} m`}
              <br />
              Sloping side: {fixed(fromB && station !== undefined ? Math.hypot(station, rise) : cable)} m
            </div>
          )}
        </div>
        <div className="ci-sight-controls" role="group" aria-label="Explore the angle at A">
          {station !== undefined && (
            <button type="button" className="ci-btn" onClick={() => setFromB(!fromB)}>
              Sight {fromB ? 'A' : 'B'}
            </button>
          )}
          <button type="button" className="ci-btn" onClick={() => adjust(-STEP)} disabled={angle - STEP < lo}>
            {station !== undefined && 'A '}−{STEP}°
          </button>
          <button type="button" className="ci-btn" onClick={() => adjust(STEP)} disabled={angle + STEP > hi}>
            {station !== undefined && 'A '}+{STEP}°
          </button>
          <button
            type="button"
            className="ci-btn"
            onClick={() => {
              setAngle(figure.angle);
              setFromB(false);
            }}
          >
            Reset
          </button>
        </div>
      </figcaption>
    </figure>
  );
}
