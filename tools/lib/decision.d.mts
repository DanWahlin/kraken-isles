// Types for decision.mjs (the tests under src/ import it).
export interface DecisionSettings {
  endpoint: string;
  key: string;
  model: string;
}

export type Question =
  | { type: 'choice'; instructions: string; criteria: Record<string, string> }
  | { type: 'score'; instructions: string; criteria: string[] }
  | { type: 'noul'; instructions: string; criteria?: { true: string; false: string } };

export type Answer =
  | {
      type: 'choice';
      choice: string;
      probability: number;
      probabilities: Record<string, number>;
      confidence: number | null;
    }
  | { type: 'score'; score: number; probabilities: Record<string, number>; legend: Record<string, string> }
  | { type: 'noul'; probability: number };

export interface DecisionStats {
  calls: number;
  retries: number;
  failures: number;
  inputTokens: number;
  outputTokens: number;
  medianMs: number | null;
  p95Ms: number | null;
}

export class DecisionError extends Error {
  constructor(message: string, info?: { status?: number; code?: string });
  status: number;
  code: string;
}

export function parseEnv(text: string): Record<string, string>;
export function decisionSettings(from?: {
  env?: Record<string, string | undefined>;
  /** `.env` files to read, in order (default: the project's, then `~/.env`). */
  paths?: readonly string[];
}): DecisionSettings;
export function choiceQuestion(instructions: string, options: Record<string, string>): Question;
export function readAnswer(payload: unknown, name: string, options?: readonly string[]): Answer;

export interface Decision {
  ask(
    state: unknown,
    questions: Record<string, Question>,
  ): Promise<{ answers: Record<string, unknown>; model: string | null; usage: unknown; ms: number }>;
  choose(
    state: unknown,
    instructions: string,
    options: Record<string, string>,
  ): Promise<Extract<Answer, { type: 'choice' }> & { ms: number }>;
  stats(): DecisionStats;
}

export function createDecision(options: {
  endpoint: string;
  key: string;
  model: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  retries?: number;
  backoffMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}): Decision;
