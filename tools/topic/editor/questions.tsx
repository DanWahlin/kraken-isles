import { useState } from 'react';
import type { Option, Quiz, SightFigure } from '../../../src/learn/types';
import { grade, shuffled, type Answer } from '../../../src/learn/grade';
import { quizOptions } from '../../../src/learn/option-order';
import { challengeQuiz, sightMeasurement } from '../../../src/course/challenges';
import { SightTriangle } from '../../../src/ui/learn/SightTriangle';
import { Rich } from '../../../src/ui/components/Rich';
import { NumericBody } from '../../../src/ui/learn/NumericBody';
import { Field, Order, Select } from './controls';
import {
  makeQuestion,
  move,
  questions,
  stationFor,
  unique,
  type Goal,
  type Question,
  type Stop,
} from './model';

export function Figure({
  value,
  change,
  required = false,
}: {
  value?: SightFigure;
  change: (f?: SightFigure) => void;
  required?: boolean;
}) {
  if (!value)
    return (
      <button className="quiet" onClick={() => change({ alt: '', distance: 40, angle: 45, reference: 0 })}>
        + Add sight diagram
      </button>
    );
  return (
    <fieldset>
      <legend>Sight diagram</legend>
      <Field label="Describe the diagram" value={value.alt} change={(alt) => change({ ...value, alt })} />
      <div className="grid">
        {(['distance', 'angle', 'reference', 'station'] as const).map((key, i) => (
          <Field
            key={key}
            type="number"
            label={['Distance (m)', 'Angle (°)', 'Eye height (m)', 'Second distance (optional)'][i]}
            value={value[key]}
            change={(v) => change({ ...value, [key]: !v && i >= 2 ? undefined : Number(v) })}
          />
        ))}
      </div>
      {value.distance > 0 && value.angle > 0 && value.angle < 90 ? (
        <SightTriangle key={JSON.stringify(value)} figure={value} practice />
      ) : (
        <p className="error">Enter a positive distance and an angle between 1° and 89°.</p>
      )}
      {!required && (
        <button className="text danger" onClick={() => change()}>
          Remove diagram
        </button>
      )}
    </fieldset>
  );
}

