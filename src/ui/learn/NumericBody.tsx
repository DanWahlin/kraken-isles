import { useEffect, useId, useRef, useState } from 'react';
import type { Answer } from '../../learn/grade';
import { numericValue } from '../../learn/numeric';
import type { NumericQuiz } from '../../learn/types';

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '.', '±', '⌫', 'Clear'];

export function NumericBody({
  quiz,
  locked,
  onChange,
}: {
  quiz: NumericQuiz;
  locked: boolean;
  onChange: (answer: Answer | null) => void;
}) {
  const [value, setValue] = useState('');
  const instructions = useId();
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (locked || matchMedia('(pointer: coarse)').matches) return;
    field.current?.focus({ preventScroll: true });
    field.current?.select();
  }, [locked]);
  const edit = (next: string) => {
    setValue(next);
    onChange(numericValue(quiz, next) === null ? null : { type: 'numeric', value: next });
  };
  const press = (key: string) => {
    if (key === 'Clear') edit('');
    else if (key === '⌫') edit(value.slice(0, -1));
    else if (key === '±') edit(value.startsWith('-') ? value.slice(1) : `-${value.replace(/^\+/, '')}`);
    else edit(value + key);
  };
  const invalid = !!value && numericValue(quiz, value) === null;
  return (
    <div className="ci-numeric">
      <label>
        Answer
        <input
          ref={field}
          type="text"
          inputMode="decimal"
          autoComplete="off"
          spellCheck={false}
          disabled={locked}
          value={value}
          aria-describedby={instructions}
          aria-invalid={invalid}
          onChange={(e) => edit(e.target.value)}
        />
        {quiz.unit}
      </label>
      <div id={instructions} className={`ci-numeric-format${invalid ? ' invalid' : ''}`}>
        {quiz.decimals
          ? `Enter a number with exactly ${quiz.decimals} decimal ${quiz.decimals === 1 ? 'place' : 'places'}.`
          : 'Enter a whole number.'}
      </div>
      <div role="group" aria-label="Number pad" className="ci-number-pad">
        {KEYS.map((key) => (
          <button
            type="button"
            key={key}
            className="ci-btn"
            disabled={locked || (key === '.' && !quiz.decimals)}
            aria-label={key === '⌫' ? 'Delete last character' : key === '±' ? 'Change sign' : undefined}
            onClick={() => press(key)}
          >
            {key}
          </button>
        ))}
      </div>
    </div>
  );
}
