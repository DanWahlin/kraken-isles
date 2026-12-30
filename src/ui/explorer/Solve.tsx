import { useRef, useState } from 'react';
import { answerMatches, calculate, ratioNames, type Problem } from '../../learn/cable-problem';
import { ratios, stages, type Ratio, type Stage } from '../../learn/explorer';

const symbols = ['sin', 'cos', 'tan'] as const;
const shortcuts = new Map([
  ['Enter', '='],
  ['*', '×'],
  ['/', '÷'],
  ['Backspace', '⌫'],
]);
const keys = [
  '7',
  '8',
  '9',
  '÷',
  '4',
  '5',
  '6',
  '×',
  '1',
  '2',
  '3',
  '⌫',
  '0',
  '.',
  'Clear',
  ...symbols,
  'tan⁻¹',
];
type Pending = { value: number; op: '×' | '÷' };

function Calculator({ use }: { use: (value: string) => void }) {
  const screen = useRef<HTMLOutputElement>(null);
  const [entry, set] = useState('');
  const [pending, store] = useState<Pending>();
  const [replace, reset] = useState(false);
  const [error, fail] = useState('');
  function press(key: string) {
    fail('');
    if (key === 'Clear') {
      store(undefined);
      set('');
      reset(false);
      return;
    }
    if (key === '⌫') {
      set(entry.slice(0, -1));
      reset(false);
      return;
    }
    if (/^[0-9.]$/.test(key)) {
      const prefix = replace ? '' : entry;
      if (key === '.' && prefix.includes('.')) return;
      set(key === '.' && !prefix ? '0.' : prefix + key);
      reset(false);
      return;
    }
    if (!entry || !Number.isFinite(Number(entry))) {
      fail('Enter a number first.');
      return;
    }
    const value = Number(entry);
    const arithmetic = key === '×' || key === '÷' || key === '=';
    let answer = value;
    if (arithmetic) {
      if (pending) answer = calculate(pending.op, pending.value, value);
    } else if (key === 'sin' || key === 'cos' || key === 'tan' || key === 'tan⁻¹') {
      answer =
        key === 'tan' && Math.abs(value % 180) === 90
          ? NaN
          : calculate(key === 'tan⁻¹' ? 'atan' : key, value);
    }
    if (!Number.isFinite(answer)) {
      fail('Undefined. Check the angle or divisor.');
      return;
    }
    if (key === '×' || key === '÷') {
      store({ op: key, value: answer });
      set('');
    } else {
      if (key === '=') store(undefined);
      set(String(answer));
    }
    reset(true);
  }
  const display = (v: number) => String(Number(v.toPrecision(10)));
  return (
    <details
      className="cx-calc"
      onKeyDown={(e) => {
        if (!e.currentTarget.open || e.ctrlKey || e.altKey || e.metaKey) return;
        // Keep the native Enter action for focused buttons and the disclosure.
        if (e.key === 'Enter' && e.target !== screen.current) return;
        const key = shortcuts.get(e.key) ?? e.key;
        if (key !== '=' && !keys.includes(key)) return;
        e.preventDefault();
        screen.current?.focus({ preventScroll: true });
        press(key);
      }}
    >
      <summary>Calculator · DEG</summary>
      <p>
        Enter an angle, then tap sin, cos or tan. For an angle from a ratio, tap tan⁻¹. Press Enter or select
        Calculate to finish.
      </p>
      <output ref={screen} tabIndex={0} aria-label="Calculator display">
        {pending && `${display(pending.value)} ${pending.op} `}
        {replace && entry ? display(Number(entry)) : entry || '0'}
      </output>
      <div className="cx-keypad">
        {keys.map((key) => (
          <button
            type="button"
            key={key}
            data-key={key}
            aria-label={key === '⌫' ? 'Backspace' : undefined}
            onClick={(e) => {
              if (e.detail) screen.current?.focus({ preventScroll: true });
              press(key);
            }}
          >
            {key}
          </button>
        ))}
      </div>
      <button className="cx-gold" type="button" aria-keyshortcuts="Enter =" onClick={() => press('=')}>
        = Calculate
      </button>
      {error && <p role="alert">{error}</p>}
      <button
        type="button"
        disabled={!!pending || !entry || !!error || !Number.isFinite(Number(entry))}
        onClick={() => use(Number(entry).toFixed(1))}
      >
        Use result to 1 decimal place
      </button>
    </details>
  );
}

