import { useEffect, useLayoutEffect, useId, useRef, useState, type ReactNode } from 'react';
import type { Port } from './model';

export function Working({ children }: { children: ReactNode }) {
  const [seconds, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 1000);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className="good">
      <span role="status">{children}</span>{' '}
      <small aria-hidden="true">
        {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, '0')} elapsed
      </small>
    </div>
  );
}

// Positions in the two contact sheets, independent of registry order.
const scenes = [
  'anchorage',
  'meridian',
  'thousand-bough',
  'keelhaven',
  'guildcrest',
  'sunspire',
  'inkwell',
  'tidewheel',
];
const cast =
  'nell merchant dockhand_b suri pim pol juno lyra tobias mina anders rhea oren pell admiral tamsin saffi oak fen ines rook pip elder hester dory cass barty stroud arlo ottoline elspeth aidan brigid ewan fergus seren zahra idris noor samir paloma thea nikos calla petra doran iris agnes tobin ansel greta nerys silas'.split(
    ' ',
  );
export function Scene({ id }: { id: string }) {
  const i = scenes.indexOf(id);
  return (
    <span aria-hidden className="scene">
      {i >= 0 && <i style={{ backgroundPosition: `center ${(100 * i) / (scenes.length - 1)}%` }} />}
    </span>
  );
}
export function Face({ id }: { id: string }) {
  const i = cast.indexOf(id.startsWith('lyra_') ? 'lyra' : id);
  return i < 0 ? null : (
    <span
      aria-hidden
      className="face"
      style={{ backgroundPosition: `${((i % 9) * 100) / 8}% ${Math.floor(i / 9) * 20}%` }}
    />
  );
}
export function Modal({
  title,
  children,
  close,
  wide = false,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
  wide?: boolean;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const label = useId();
  useLayoutEffect(() => {
    const dialog = ref.current!;
    const origin = document.activeElement;
    dialog.showModal();
    return () => {
      dialog.close();
      if (origin instanceof HTMLElement && origin.isConnected) origin.focus({ preventScroll: true });
    };
  }, []);
  return (
    <dialog
      aria-labelledby={label}
      ref={ref}
      className={wide ? 'wide' : ''}
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
    >
      <div className="line">
        <h2 id={label}>{title}</h2>
        <button className="quiet square" aria-label="Close" onClick={close}>
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}
export function Help({ title, children }: { title: string; children: ReactNode }) {
  const [open, toggle] = useState(false);
  return (
    <>
      <button
        type="button"
        className="help"
        aria-label={`Help: ${title}`}
        aria-haspopup="dialog"
        onClick={() => toggle(true)}
      >
        <span>i</span>
      </button>
      {open && (
        <Modal title={title} close={() => toggle(false)}>
          <div className="explain">{children}</div>
          <button onClick={() => toggle(false)}>Got it</button>
        </Modal>
      )}
    </>
  );
}
interface FieldProps {
  label: string;
  help?: ReactNode;
  error?: string;
  placeholder?: string;
  area?: boolean;
  value?: string | number;
  change: (value: string) => void;
  type?: string;
  min?: number;
  max?: number;
  required?: boolean;
}
export function Field({
  label,
  help,
  error,
  placeholder,
  area,
  value,
  change,
  type = 'text',
  min,
  max,
  required,
}: FieldProps) {
  const id = useId();
  const props = {
    id,
    value: value ?? '',
    placeholder,
    required,
    'aria-invalid': !!error,
    'aria-describedby': error ? id + '-error' : undefined,
    onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      change(event.target.value),
  };
  return (
    <div className="field">
      <div className="caption">
        <label htmlFor={id}>{label}</label>
        {help && <Help title={label}>{help}</Help>}
      </div>
      {area ? (
        <textarea {...props} rows={Math.min(8, Math.max(2, Math.ceil(String(value ?? '').length / 78)))} />
      ) : (
        <input
          {...props}
          type={type}
          min={min}
          max={max}
          step={type === 'number' ? 'any' : undefined}
          autoComplete="off"
        />
      )}
      {error && (
        <small id={id + '-error'} className="error">
          {error}
        </small>
      )}
    </div>
  );
}
export function Select<T extends string>({
  label,
  help,
  value,
  options,
  change,
}: {
  label: string;
  help?: ReactNode;
  value: T;
  options: readonly (readonly [T, string])[];
  change: (v: T) => void;
}) {
  const id = useId();
  return (
    <div className="field">
      <div className="caption">
        <label htmlFor={id}>{label}</label>
        {help && <Help title={label}>{help}</Help>}
      </div>
      <select id={id} value={value} onChange={(e) => change(options[e.target.selectedIndex][0])}>
        {options.map(([v, t]) => (
          <option key={v} value={v}>
            {t}
          </option>
        ))}
      </select>
    </div>
  );
}
export function Order({
  i,
  count,
  move,
  label,
}: {
  i: number;
  count: number;
  move: (to: number) => void;
  label: string;
}) {
  return count > 1 ? (
    <>
      <button
        className="quiet square"
        aria-label={`Move ${label} up`}
        disabled={!i}
        onClick={() => move(i - 1)}
      >
        ↑
      </button>
      <button
        className="quiet square"
        aria-label={`Move ${label} down`}
        disabled={i === count - 1}
        onClick={() => move(i + 1)}
      >
        ↓
      </button>
    </>
  ) : null;
}
export function Instructor({ place, id, change }: { place: Port; id: string; change: (id: string) => void }) {
  const [show, set] = useState(false);
  const person = place.instructors.find((n) => n.id === id);
  const activity = (npc: string) =>
    place.stations
      .filter((s) => s.npc === npc)
      .map((s) => s.effect)
      .join(' · ') || 'Teach through conversation';
  return (
    <div className="field">
      <div className="caption">
        Who teaches this?
        <Help title="Instructor">
          This is the character the player meets. The instructor determines which locations and puzzles you
          can use. For example, Nell can send players to light the beacon on Anchorage Cay.
        </Help>
      </div>
      <button className="person" onClick={() => set(true)} aria-haspopup="dialog">
        <Face id={id} />
        <span>
          {person?.name ?? 'Choose instructor'}
          <small>{activity(id)}</small>
        </span>
        <span className="push">Change</span>
      </button>
      {show && (
        <Modal wide title={`Instructors · ${place.name}`} close={() => set(false)}>
          <p className="note">Choose a character to see their activities in the editor.</p>
          <div className="grid">
            {place.instructors.map((n) => (
              <button
                className="person"
                key={n.id}
                aria-pressed={id === n.id}
                onClick={() => {
                  change(n.id);
                  set(false);
                }}
              >
                <Face id={n.id} />
                <span>
                  {n.name}
                  <small>{activity(n.id)}</small>
                </span>
              </button>
            ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