export function QuestionEditor({
  value,
  change,
  stop,
  goal,
}: {
  value: Question;
  change: (q: Question) => void;
  stop: Stop;
  goal?: Goal;
}) {
  const q = value;
  const dial = goal?.puzzle?.mechanic === 'dial' ? stationFor(stop, goal) : null;
  const measurement = goal?.puzzle?.mechanic === 'measurement' ? goal.puzzle : null;
  const options = 'options' in q ? q.options : [];
  function update(next: Question) {
    if (measurement && next.type === 'numeric' && next.figure && next.decimals >= 0 && next.decimals <= 6) {
      const m = sightMeasurement(next.figure);
      next.answer = Number((measurement.rule === 'cable-length' ? m.cable : m.height).toFixed(next.decimals));
    }
    change(next);
  }
  function setOptions(items: Option[]) {
    if (!('options' in q)) return;
    if (q.type === 'multi')
      change({ ...q, options: items, answers: q.answers.filter((id) => items.some((o) => o.id === id)) });
    else change({ ...q, options: items, answer: items.some((o) => o.id === q.answer) ? q.answer : '' });
  }
  return (
    <>
      {goal ? (
        <h3>{questions[q.type]}</h3>
      ) : (
        <Select
          label="How players answer"
          options={Object.entries(questions).map(([key, label]) => [key as Question['type'], label])}
          value={q.type}
          change={(type) => {
            if (confirm('Replace this question with a blank question of the new type?'))
              change(makeQuestion(type));
          }}
        />
      )}
      {q.type === 'scenario' && (
        <Field
          label="Situation"
          area
          value={q.situation}
          change={(situation) => change({ ...q, situation })}
        />
      )}
      <Field label="Question" area value={q.prompt} change={(prompt) => change({ ...q, prompt })} />
      {'options' in q && (
        <>
          <p className="note">
            {dial
              ? `Keep the dial stops in order. ${dial.finish ? `The needle must finish at ${dial.finish}.` : ''}`
              : q.type === 'multi'
                ? 'Select all correct answers.'
                : 'Select the correct answer.'}
          </p>
          {options.map((o, i) => (
            <div key={o.id} className="option">
              <label className="check">
                <input
                  aria-label={`Correct answer ${i + 1}`}
                  name="correct"
                  type={q.type === 'multi' ? 'checkbox' : 'radio'}
                  disabled={!!dial?.finish}
                  checked={q.type === 'multi' ? q.answers.includes(o.id) : q.answer === o.id}
                  onChange={(e) => {
                    if (q.type === 'multi')
                      change({
                        ...q,
                        answers: e.target.checked
                          ? [...q.answers, o.id]
                          : q.answers.filter((id) => id !== o.id),
                      });
                    else change({ ...q, answer: o.id });
                  }}
                />
              </label>
              <div className="grow">
                <input
                  aria-label={`Answer ${i + 1}`}
                  placeholder={dial ? o.id : `Answer ${i + 1}`}
                  value={o.text}
                  onChange={(e) =>
                    setOptions(options.map((t) => (t === o ? { ...o, text: e.target.value } : t)))
                  }
                />
                {o.feedback !== undefined && (
                  <Field
                    label="Feedback for this answer"
                    value={o.feedback}
                    change={(feedback) =>
                      setOptions(
                        options.map((t) => (t === o ? { ...o, feedback: feedback || undefined } : t)),
                      )
                    }
                  />
                )}
              </div>
              {!dial && (
                <button
                  className="quiet square"
                  disabled={options.length <= 2}
                  aria-label={`Remove answer ${i + 1}`}
                  onClick={() => setOptions(options.filter((t) => t !== o))}
                >
                  ×
                </button>
              )}
            </div>
          ))}
          {!dial && (
            <button
              className="quiet"
              onClick={() =>
                setOptions([
                  ...options,
                  {
                    id: unique(
                      'answer',
                      options.map((o) => o.id),
                    ),
                    text: '',
                  },
                ])
              }
            >
              + Add answer
            </button>
          )}
        </>
      )}
      {q.type === 'ordering' && (
        <>
          <p className="note">Arrange these in the correct order. Players see a shuffled list.</p>
          {q.items.map((o, i) => (
            <div key={o.id} className="option">
              {i + 1}
              <input
                aria-label={`Item ${i + 1}`}
                value={o.text}
                onChange={(e) =>
                  change({ ...q, items: q.items.map((t) => (t === o ? { ...o, text: e.target.value } : t)) })
                }
              />
              <Order
                label={`item ${i + 1}`}
                count={q.items.length}
                i={i}
                move={(to) => {
                  const items = [...q.items];
                  move(items, i, to);
                  change({ ...q, items });
                }}
              />
              <button
                className="quiet square"
                disabled={q.items.length <= 2}
                aria-label={`Remove item ${i + 1}`}
                onClick={() => change({ ...q, items: q.items.filter((t) => t !== o) })}
              >
                ×
              </button>
            </div>
          ))}
          <button
            className="quiet"
            onClick={() =>
              change({
                ...q,
                items: [
                  ...q.items,
                  {
                    id: unique(
                      'item',
                      q.items.map((o) => o.id),
                    ),
                    text: '',
                  },
                ],
              })
            }
          >
            + Add item
          </button>
        </>
      )}
      {q.type === 'matching' && (
        <>
          <p className="note">Place each matching pair on one line.</p>
          {q.pairs.map((pair, i) => (
            <div key={pair.left.id} className="option">
              {(['left', 'right'] as const).map((side) => (
                <input
                  key={side}
                  aria-label={`Pair ${i + 1} ${side}`}
                  value={pair[side].text}
                  onChange={(e) =>
                    change({
                      ...q,
                      pairs: q.pairs.map((t) =>
                        t === pair ? { ...t, [side]: { ...t[side], text: e.target.value } } : t,
                      ),
                    })
                  }
                />
              ))}
              <button
                className="quiet square"
                aria-label={`Remove pair ${i + 1}`}
                disabled={q.pairs.length <= 2}
                onClick={() => change({ ...q, pairs: q.pairs.filter((t) => t !== pair) })}
              >
                ×
              </button>
            </div>
          ))}
          <button
            className="quiet"
            onClick={() => {
              const id = unique(
                'pair',
                q.pairs.flatMap((p) => [p.left.id, p.right.id]),
              );
              change({ ...q, pairs: [...q.pairs, { left: { id, text: '' }, right: { id, text: '' } }] });
            }}
          >
            + Add pair
          </button>
        </>
      )}
      {q.type === 'numeric' && (
        <div className="grid">
          {measurement ? (
            <p>Calculated answer: {q.answer} m</p>
          ) : (
            <>
              <Field
                label="Correct answer"
                type="number"
                value={q.answer}
                change={(v) => change({ ...q, answer: Number(v) })}
              />
              <Field label="Unit" value={q.unit} change={(unit) => change({ ...q, unit })} />
            </>
          )}
          <Field
            label="Decimal places"
            help="Players must enter this exact number of decimal places, from 0 to 6."
            type="number"
            min={0}
            max={6}
            value={q.decimals}
            change={(v) => update({ ...q, decimals: Number(v) })}
          />
          <Field
            label="Allowed error"
            help="Accept answers this far above or below the correct answer in the same unit."
            type="number"
            min={0}
            value={q.tolerance}
            change={(v) => change({ ...q, tolerance: Number(v) })}
          />
        </div>
      )}
      {(q.type === 'numeric' || q.figure) && (
        <Figure value={q.figure} required={!!measurement} change={(figure) => update({ ...q, figure })} />
      )}
      <div className="grid">
        {(['correct', 'wrong'] as const).map((k) => (
          <Field
            key={k}
            label={k === 'correct' ? 'Why the answer is right' : 'Help after an incorrect answer'}
            value={q.explain[k]}
            area
            change={(v) => change({ ...q, explain: { ...q.explain, [k]: v } })}
          />
        ))}
      </div>
      <details>
        <summary>Hints {q.hints ? '(3)' : '(optional)'}</summary>
        {q.hints ? (
          q.hints.map((hint, i) => (
            <Field
              key={i}
              label={['A nudge', 'A direction', 'The answer'][i]}
              value={hint}
              change={(v) => {
                const hints: [string, string, string] = [...q.hints!];
                hints[i] = v;
                change({ ...q, hints });
              }}
            />
          ))
        ) : (
          <button className="quiet" onClick={() => change({ ...q, hints: ['', '', ''] })}>
            + Add hints
          </button>
        )}
        {q.hints && goal?.puzzle?.difficulty !== 'guided' && (
          <button className="text danger" onClick={() => change({ ...q, hints: undefined })}>
            Remove hints
          </button>
        )}
      </details>
    </>
  );
}

