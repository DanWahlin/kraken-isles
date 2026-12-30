import { useState } from 'react';

/** A one-degree control with a fine reading when the sight locks onto the target. */
function sightReading(aim: number, target: number) {
  const aligned = Math.abs(aim - target) <= 0.5;
  return { aligned, degrees: aligned ? Number(target.toFixed(2)) : aim };
}

export function useInclinometer(target: number) {
  const [aim, adjust] = useState(0);
  const [reading, record] = useState<number | null>(null);
  const { aligned, degrees } = sightReading(aim, target);
  return {
    aim,
    adjust,
    aligned,
    degrees,
    reading,
    direction: aim < target ? 'below' : 'above',
    record: () => {
      if (aligned) record(degrees);
    },
    reset: () => {
      adjust(0);
      record(null);
    },
  };
}

export function Measure({ instrument }: { instrument: ReturnType<typeof useInclinometer> }) {
  const { aim, adjust, aligned, degrees, direction, record } = instrument;
  return (
    <>
      <small>Field instrument · A</small>
      <h2>Measure the cable angle</h2>
      <p>
        An inclinometer measures an angle from level ground. Aim the gold line from A at B. The sight snaps to
        the cable within half a degree.
      </p>
      <div className="cx-work">
        <label htmlFor="cx-aim">Inclinometer · {degrees.toFixed(2)}°</label>
        <input
          id="cx-aim"
          type="range"
          min="0"
          max="90"
          step="1"
          value={aim}
          aria-valuetext={`${degrees.toFixed(2)} degrees`}
          onChange={(e) => adjust(Number(e.target.value))}
        />
        <div className="cx-tabs">
          <button disabled={aim === 0} onClick={() => adjust(aim - 1)}>
            Lower 1°
          </button>
          <button disabled={aim === 90} onClick={() => adjust(aim + 1)}>
            Raise 1°
          </button>
        </div>
        <div role="status">
          {aligned
            ? 'Aligned with B. Record your reading.'
            : direction === 'below'
              ? 'Below B. Raise the sight.'
              : 'Above B. Lower the sight.'}
        </div>
      </div>
      <button className="cx-gold" disabled={!aligned} onClick={record}>
        Record angle and solve
      </button>
    </>
  );
}
