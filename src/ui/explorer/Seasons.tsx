import { useMemo, useState } from 'react';
import {
  prediction,
  quarters,
  seasons,
  type SeasonsExplorer,
  type SeasonPosition,
} from '../../learn/seasons';
import { lerp, smoothstep } from '../../util/math';
import { ChoiceCheck, LessonFrame, Progress, useLesson, type PlayerProps } from './LessonFrame';
import { useExplorerCamera } from './CameraControls';
import { shots } from './camera';
import { SceneCanvas } from './SceneCanvas';
import { createGlobe } from './globe';
import styles from './seasons.css?inline';

const stops = quarters.map((month, i) => ({ month, phase: i * 90 }));
const initial = { phase: 90, tilt: 23.5 };
const round = (v: number) => Number(v.toFixed(1));
const names = { north: 'North', south: 'South', equal: 'Equal' };
const choices = Object.entries(names).map(([key, label]) => ({ key, label }));

function date(phase: number) {
  const start = Math.floor(phase / 90);
  const month = quarters[start % 4];
  return phase % 90 === 0 ? month : `${month} → ${quarters[(start + 1) % 4]}`;
}

function Orbit({ phase, tilt, highlight }: { phase: number; tilt: number; highlight: boolean }) {
  const angle = (phase * Math.PI) / 180;
  return (
    <g transform="translate(670 222)" className="ss-orbit">
      <text y="-139">ORBIT MAP</text>
      <ellipse
        rx="87"
        ry="54"
        stroke={highlight ? '#ffda8c' : '#739eae'}
        fill="none"
        strokeWidth="2"
        strokeDasharray="5 4"
      />
      <circle r="43" fill="url(#ss-halo)" />
      <circle r="17" fill="url(#ss-sun)" />
      <text y="-90">Sep</text>
      <text y="103">Mar</text>
      <text x="-83" y="67">
        Dec
      </text>
      <text x="85" y="-54">
        Jun
      </text>
      <g transform={`translate(${87 * Math.sin(angle)} ${54 * Math.cos(angle)}) rotate(${-tilt})`}>
        <circle r="13" fill="#338bd1" stroke="#92edff" strokeWidth="2" />
        <path d="M-12 0H12M0 -23V23" stroke="#ffda8c" strokeWidth="2" />
        <circle cy="-23" r="3" fill="#ffda8c" />
      </g>
    </g>
  );
}

function Beam({ height, side }: { height: number; side: 'north' | 'south' }) {
  const angle = (height * Math.PI) / 180;
  const spread = height > 0 ? Math.min(96, 12 / Math.sin(angle)) : 0;
  const x = 80 * Math.cos(angle),
    y = 80 * Math.sin(angle);
  return (
    <g
      transform={`translate(672 ${side === 'north' ? 145 : 310})`}
      fill={side === 'north' ? '#82deff' : '#ffaf79'}
    >
      <text y="-97">
        {names[side]} · {round(height)}°
      </text>
      <path d="M-98 0H98" stroke="#c3dbe2" strokeWidth="2" />
      {height > 0 && (
        <>
          <path
            d={`M${-Math.min(110, spread + x)} ${-y}H${spread - x}L${spread} 0H${-spread}Z`}
            fill="#ffda8c"
            opacity=".28"
          />
          <path
            d="M-80 0H0m-12 -5 12 5-12 5"
            transform={`rotate(${height})`}
            fill="none"
            stroke="#ffda8c"
            strokeWidth="3"
          />
        </>
      )}
      <path
        d={`M${-spread} 0H${spread}`}
        stroke="currentColor"
        strokeWidth="8"
        style={{ color: side === 'north' ? 'var(--run)' : 'var(--rise)' }}
      />
      <text y="32">{height > 0 ? 'Noon light' : 'At horizon'}</text>
    </g>
  );
}

