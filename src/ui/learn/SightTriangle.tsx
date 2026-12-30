import { useState } from 'react';
import type { SightFigure } from '../../learn/types';
import { sightMeasurement } from '../../course/challenges';

const RAD = Math.PI / 180;

/** Both sight lines meet at the same point. Only the Logbook reads out the derived quantities. */
export function SightTriangle({ figure, practice = false }: { figure: SightFigure; practice?: boolean }) {
  const { distance, station, reference = 0 } = figure;
  const [angle, setAngle] = useState(figure.angle);
  const [fromB, setFromB] = useState(false);
  const { rise, height, cable } = sightMeasurement({ distance, angle, reference });
  const scale = Math.min(216 / Math.max(distance, station ?? 0), 108 / height);
  const x = 240;
  const y = 124 - reference * scale;
  const top = 124 - height * scale;
  const a = x - distance * scale;
  const b = station === undefined ? undefined : x - station * scale;
  const origin = fromB && b !== undefined ? b : a;
  const elevation = Math.atan2(y - top, x - origin);
  const corner = Math.min(9, x - origin, y - top);
  const arc = Math.min(30, (x - origin) / 2);
  const adjust = (by: number) => setAngle(Math.max(1, Math.min(89, Number((angle + by).toFixed(6)))));
  return (
    <figure className="ci-sight">
      <svg viewBox="0 0 306 158" role="img" aria-label={figure.alt}>
        <g fill="none" stroke="currentColor" strokeWidth="2">
          <path d={`M${Math.min(a, b ?? a)} ${y} H${x} V${top}`} />
          <path d={`M${a} ${y} L${x} ${top}`} strokeDasharray={fromB ? '5 3' : undefined} />
          <path d={`M${x - corner} ${y} v${-corner} h${corner}`} />
          <path
            d={`M${origin + arc} ${y} A${arc} ${arc} 0 0 0 ${origin + arc * Math.cos(elevation)} ${y - arc * Math.sin(elevation)}`}
          />
          {reference > 0 && (
            <path d={`M${x} ${y} V124 M235 124 H285`} strokeDasharray="3 4" strokeOpacity=".75" />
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
        <text x={a} y={y + 16} textAnchor="middle" fill="currentColor">
          A
        </text>
        {b !== undefined && (
          <g fill="var(--good)">
            <circle cx={b} cy={y} r="4" />
            <text x={b} y={y + (Math.abs(b - a) < 18 ? 32 : 16)} textAnchor="middle">
              B
            </text>
          </g>
        )}
        <text x={x + 10} y={(y + top) / 2 + 4} fill="currentColor">
          Rise
        </text>
        {practice && (
          <text x={(origin + x) / 2} y={Math.min(151, y + 30)} fill="currentColor" textAnchor="middle">
            Run
          </text>
        )}
      </svg>
      <figcaption>
        <div aria-live="polite" aria-atomic="true">
          <div className={!fromB ? 'selected' : ''}>
            A: {distance} m · {angle}°
          </div>
          {!practice && angle !== figure.angle && <div>Original angle: {figure.angle}°</div>}
          {station !== undefined && (
            <div className={fromB ? 'selected' : ''}>
              B: {station} m{practice && ` · ${(Math.atan2(rise, station) / RAD).toFixed(2)}°`}
            </div>
          )}
          {reference > 0 && <div>Eye level: {reference} m</div>}
          {practice && (
            <div>
              Rise: {rise.toFixed(2)} m{reference > 0 && ` · Height: ${height.toFixed(2)} m`}
              <br />
              Slope length: {(fromB && station !== undefined ? Math.hypot(station, rise) : cable).toFixed(
                2,
              )}{' '}
              m
            </div>
          )}
        </div>
        <div className="ci-sight-controls" role="group" aria-label="Explore the angle at A">
          {station !== undefined && (
            <button type="button" className="ci-btn" onClick={() => setFromB(!fromB)}>
              Sight {fromB ? 'A' : 'B'}
            </button>
          )}
          <button type="button" className="ci-btn" onClick={() => adjust(-5)} disabled={angle <= 1}>
            {station !== undefined && 'A '}−5°
          </button>
          <button type="button" className="ci-btn" onClick={() => adjust(5)} disabled={angle >= 89}>
            {station !== undefined && 'A '}+5°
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