export function TryQuestion({ question, goal }: { question: Question; goal?: Goal }) {
  const [answer, set] = useState<Answer | null>(null);
  const [feedback, tell] = useState('');
  const [reading, pick] = useState(0);
  const [hint, show] = useState(goal?.puzzle?.difficulty === 'guided' ? 1 : 0);
  const source = { chapter: '00-lesson', anchor: 'sample', hash: '000000000000' };
  const original: Quiz = { ...question, id: 'studio', source };
  const spec = goal?.puzzle;
  if (
    spec?.mechanic === 'measurement' &&
    (question.type !== 'numeric' ||
      !question.figure ||
      !Number.isInteger(question.decimals) ||
      question.decimals < 0 ||
      question.decimals > 6 ||
      !spec.rule)
  )
    return (
      <p className="problem">
        Complete the diagram, calculation and decimal places before trying this measurement.
      </p>
    );
  const quiz = spec ? challengeQuiz(spec, original, reading) : original;
  function respond(a: Answer | null) {
    set(a);
    tell('');
  }
  return (
    <>
      {spec?.variants?.length && (
        <Select
          label="Reading"
          value={String(reading)}
          options={Array.from({ length: spec.variants.length + 1 }, (_, i) => [
            String(i),
            `Reading ${i + 1}`,
          ])}
          change={(v) => {
            pick(Number(v));
            respond(null);
          }}
        />
      )}
      {quiz.type === 'scenario' && <p>{quiz.situation}</p>}
      <h3>
        <Rich text={quiz.prompt} />
      </h3>
      {quiz.figure && <SightTriangle key={reading} figure={quiz.figure} />}
      {quiz.type === 'numeric' && <NumericBody key={reading} quiz={quiz} locked={false} onChange={respond} />}
      {'options' in quiz &&
        (spec?.mechanic === 'dial' ? quiz.options : quizOptions(quiz)).map((o) => (
          <label className="check answer" key={o.id}>
            <input
              type={quiz.type === 'multi' ? 'checkbox' : 'radio'}
              name="preview-answer"
              checked={
                answer?.type === 'multi'
                  ? answer.options.includes(o.id)
                  : !!answer && 'option' in answer && answer.option === o.id
              }
              onChange={(e) => {
                const prior = answer?.type === 'multi' ? answer.options : [];
                respond(
                  quiz.type === 'multi'
                    ? {
                        type: 'multi',
                        options: e.target.checked ? [...prior, o.id] : prior.filter((id) => id !== o.id),
                      }
                    : { type: quiz.type, option: o.id },
                );
              }}
            />
            <Rich text={o.text} />
          </label>
        ))}
      {quiz.type === 'ordering' &&
        (answer?.type === 'ordering'
          ? answer.order
          : shuffled(
              quiz.items.map((o) => o.id),
              7,
            )
        ).map((id, i) => (
          <div className="option" key={id}>
            <span className="grow">{quiz.items.find((o) => o.id === id)?.text}</span>
            <Order
              i={i}
              count={quiz.items.length}
              label={`item ${i + 1}`}
              move={(to) => {
                const order =
                  answer?.type === 'ordering'
                    ? [...answer.order]
                    : shuffled(
                        quiz.items.map((o) => o.id),
                        7,
                      );
                move(order, i, to);
                respond({ type: 'ordering', order });
              }}
            />
          </div>
        ))}
      {quiz.type === 'matching' &&
        quiz.pairs.map(({ left }) => (
          <Select
            key={left.id}
            label={left.text}
            value={answer?.type === 'matching' ? (answer.pairs[left.id] ?? '') : ''}
            options={[
              ['', 'Choose a match'],
              ...shuffled(quiz.pairs, 7).map(({ right }): [string, string] => [right.id, right.text]),
            ]}
            change={(v) =>
              respond({
                type: 'matching',
                pairs: { ...(answer?.type === 'matching' ? answer.pairs : {}), [left.id]: v },
              })
            }
          />
        ))}
      <div className="row">
        <button
          disabled={!answer}
          onClick={() => {
            if (answer) {
              const r = grade(quiz, answer);
              tell(`${r.correct ? 'Correct!' : 'Try again.'} ${r.feedback}`);
            }
          }}
        >
          Check answer
        </button>
        {goal && quiz.hints && hint < 3 && (
          <button className="quiet" onClick={() => show(hint + 1)}>
            Hint
          </button>
        )}
      </div>
      {hint > 0 && <p>{quiz.hints?.[hint - 1]}</p>}
      <p role="status">{feedback}</p>
    </>
  );
}
