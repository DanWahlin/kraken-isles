import type { Document } from '../projects';
import type { State } from './model';

export const projectId = new URLSearchParams(location.search).get('project') ?? 'home';
export async function api<T>(path: string, body?: unknown, method = body ? 'POST' : 'GET'): Promise<T> {
  if (!studio) throw new Error('Open Course Studio to use this feature.');
  const res = await fetch(`/api/${path}?project=${encodeURIComponent(projectId)}`, {
    method,
    headers: { 'X-Studio-Token': studio.token, 'Content-Type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error ?? `Studio request failed (${res.status}).`);
  return data;
}

export const describe = (e: unknown) => (e instanceof Error ? e.message : String(e));
export type Connection = Pick<State, 'ai' | 'remembered'>;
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
export function openProject(id: string, step = 'Course') {
  location.assign(`/?project=${encodeURIComponent(id)}#${step}`);
}
export async function createProject(doc: Document | null) {
  const result = await api<{ id: string }>('projects', doc ? { document: doc } : { kind: 'example' });
  openProject(result.id);
}

function content(state: State): Document | null {
  return state.brief ? { brief: state.brief, draft: state.document } : null;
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
        this.state = await api<State>('document', { base: this.state!.stamp, ...sent }, 'PUT');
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
    const latest = await api<State>('state');
    if (this.state !== state || this.dirty || this.saving) return;
    if (state?.stamp !== latest.stamp) {
      this.doc = content(latest);
      this.undoStack = [];
    }
    this.state = latest;
    this.notify();
  }
  settings(connection: Connection) {
    this.state = { ...this.state!, ...connection };
    this.notify();
  }
  async restore(name: string) {
    if (!(await this.flush())) return;
    this.state = await api<State>('restore', { base: this.state!.stamp, name });
    this.doc = content(this.state);
    this.undoStack = [];
    this.notify();
  }
}
