import { useState, useEffect } from 'react';
import {
  ratios,
  stages,
  unknowns,
  workedUnknown,
  type Unknown,
  triangle,
  type CableExplorer,
  type Ratio,
  type Triangle,
} from '../../learn/explorer';

import { CableTable, fraction } from './CableTable';
import {
  fromCable,
  measurements,
  number,
  problem,
  ratioNames,
  sideNames,
  targetOf,
} from '../../learn/cable-problem';
import { Solve, Work } from './Solve';
import { Measure, useInclinometer } from './Measure';
import { smoothstep } from '../../util/math';

import { useLesson, LessonFrame, Progress, ChoiceCheck, type PlayerProps } from './LessonFrame';
import { shots, storyView } from './camera';
import { useExplorerCamera } from './CameraControls';

const practiceCases = [
  [30, 12],
  [45, 9],
  [55, 16],
  [35, 10],
  [60, 20],
] as const;

const functions = Object.keys(ratios) as Ratio[];

function Readout({ label, value, edge }: { label: string; value: string; edge: string }) {
  return (
    <div className="cx-readout" data-unused={value === '–'}>
      <svg viewBox="0 0 40 36" fill="none" stroke="currentColor" strokeLinejoin="round" aria-hidden="true">
        <path d="M4 30H36V6Z M30 30V24H36" strokeWidth="1.5" opacity=".45" />
        <path d={edge} strokeWidth="3.5" strokeLinecap="round" />
      </svg>
      <span>
        {label} <b>{value}</b>
      </span>
    </div>
  );
}

function Equation({ shape, ratio }: { shape: Triangle; ratio: Ratio }) {
  const [a, b] = ratios[ratio];
  const names = sideNames(shape.upper);
  return (
    <div className="cx-equation">
      <div>
        <strong>{ratio} θ</strong>
        <span>=</span>
        <div className="cx-fraction">
          <b style={{ color: `var(--${names[a].toLowerCase()})` }}>{a}</b>
          <b style={{ color: `var(--${names[b].toLowerCase()})` }}>{b}</b>
        </div>
      </div>
      <div>
        {fraction(shape, ratio)} <span>=</span> <strong>{number(shape[a] / shape[b])}</strong>
      </div>
    </div>
  );
}

function choices(shape: Triangle, target: string) {
  const sides = sideNames(shape.upper);
  return Object.hasOwn(sides, target)
    ? (['opposite', 'adjacent', 'hypotenuse'] as const)
        .map((key) => ({ key, label: sides[key] }))
        .sort((a, b) => a.label.localeCompare(b.label))
    : functions.map((key) => ({ key, label: fraction(shape, key) }));
}

function feedback(wrong: string) {
  const ratio = functions.find((key) => key === wrong);
  return ratio
    ? `That’s ${ratioNames[ratio].toLowerCase()}.`
    : `That side is ${wrong === 'hypotenuse' ? 'the hypotenuse' : wrong}.`;
}

