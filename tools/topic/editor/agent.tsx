import { useMemo, useState } from 'react';
import type { Proposal } from '../agent/changes';
import { applyEdit } from '../agent/edit';
import type { State } from './model';
import type { Position } from './navigation';
import { Modal } from './controls';
import { api, describe, type Workspace } from './workspace';
import { launch } from './play';
import { previewLink } from '../preview-link';

function display(value: unknown) {
  if (value === undefined) return 'Not set';
  if (typeof value === 'string') return value;
  return JSON.stringify(value, null, 2);
}

export function AgentReview({
  proposal,
  state,
  store,
}: {
  proposal: Proposal;
  state: State;
  store: Workspace;
}) {
  const [open, show] = useState(false);
  const [selected, set] = useState<number[]>([]);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const stale = proposal.base !== state.stamp || store.dirty || store.saving;
  const groups = proposal.changes;
  const before = useMemo(() => {
    if (!open || stale) return null;
    const draft = structuredClone({ ...state.document, brief: state.brief });
    return groups.map((group) => group.edits.map((edit) => display(applyEdit(draft, edit))));
  }, [groups, open, stale, state.document, state.brief]);
  async function preview() {
    wait(true);
    fail('');
    try {
      await launch(async () => {
        const { url, mount } = await api<{ url: string; mount: string }>('live', {
          proposal: proposal.id,
          selected,
        });
        return previewLink({ url, mount });
      });
    } catch (e) {
      fail(describe(e));
    } finally {
      wait(false);
    }
  }
  async function decide(indices: number[]) {
    if (
      !indices.length &&
      !confirm('Discard all remaining agent suggestions? Your saved lessons won’t change.')
    )
      return;
    wait(true);
    try {
      await store.reviewAgent(proposal.id, indices);
    } catch (e) {
      fail(describe(e));
      wait(false);
    }
  }
  return (
    <>
      <div className="row good" role="status">
        <b>Agent changes available · {groups.length}</b>
        <button className="quiet push" onClick={() => show(true)}>
          Review changes
        </button>
      </div>
      {open && (
        <Modal
          title="Review agent changes"
          close={() => {
            if (!busy) show(false);
          }}
          wide
        >
          <p>
            {stale
              ? 'Your course has changed. Discard these suggestions and ask the agent to read your latest version.'
              : 'Check the changes before applying them. Unchecked groups stay here for later review.'}
          </p>
          {groups.map((g, i) => (
            <fieldset key={i}>
              <legend>
                <label className="check">
                  <input
                    type="checkbox"
                    checked={selected.includes(i)}
                    disabled={stale || busy}
                    onChange={(e) =>
                      set(e.target.checked ? [...selected, i] : selected.filter((n) => n !== i))
                    }
                  />
                  {g.label}
                </label>
              </legend>
              {g.edits.map((edit, j) => (
                <div key={j}>
                  <small>
                    {edit.op} · {edit.path}
                  </small>
                  <div className="compare">
                    <div>
                      <b>Before</b>
                      <pre>{edit.op === 'insert' ? 'New item' : (before?.[i][j] ?? 'Previous version')}</pre>
                    </div>
                    <div>
                      <b>After</b>
                      <pre>
                        {'value' in edit
                          ? display(edit.value)
                          : edit.op === 'move'
                            ? `Move to position ${edit.to + 1}`
                            : 'Remove this item'}
                      </pre>
                    </div>
                  </div>
                </div>
              ))}
            </fieldset>
          ))}
          {error && (
            <p className="problem" role="alert">
              {error}
            </p>
          )}
          <div className="row">
            <button
              className="quiet"
              disabled={busy || stale || !selected.length}
              onClick={() => void preview()}
            >
              Preview selected in game
            </button>
            <button disabled={busy || stale || !selected.length} onClick={() => void decide(selected)}>
              Accept selected ({selected.length})
            </button>
            <button
              className="quiet"
              disabled={busy || stale}
              onClick={() => void decide(groups.map((_, i) => i))}
            >
              Accept all
            </button>
            <button className="text danger" disabled={busy || store.dirty} onClick={() => void decide([])}>
              Discard
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}

export function AgentPrompt({
  state,
  index,
  position,
  close,
}: {
  state: State;
  index?: number;
  position?: Position;
  close: () => void;
}) {
  const [copied, set] = useState('');
  const [task, write] = useState(
    index === undefined
      ? 'Create a beginner course on [topic] with five islands, worked examples, puzzles and a final assessment.'
      : 'Review this activity for a beginner. Suggest a clearer explanation and better feedback.',
  );
  const stop = index === undefined ? undefined : state.brief?.route[index];
  const goal = stop?.goals[Math.max(0, position?.goal ?? 0)];
  const prompt = [
    'Use the kraken-course-author skill and the Course Studio MCP tools or the course:agent CLI. For visual lessons, use the concept-explorer skill (.github/skills/concept-explorer/SKILL.md).',
    `Studio port: ${location.port}. ${index === undefined ? 'Create a separate project.' : `Read project ${state.id}. Expected stamp: ${state.stamp}. If it changed, check the current target before proposing changes. Do not edit project files directly.`}`,
    stop &&
      `Island: ${stop.island}. Objective: ${goal?.id ?? 'not chosen'}. ${position?.tab ?? ''} ${position?.tab === 'Lesson' ? `page ${Math.max(0, position.page) + 1}` : ''}. ${goal?.site ? `Site: ${goal.site}.` : ''}`,
    task,
    'Validate your work. Stage edits to existing courses for review in Studio. Return the Studio link. Do not publish, delete or spend credits.',
  ]
    .filter(Boolean)
    .join('\n');
  return (
    <Modal title="Use my agent" close={close}>
      <p>
        Open the Kraken Isles repository in your AI agent. Paste the prompt into its chat. Keep Studio
        running. You don’t need a separate Studio AI key.
      </p>
      <p>Only use an agent you trust. It can read courses and private teaching notes in this workspace.</p>
      <label>
        What should your agent do?
        <textarea
          value={task}
          rows={3}
          onChange={(e) => {
            write(e.target.value);
            set('');
          }}
        />
      </label>
      <label>
        Prompt for your agent
        <textarea readOnly value={prompt} rows={7} onFocus={(e) => e.target.select()} />
      </label>
      <button
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(prompt);
            set('Copied. Paste the prompt into your agent.');
          } catch {
            set('Select and copy the prompt above.');
          }
        }}
      >
        Copy prompt for my agent
      </button>
      <p role="status">{copied}</p>
      <details>
        <summary>Connection instructions</summary>
        <p>From the repository root, use this command for the MCP server:</p>
        <code>npm run --silent course:mcp -- --port={location.port}</code>
      </details>
    </Modal>
  );
}