export function Work({ task, stage, progress = 1 }: { task: Problem; stage: Stage; progress?: number }) {
  const show = stages.indexOf(stage);
  return (
    <div className="cx-work">
      <div className="cx-goal">
        <small>Find {task.target === 'angle' ? 'θ' : `x · ${task.target}`}</small>
        <span>{task.givens}</span>
      </div>
      {show >= 1 && <div>{task.formula}</div>}
      {show >= 2 && <div>{task.substitute}</div>}
      {stage === 'isolate' && (task.target === 'adjacent' || task.target === 'opposite') && (
        <div aria-label={`Multiply both sides by ${task.keys[0]}. The two factors on the right cancel.`}>
          {task.keys[0]} × {task.ratio}({task.keys[2]}°) = <s>{task.keys[0]}</s> × x ÷ <s>{task.keys[0]}</s>
        </div>
      )}
      {stage === 'isolate' && task.target === 'angle' && (
        <div>
          tan⁻¹(tan θ) = tan⁻¹({task.keys[0]} ÷ {task.keys[2]})
        </div>
      )}
      {show >= 3 && <strong>{task.isolate}</strong>}
      {show >= 4 && (
        <div className="cx-keys" aria-label="Calculator keys in degree mode">
          DEG{' '}
          {task.keys.map((k, i) => (
            <kbd key={i} className={i < Math.ceil(progress * task.keys.length) ? 'lit' : ''}>
              {k}
            </kbd>
          ))}
        </div>
      )}
      {show >= 5 && (
        <strong>
          {task.name} ≈ {task.answer}
          {task.unit === '°' ? '°' : ' m'}
        </strong>
      )}
    </div>
  );
}

export function Solve({
  task,
  prompt,
  hint,
  explain,
  guided,
  solved,
  solve,
  next,
  finish,
}: {
  task: Problem;
  prompt: string;
  hint?: string;
  explain?: string;
  guided: boolean;
  solved: boolean;
  solve: () => void;
  next: () => void;
  finish: boolean;
}) {
  const [selection, choose] = useState<Ratio>();
  const answer = useRef<HTMLInputElement>(null);
  const [guide, show] = useState(0);
  const [assisted, recordHelp] = useState(false);
  const [value, write] = useState('');
  const [wrong, miss] = useState(false);
  const correct = selection === task.ratio;
  const hints = [
    task.why,
    `Replace the known quantities. ${task.target === 'angle' ? 'θ is the missing angle.' : 'x is the missing length.'}`,
    task.undo,
    'Enter the keys in order. Round only the final result.',
  ];
  const enter = (input: string) => {
    write(input);
    miss(false);
  };
  return (
    <>
      <h2>{prompt}</h2>
      <Work task={task} stage={solved ? 'answer' : stages[guide]} />
      {solved ? (
        <>
          <p role="status">
            {explain ?? task.check}{' '}
            {assisted ? 'Solved with help. Try a new problem without the walkthrough.' : ''}
          </p>
          <button className="cx-gold" onClick={next}>
            {finish ? 'Explore again' : 'Next challenge →'}
          </button>
        </>
      ) : (
        <>
          <p>Which ratio connects the two sides?</p>
          <div className="cx-tabs cx-ratios">
            {symbols.map((key) => (
              <button
                key={key}
                aria-pressed={selection === key}
                onClick={() => {
                  choose(key);
                  miss(false);
                }}
              >
                {ratioNames[key]}
              </button>
            ))}
          </div>
          {selection && !correct && (
            <p role="status">
              {ratioNames[selection]} uses {ratios[selection].join(' and ')}.{' '}
              {hint ?? 'Check which sides you know or need.'}
            </p>
          )}
          {correct && (
            <>
              <form
                className="cx-answer"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (answerMatches(value, task)) solve();
                  else miss(true);
                }}
              >
                <label>
                  Answer · {task.unit} · round to tenths
                  <input
                    ref={answer}
                    aria-label="Missing value"
                    inputMode="decimal"
                    autoComplete="off"
                    value={value}
                    onChange={(e) => enter(e.target.value)}
                  />
                </label>
                <button className="cx-gold" disabled={!value.trim()}>
                  Check
                </button>
              </form>
              {wrong && (
                <p role="alert">
                  {task.check} {task.undo}
                </p>
              )}
              <Calculator
                use={(result) => {
                  enter(result);
                  answer.current?.focus();
                }}
              />
            </>
          )}
          {guide > 0 ? <p role="status">{hints[guide - 1]}</p> : guided && <p>{hint ?? task.why}</p>}
          <div className="cx-tabs cx-help">
            {guide > 0 && <button onClick={() => show(guide - 1)}>Back</button>}
            {guide < 4 && (
              <button
                onClick={() => {
                  recordHelp(true);
                  show(guide + 1);
                }}
              >
                {guide ? (
                  'Next step →'
                ) : (
                  <>
                    <svg
                      viewBox="0 0 24 24"
                      aria-hidden="true"
                      width="19"
                      height="19"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="1.7"
                      strokeLinejoin="round"
                    >
                      <circle cx="12" cy="12" r="10" />
                      <path d="m17 7-3 7-7 3 3-7z" />
                    </svg>
                    Walk me through it
                  </>
                )}
              </button>
            )}
          </div>
        </>
      )}
    </>
  );
}