export default function CableLesson(props: PlayerProps<CableExplorer>) {
  const { lesson } = props;
  const player = useLesson(props, reset);
  const { mode, watch, testing, story, quiz, finish, solved, solve, changeMode, nextCheck, motion } = player;
  const [ratio, choose] = useState<Ratio>('sin');
  const [upper, stand] = useState<boolean | null>(null);
  const [scale, resize] = useState<number | null>(null);
  const [degrees, tilt] = useState<number | null>(null);
  const [unknown, pick] = useState<Unknown>(lesson.unknown ?? 'adjacent');
  const [example, setExample] = useState(0);
  const [delivery, send] = useState(0);

  const measuring = mode === 'Measure',
    lab = mode === 'Explore',
    free = mode === 'Solve';
  const step = story.step;
  const item = lesson.checks[quiz];
  const reveal = motion ? story.reveal : 1;
  const focus = watch ? step.focus : lab ? ratio : 'cable';
  const survey = focus === 'measure';
  const beforeSurvey = focus === 'problem' && lesson.steps[story.index + 1]?.focus === 'measure';
  const beat = story.beat;
  const scaleHold = watch && focus === 'scale' && story.ended;
  const factor = testing
    ? (item.scale ?? 1)
    : lab
      ? (scale ?? 1)
      : scaleHold
        ? (scale ?? 2)
        : focus === 'scale'
          ? 1 + reveal
          : 1;
  const atB = testing ? !!item.upper : (upper ?? (focus === 'swap' && reveal > 0.25));
  const radius = Math.hypot(lesson.run, lesson.rise);
  const radians = degrees === null ? null : (degrees * Math.PI) / 180;
  const stage = watch ? stages.find((s) => s === focus) : undefined;
  const target = stage
    ? workedUnknown(lesson, story.index)
    : measuring || survey
      ? 'adjacent'
      : free
        ? unknown
        : testing
          ? targetOf(item)
          : undefined;
  const [practiceAngle, practiceLength] = practiceCases[example];
  const shape = free
    ? fromCable(practiceAngle, practiceLength)
    : testing && item.angle !== undefined && item.cable !== undefined
      ? fromCable(item.angle, item.cable, atB)
      : triangle(
          (radians === null ? lesson.run : radius * Math.cos(radians)) * factor,
          (radians === null ? lesson.rise : radius * Math.sin(radians)) * factor,
          atB,
        );
  const instrument = useInclinometer(shape.angle);
  const reading = measuring ? instrument.reading : null;
  const task = target
    ? problem(
        reading !== null ? { ...shape, angle: reading } : shape,
        target,
        watch && target === 'angle' ? 2 : 1,
      )
    : undefined;
  const hidden = solved || (stage === 'answer' && story.reveal > 0) ? undefined : target;
  const labels = measurements(shape, hidden);
  const aiming = measuring && reading === null;
  const sweep = survey && beat === 2 && motion ? smoothstep(0, 1.1, story.beatElapsed) : 1;
  const sightAngle = aiming
    ? instrument.degrees
    : survey && beat > 0 && beat <= 3
      ? beat === 1
        ? 0
        : shape.angle * sweep
      : undefined;
  const early = watch && (focus === 'scene' || focus === 'run' || (focus === 'rise' && !reveal));
  if (beforeSurvey || (survey && beat < 3) || aiming || early) labels.angle = '?';
  if (reading !== null) labels.angle = `${reading}°`;
  if (early) labels.rise = '?';
  if (focus === 'scene' || (focus === 'run' && !reveal)) labels.run = '?';
  if (stage === 'answer' && !hidden && task) {
    if (target === 'adjacent') labels.rise = '–';
    if (target === 'angle') {
      labels.cable = '–';
      labels.angle = `${task.answer}°`;
    }
  }
  const shownStage = stage && story.reveal === 0 ? stages[Math.max(0, stages.indexOf(stage) - 1)] : stage;
  function newProblem() {
    reset();
    setExample((example + 1) % practiceCases.length);
  }

  const showRatio =
    focus === 'scale' ? 'sin' : focus === 'sin' || focus === 'cos' || focus === 'tan' ? focus : null;
  function reset() {
    instrument.reset();
    resize(null);
    tilt(null);
    stand(null);
    solve(false);
    send(0);
  }

  const camera = useExplorerCamera(
    watch
      ? storyView(
          lesson.steps,
          story.index,
          story.time,
          story.reveal,
          motion,
          !story.playing && !story.length,
        )
      : shots.front,
    watch
      ? `${mode}:${story.index}:${story.restart}`
      : free
        ? `${mode}:${unknown}:${example}`
        : `${mode}:${quiz}`,
  );

  useEffect(() => {
    if (!solved || !finish) return;
    const start = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      const p = motion ? Math.min(1, (now - start) / 2000) : 1;
      send(p * p * (3 - 2 * p));
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [solved, finish, motion]);
  const canSwap = lab || (watch && focus === 'swap' && !story.playing);

  const angle = degrees ?? (Math.atan2(lesson.rise, lesson.run) * 180) / Math.PI;
  const scaling = (
    <label>
      Size · {number(factor)}×
      <input
        type="range"
        aria-label="Size"
        min="1"
        max="2"
        step=".1"
        value={factor}
        onChange={(e) => resize(Number(e.target.value))}
      />
    </label>
  );

  return (
    <LessonFrame
      player={player}
      analog={camera.analog}
      beforePlay={() => stand(null)}
      scene={
        <>
          <CableTable
            shape={shape}
            focus={shownStage && shownStage !== 'problem' && task ? task.ratio : focus}
            hidden={hidden}
            labels={labels}
            surveyBeat={beforeSurvey ? 0 : survey ? beat : undefined}
            sight={sightAngle}
            reveal={reveal}
            testing={testing && !task}
            delivery={delivery}
            size={focus === 'scale' || lab ? factor / 2 : 1}
            view={camera.view}
            surface={camera.surface}
            swap={canSwap ? stand : undefined}
          />
          <div className="cx-meter" role="group" aria-label="Measurements">
            <Readout
              label={`${beforeSurvey || (survey && beat < 3) || aiming ? 'Angle' : 'θ'} at ${atB ? 'B' : 'A'}`}
              value={labels.angle}
              edge={atB ? 'M24 15A15 15 0 0 0 36 21' : 'M16 21A15 15 0 0 1 19 30'}
            />
            <Readout label="Run" value={labels.run} edge="M4 30H36" />
            <Readout label="Rise" value={labels.rise} edge="M36 30V6" />
            <Readout label="Cable" value={labels.cable} edge="M4 30L36 6" />
          </div>
          {camera.controls}
        </>
      }
    >
      {watch ? (
        <>
          {step.origin && <div className="cx-work">{step.origin}</div>}
          {survey && <button onClick={() => changeMode('Measure')}>Measure it yourself →</button>}
          {task && shownStage && !beforeSurvey && (
            <Work
              task={task}
              stage={shownStage}
              progress={stage === 'calculate' ? (step.beats ? beat / task.keys.length : reveal) : 1}
            />
          )}
          {showRatio && (
            <div style={{ visibility: reveal > 0 ? 'visible' : 'hidden' }}>
              <Equation shape={shape} ratio={showRatio} />
            </div>
          )}
          {scaleHold && scaling}
        </>
      ) : measuring && task ? (
        aiming ? (
          <Measure instrument={instrument} />
        ) : (
          <>
            <small>Recorded at A · {reading}°</small>
            <Solve
              task={task}
              prompt="How wide is the gap?"
              guided={false}
              solved={solved}
              solve={() => solve(true)}
              next={() => changeMode('Solve')}
              finish={false}
            />
            <button onClick={reset}>Measure again</button>
          </>
        )
      ) : lab ? (
        <>
          <small>Experiment</small>
          <h2>Change one thing</h2>
          <div className="cx-tabs">
            {functions.map((r) => (
              <button key={r} aria-pressed={ratio === r} onClick={() => choose(r)}>
                {ratioNames[r]}
              </button>
            ))}
          </div>
          <Equation shape={shape} ratio={ratio} />
          <p>Switch ends with A or B. Double the size. Does the ratio change?</p>
          {scaling}
          <label>
            Angle at A · {number(angle)}°
            <input
              type="range"
              aria-label="Angle at A"
              min="10"
              max="75"
              step="1"
              value={angle}
              onChange={(e) => tilt(Number(e.target.value))}
            />
          </label>
          <div className="cx-tabs">
            <button onClick={reset}>Reset</button>
            <button onClick={() => changeMode('Solve')}>Find a value</button>
            <button className="cx-gold" onClick={() => changeMode('Try it')}>
              Try it →
            </button>
          </div>
        </>
      ) : free && task ? (
        <>
          <small>Find the missing value</small>
          <div className="cx-tabs">
            <select
              aria-label="Hide a measurement"
              value={unknown}
              onChange={(e) => {
                pick(e.target.value as Unknown);
                reset();
              }}
            >
              {unknowns.map((key) => (
                <option key={key} value={key}>
                  {key}
                </option>
              ))}
            </select>
            <button onClick={newProblem}>New problem</button>
          </div>
          <Solve
            key={`${unknown}-${example}`}
            task={task}
            prompt={unknown === 'angle' ? 'What is the angle at A?' : `How long is the ${unknown} side?`}
            solved={solved}
            guided={false}
            solve={() => solve(true)}
            next={newProblem}
            finish={false}
          />
        </>
      ) : (
        <>
          <Progress
            label={
              finish && solved ? 'Delivery complete' : `Challenge ${quiz + 1} of ${lesson.checks.length}`
            }
            index={quiz}
            total={lesson.checks.length}
          />
          {task ? (
            <Solve
              key={quiz}
              task={task}
              prompt={item.prompt}
              hint={item.hint}
              explain={item.explain}
              solved={solved}
              guided={mode === 'Try it'}
              solve={() => solve(true)}
              next={nextCheck}
              finish={finish}
            />
          ) : (
            <ChoiceCheck
              key={quiz}
              item={item}
              player={player}
              options={choices(shape, item.target)}
              answer={item.target}
              feedback={feedback}
            />
          )}
        </>
      )}
    </LessonFrame>
  );
}