function Daylight({
  latitude,
  model,
  hidden,
  hour,
}: {
  latitude: number;
  model: ReturnType<typeof seasons>;
  hidden: boolean;
  hour: number;
}) {
  return (
    <div className="ss-ports" role="group" aria-label="Port observations">
      {(['north', 'south'] as const).map((side) => {
        const port = model[side];
        return (
          <div key={side} className={`ss-port ss-${side}`}>
            <b>
              <span className="ss-badge" aria-hidden="true">
                {side === 'north' ? 'N' : 'S'}
              </span>
              {latitude}° {names[side]}
            </b>
            <div className="ss-day" aria-hidden="true">
              {!hidden && (
                <>
                  <i style={{ width: `${(100 * port.hours) / 24}%` }} />
                  <span style={{ left: `${(100 * (hour % 24)) / 24}%` }} />
                </>
              )}
            </div>
            <span>
              {hidden ? '?' : port.hours.toFixed(1)} h daylight
              {!hidden && <em>{Math.abs((hour % 24) - 12) < port.hours / 2 ? 'Day' : 'Night'}</em>}
            </span>
            <span>Noon Sun · {hidden ? '?' : round(port.noon)}°</span>
          </div>
        );
      })}
    </div>
  );
}

export default function Seasons(props: PlayerProps<SeasonsExplorer>) {
  const { lesson } = props;
  const [lab, setLab] = useState<SeasonPosition>(initial);
  const [clock, setClock] = useState(16);
  const [light, showLight] = useState(false);
  const player = useLesson(props, reset);
  const { mode, watch, testing, story, quiz, solved, motion, changeMode } = player;
  function reset() {
    setLab(initial);
    setClock(16);
    showLight(false);
  }
  const check = lesson.checks[quiz];
  const step = story.step;
  const prior = lesson.steps[story.index - 1] ?? step;
  const mix = motion ? smoothstep(0, 1, story.reveal) : Number(story.reveal > 0);
  const phase = watch ? lerp(prior.phase, step.phase, mix) : testing ? check.phase : lab.phase;
  const tilt = watch ? lerp(prior.tilt, step.tilt, mix) : testing ? check.tilt : lab.tilt;
  const hour = watch && step.focus === 'spin' && motion ? 16 + 24 * story.cueProgress : clock;
  const beams = watch ? step.focus === 'sunlight' && story.reveal > 0 : !testing && light;
  const hidden = testing && !solved;
  const { latitude } = lesson;
  const model = useMemo(() => seasons({ phase, tilt }, latitude), [phase, tilt, latitude]);
  const camera = useExplorerCamera(
    shots.front,
    watch ? `story:${story.index}:${story.restart}` : `${mode}:${quiz}`,
    1.15,
  );
  const { yaw, pitch, zoom } = camera.view;
  const pose = useMemo(
    () => ({ axis: model.axis, latitude, hour, yaw, pitch, zoom }),
    [model, latitude, hour, yaw, pitch, zoom],
  );
  const sky = (
    <>
      <style>{styles}</style>
      <div
        className="cx-world ss-sky"
        {...camera.surface}
        aria-label="Earth and orbit. Arrow keys rotate, plus and minus zoom. Home resets the camera."
      >
        <svg
          viewBox="0 0 800 450"
          role="img"
          aria-label={`${date(phase)}. Axis tilted ${round(tilt)}°. Sunlight travels from left to right in the front view. North: circle on the solid path. South: diamond on the dashed path.`}
        >
          <defs>
            <radialGradient id="ss-sun" cx=".34" cy=".33">
              <stop stopColor="#fffde2" />
              <stop offset=".66" stopColor="#ffda70" />
              <stop offset="1" stopColor="#f89932" />
            </radialGradient>
            <radialGradient id="ss-halo">
              <stop stopColor="#ffc04b" />
              <stop offset="1" stopColor="#ff9400" stopOpacity="0" />
            </radialGradient>
          </defs>
          <circle cx="34" cy="225" r="166" fill="url(#ss-halo)" />
          <circle cx="34" cy="225" r="76" fill="url(#ss-sun)" stroke="#ffe28d" strokeWidth="4" />
          <text x="43" y="232" fill="#683a14">
            Sun
          </text>
          {[167, 225, 283].map((y) => (
            <path key={y} d={`M122 ${y}H218m-10 -6 10 6-10 6`} fill="none" stroke="#ffcf74" strokeWidth="3" />
          ))}
          <text x="120" y="54" fill="#ffda8c">
            {date(phase)}
          </text>
          <text x="120" y="410" fill="#ffda8c">
            Tilt · {round(tilt)}°
          </text>
          {beams ? (
            <>
              <Beam side="north" height={model.north.noon} />
              <Beam side="south" height={model.south.noon} />
            </>
          ) : (
            <Orbit phase={phase} tilt={tilt} highlight={watch && step.focus === 'orbit'} />
          )}
        </svg>
        <SceneCanvas create={createGlobe} pose={pose} />
      </div>
      <Daylight latitude={latitude} model={model} hidden={hidden} hour={hour} />
      {camera.controls}
    </>
  );
  return (
    <LessonFrame player={player} analog={camera.analog} scene={sky}>
      {watch ? (
        <>
          <div className="cx-work ss-note">
            <strong>
              {step.focus === 'spin'
                ? 'One rotation · 24 hours'
                : step.focus === 'sunlight'
                  ? 'Equal beams · different footprints'
                  : 'Circle · North / Diamond · South'}
            </strong>
            The filled part of each bar shows daylight. The vertical line marks the time at both ports.
          </div>
        </>
      ) : testing ? (
        <>
          <Progress
            label={`Challenge ${quiz + 1} of ${lesson.checks.length}`}
            index={quiz}
            total={lesson.checks.length}
          />
          <ChoiceCheck
            key={quiz}
            item={check}
            player={player}
            options={choices}
            answer={prediction(check, latitude)}
            feedback={(_, label) => `${label} isn’t right.`}
          >
            <div className="cx-work">
              {date(check.phase)} · {check.tilt}° tilt · Compare{' '}
              {check.target === 'noon' ? 'noon Sun height' : 'daylight hours'}
            </div>
          </ChoiceCheck>
        </>
      ) : (
        <>
          <small>Experiment</small>
          <h2>Change one thing</h2>
          <div className="cx-tabs">
            {stops.map((stop) => (
              <button
                key={stop.phase}
                aria-label={stop.month}
                aria-pressed={phase % 360 === stop.phase}
                onClick={() => setLab({ ...lab, phase: stop.phase })}
              >
                {stop.month.slice(0, 3)}
              </button>
            ))}
          </div>
          <label>
            Orbit · {date(phase)}
            <input
              type="range"
              min={0}
              max={360}
              step={1}
              aria-label="Orbit position"
              aria-valuetext={date(phase)}
              value={phase}
              onChange={(e) => setLab({ ...lab, phase: Number(e.target.value) })}
            />
          </label>
          <label>
            Axis tilt · {tilt}°
            <input
              type="range"
              min={0}
              max={30}
              step={0.5}
              aria-label="Axis tilt"
              value={tilt}
              onChange={(e) => setLab({ ...lab, tilt: Number(e.target.value) })}
            />
          </label>
          <label>
            Daily spin · {clock}:00
            <input
              type="range"
              min={0}
              max={24}
              aria-label="Daily spin"
              value={clock}
              onChange={(e) => setClock(Number(e.target.value))}
            />
          </label>
          <div className="cx-tabs">
            <button onClick={() => setLab({ ...lab, tilt: tilt ? 0 : 23.5 })}>
              {tilt ? 'No tilt' : 'Earth’s tilt'}
            </button>
            <button aria-pressed={beams} onClick={() => showLight(!light)}>
              {beams ? 'Orbit map' : 'Noon light'}
            </button>
          </div>
          <p className="ss-note">
            Model only: circular orbit, no twilight. Sizes and distances aren’t to scale.
          </p>
          <div className="cx-tabs">
            <button onClick={reset}>Reset</button>
            <button className="cx-gold" onClick={() => changeMode('Try it')}>
              Try it →
            </button>
          </div>
        </>
      )}
    </LessonFrame>
  );
}
