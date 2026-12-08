// Types for explorer-trail.mjs (the tests under src/ import it).
export function sideOf(deg: number, edge?: boolean): string;
export function steerKeys(deg: number, options?: { run?: boolean; edge?: boolean }): string[];
export function isMoving(keys: readonly string[]): boolean;

export interface Sample {
  t: number;
  x: number;
  z: number;
  free: boolean;
  moving: boolean;
  target: string | null;
  distance: number | null;
  probability?: number | null;
  choice?: string;
}

export interface Condition {
  kind: 'wall' | 'stalled' | 'off-course' | 'unsure';
  why: string;
}

export function createStuckWatch(options?: {
  idleSeconds?: number;
  wallSeconds?: number;
  wallMetres?: number;
  stallMetres?: number;
  awayMetres?: number;
  lowProbability?: number;
}): { step(sample: Sample): Condition[] };

export interface Episode {
  kind: string;
  from: number;
  until: number;
  moments: number;
  why: string;
  task: string | null;
  [key: string]: unknown;
}

export function createEpisodes(options?: { gap?: number }): {
  add(t: number, kind: string, why: string, context?: Record<string, unknown>): Episode | null;
  list(): Episode[];
};

export function summarize(report: {
  run: { islandName: string; seconds: number; minutes: number; decisions: number; outcome: string };
  tasks: { id: string; title: string; task: string; seconds: number; done: boolean }[];
  episodes: Episode[];
  decision: {
    medianMs: number | null;
    p95Ms: number | null;
    failures: number;
    calls?: number;
    inputTokens?: number;
    outputTokens?: number;
  };
  answers?: { t: number; question: string; picked: string; probability: number; result: string }[];
}): string;
