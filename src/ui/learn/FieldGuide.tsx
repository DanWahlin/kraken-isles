import { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { loadPageParts } from '../../course/load';
import { fieldPrompt, fieldSteps, guideTerm } from '../../learn/field-guide';
import type { AppTask } from '../../learn/learning';
import type { AppTaskRecord } from '../../learn/progress';
import type { LearnStore } from '../../learn/store';
import { Rich } from './Rich';
import style from './field-guide.css?inline';

interface GuideProps {
  task: AppTask;
  record?: AppTaskRecord;
  store: LearnStore;
}

function Copy({ text, command = false }: { text: string; command?: boolean }) {
  const [note, setNote] = useState('');
  const copy = async (owner: Window) => {
    try {
      await owner.navigator.clipboard.writeText(text);
      setNote('Copied');
    } catch {
      setNote('Copy manually');
    }
  };
  return (
    <>
      <button
        type="button"
        className="fg-copy"
        aria-label={command ? `Copy ${text}` : 'Copy prompt'}
        onClick={(e) => void copy(e.currentTarget.ownerDocument.defaultView!)}
      >
        {command && <code>{text}</code>}{' '}
        <span role="status">{note || (command ? 'Copy' : 'Copy prompt')}</span>
      </button>
      {note === 'Copy manually' && (
        <textarea
          aria-label="Select and copy this text"
          readOnly
          value={text}
          onFocus={(e) => e.currentTarget.select()}
        />
      )}
    </>
  );
}

function Instructions({ task, record, store }: GuideProps) {
  const { checked, next, count } = fieldSteps(task, record);
  const id = useId();
  const [requested, setRequested] = useState(false);
  const show = !task.challenge || requested || count > 0;
  const list = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (show && count)
      list.current?.querySelector('[aria-current="step"]')?.scrollIntoView({ block: 'nearest' });
  }, [show, count]);
  const [help, setHelp] = useState(false);
  const [prompt, setPrompt] = useState(() => fieldPrompt(task));
  const [failed, setFailed] = useState(false);
  const term = guideTerm(task.steps[next] ?? task.title);
  const expected = task.expected ?? task.seen?.explain;
  useEffect(() => {
    if (!task.promptPage || prompt) return;
    let live = true;
    void loadPageParts([task.promptPage]).then(
      () => {
        if (!live) return;
        const found = fieldPrompt(task);
        setPrompt(found);
        setFailed(!found);
      },
      () => {
        if (live) setFailed(true);
      },
    );
    return () => {
      live = false;
    };
  }, [task, prompt]);
  return (
    <div className="fg">
      {show && (
        <div className="fg-meter" role="status">
          {next >= 0
            ? `Next: step ${next + 1} of ${checked.length}`
            : record?.status === 'done'
              ? 'Task complete'
              : 'Steps checked. Confirm when you’re ready.'}
          <progress value={count} max={checked.length} aria-label="Steps checked" />
        </div>
      )}
      {!show && task.challenge ? (
        <>
          <p className="fg-help">
            <Rich text={task.challenge} />
          </p>
          <button type="button" onClick={() => setRequested(true)}>
            You’re in command. Show the steps
          </button>
        </>
      ) : (
        <ol ref={list}>
          {task.steps.map((s, i) => (
            <li key={i} aria-current={i === next ? 'step' : undefined}>
              <button
                type="button"
                role="checkbox"
                aria-checked={checked[i]}
                aria-label={`Step ${i + 1}`}
                aria-describedby={`${id}-step-${i}`}
                disabled={record?.status === 'done'}
                onClick={() => store.toggleAppStep(task.id, i)}
              >
                {checked[i] ? '✓' : i + 1}
              </button>
              <div id={`${id}-step-${i}`}>
                <Rich
                  text={task.commands?.some((cmd) => s.endsWith('`' + cmd + '`.')) ? s.slice(0, -1) : s}
                  code={(text, key) =>
                    task.commands?.includes(text) ? (
                      <Copy key={key} text={text} command />
                    ) : (
                      <code key={key}>{text}</code>
                    )
                  }
                />
              </div>
            </li>
          ))}
        </ol>
      )}
      {show && prompt && (
        <details>
          <summary tabIndex={0}>Prompt · {prompt.title}</summary>
          <p>{prompt.text}</p>
          <Copy text={prompt.text} />
        </details>
      )}
      {failed && <p role="status">The prompt didn’t load. Open the course for the original.</p>}
      {expected && (
        <>
          <button type="button" aria-expanded={help} onClick={() => setHelp(!help)}>
            {help ? 'Hide Wingman’s notes' : 'What should I see?'}
          </button>
          {help && (
            <div className="fg-help">
              <p>
                <Rich text={expected} />
              </p>
              {term && (
                <p>
                  <strong>{term.term}:</strong> <Rich text={term.definition} />
                </p>
              )}
              <p>
                If your result differs, return to the first step that didn’t match. You can leave it unchecked
                and come back later.
              </p>
            </div>
          )}
        </>
      )}
    </div>
  );
}

export function FieldGuide(props: GuideProps) {
  const [side, setSide] = useState<Window | null>(null);
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    if (!side) return;
    const closed = () => setSide(null);
    const close = () => side.close();
    side.addEventListener('pagehide', closed);
    window.addEventListener('pagehide', close);
    return () => {
      window.removeEventListener('pagehide', close);
      side.removeEventListener('pagehide', closed);
      close();
    };
  }, [side]);
  const popOut = () => {
    if (side && !side.closed) return side.focus();
    const w = window.open('', '_blank', 'popup,width=430,height=670');
    setBlocked(!w);
    if (!w) return;
    w.opener = null;
    w.document.title = 'Captain’s Field Guide';
    w.document.documentElement.lang = 'en';
    setSide(w);
  };
  return (
    <>
      <style>{style}</style>
      <Instructions {...props} />
      <div className="fg-tools">
        <button type="button" className="ci-btn ghost ci-lj-btn" onClick={popOut}>
          {side ? 'Show guide window' : 'Open guide beside the game ↗'}
        </button>
        {blocked && <span role="status">The window was blocked. Use the steps here.</span>}
      </div>
      {side &&
        !side.closed &&
        createPortal(
          <main className="fg-window">
            <style>{style}</style>
            <small>CAPTAIN’S FIELD GUIDE</small>
            <h1>{props.task.title}</h1>
            <Instructions {...props} />
            <p>Return to the game to confirm this task or save it for later.</p>
            <button type="button" onClick={() => side.close()}>
              Close guide window
            </button>
          </main>,
          side.document.body,
        )}
    </>
  );
}
