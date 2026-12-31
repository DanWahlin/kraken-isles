import type { Document } from '../projects';
import type { State } from './model';
import { keepReviewed } from '../document';

export function loadState() {
  const editing = location.pathname === '/review' || new URLSearchParams(location.search).has('project');
  return api<State>(editing ? 'state?view=editor' : 'state?view=library');
}

async function request(
  path: string,
  body?: unknown,
  method = body ? 'POST' : 'GET',
  projectId = new URLSearchParams(location.search).get('project') ?? 'home',
): Promise<Response> {
  if (!studio) throw new Error('Open Course Studio to use this feature.');
  const url = new URL(`/api/${path}`, location.origin);
  url.searchParams.set('project', projectId);
  const res = await fetch(url, {
    method,
    headers: { 'X-Studio-Token': studio.token, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) throw new Error((await res.json()).error ?? `Studio request failed (${res.status}).`);
  return res;
}

export async function api<T>(...args: Parameters<typeof request>): Promise<T> {
  return (await request(...args)).json();
}
export async function downloadPackage(name: string) {
  const query = new URLSearchParams({ name });
  return (await request(`download?${query}`)).blob();
}

export const describe = (e: unknown) => (e instanceof Error ? e.message : String(e));
export type Connection = Pick<State, 'ai' | 'remembered'>;
export const speechPreference = (scope: string) => `kraken-isles.studio.elevenlabs.${scope}`;
const preferenceKey = (scope: string) => `kraken-isles.studio.ai.${scope}`;
export function preferences(scope: string): State['ai'] {
  const item = localStorage.getItem(preferenceKey(scope));
  if (!item) return null;
  const data = JSON.parse(item);
  if (typeof data?.endpoint !== 'string' || typeof data.model !== 'string')
    throw new Error('Check your saved AI settings.');
  return { endpoint: data.endpoint, model: data.model };
}
export function rememberConnection(scope: string, { ai, remembered }: Connection) {
  if (ai && remembered) {
    localStorage.setItem(preferenceKey(scope), JSON.stringify({ endpoint: ai.endpoint, model: ai.model }));
  } else localStorage.removeItem(preferenceKey(scope));
}
export function openProject(id: string) {
  location.assign(`/?project=${encodeURIComponent(id)}`);
}
export async function createProject(request: { kind: 'example' } | { document: unknown }) {
  const result = await api<{ id: string }>('projects', request);
  openProject(result.id);
}

function content(state: State): Document | null {
  return state.brief
    ? {
        brief: state.brief,
        draft: state.document,
        ...(state.reviewed.length ? { reviewed: state.reviewed } : {}),
      }
    : null;
}

/** One writer per tab. An edit made during a save waits for that save's revision. */
export class Workspace {
  doc: Document | null;
  dirty = false;
  saving = false;
  error = '';
  private timer = 0;
  private pending: Promise<void> | null = null;
  private undoStack: Document[] = [];
  private version = 0;
  private listeners = new Set<() => void>();
  constructor(public state: State | null) {
    const draft = courseData.draft;
    this.doc = state ? content(state) : draft ? { brief: draft.brief, draft } : null;
  }
  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  snapshot = () => this.version;
  private notify() {
    this.version++;
    this.listeners.forEach((f) => f());
  }
  get canUndo() {
    return this.undoStack.length > 0;
  }
  edit = (update: (d: Document) => void) => {
    const prev = this.doc!;
    const next = structuredClone(prev);
    update(next);
    keepReviewed(prev, next);
    this.undoStack.push(prev);
    if (this.undoStack.length > 60) this.undoStack.shift();
    this.change(next);
  };
  undo = () => {
    const prior = this.undoStack.pop();
    if (prior) this.change(prior);
  };
  private change(next: Document) {
    this.doc = next;
    this.dirty = true;
    this.notify();
    clearTimeout(this.timer);
    if (studio && !this.error) this.timer = window.setTimeout(() => void this.flush(), 1000);
  }
  async flush(): Promise<boolean> {
    clearTimeout(this.timer);
    if (!studio) return true;
    if (!this.pending && this.dirty) this.pending = this.commit();
    await this.pending;
    return !this.error && !this.dirty;
  }
  private async commit() {
    this.saving = true;
    this.error = '';
    this.notify();
    try {
      while (this.dirty) {
        const sent = this.doc!;
        this.state = await api<State>(
          'document',
          { base: this.state!.stamp, ...sent },
          'PUT',
          this.state!.id,
        );
        this.dirty = this.doc !== sent;
      }
    } catch (error) {
      this.error = describe(error);
    } finally {
      this.saving = false;
      this.pending = null;
      this.notify();
    }
  }
  async refresh() {
    if (!studio || this.dirty || this.saving) return;
    const state = this.state;
    const latest = await loadState();
    if (this.state !== state || this.dirty || this.saving) return;
    if (state?.id !== latest.id || state.stamp !== latest.stamp) {
      this.doc = content(latest);
      this.undoStack = [];
    }
    this.state = latest;
    this.notify();
  }
  settings(connection: Connection | Pick<State, 'speech'>) {
    this.state = { ...this.state!, ...connection };
    this.notify();
  }
  private async replace(action: 'restore' | 'agent-review', request: object) {
    if (this.dirty || this.saving)
      throw new Error('Wait for your edits to save before replacing the course.');
    const source = this.doc;
    const state = await api<State>(action, request, 'POST', this.state!.id);
    if (this.dirty || this.saving || this.doc !== source) {
      if (this.state?.stamp === state.stamp && !this.dirty && !this.saving) return;
      throw new Error('The course changed during review. Check your local edits before reloading.');
    }
    this.state = state;
    this.doc = content(state);
    this.undoStack = [];
    this.notify();
  }
  async restore(name: string) {
    if (!(await this.flush())) throw new Error('Save the current edits before restoring a version.');
    await this.replace('restore', { base: this.state!.stamp, name });
  }
  reviewAgent(proposal: string, selected: number[]) {
    return this.replace('agent-review', { proposal, selected });
  }
}
