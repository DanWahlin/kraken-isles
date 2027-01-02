// A client for the course-improvement loop: one Azure OpenAI (Foundry) resource, three deployments.
// Settings come from the environment, then the project's `.env`, then `~/.env`: AI_COURSE_ENDPOINT
// (…/openai/v1), AI_COURSE_KEY, AI_COURSE_AUTHOR_MODEL, AI_COURSE_LEARNER_MODEL and
// AI_COURSE_SMALL_MODEL. The key goes in the `api-key` header only. No log, report or error holds it.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export type Role = 'author' | 'learner' | 'small';
const NAMES = {
  endpoint: 'AI_COURSE_ENDPOINT',
  key: 'AI_COURSE_KEY',
  author: 'AI_COURSE_AUTHOR_MODEL',
  learner: 'AI_COURSE_LEARNER_MODEL',
  small: 'AI_COURSE_SMALL_MODEL',
} as const;

export interface ModelSettings {
  endpoint: string;
  key: string;
  models: Record<Role, string>;
}

function parseEnv(text: string) {
  const out: Record<string, string> = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^export\s+/, '');
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const value = line.slice(eq + 1).trim();
    out[line.slice(0, eq).trim()] = /^(["']).*\1$/.test(value) ? value.slice(1, -1) : value;
  }
  return out;
}

export function modelSettings({
  env = process.env,
  paths = [join(process.cwd(), '.env'), join(homedir(), '.env')],
}: { env?: NodeJS.ProcessEnv; paths?: string[] } = {}): ModelSettings {
  const files = paths.filter((p) => existsSync(p)).map((p) => parseEnv(readFileSync(p, 'utf8')));
  const get = (name: string) => env[name] || files.find((f) => f[name])?.[name] || '';
  const missing = Object.values(NAMES).filter((n) => !get(n));
  if (missing.length)
    throw new Error(`Set ${missing.join(', ')} in the environment, the project's .env or ~/.env.`);
  return {
    endpoint: get(NAMES.endpoint).replace(/\/+$/, ''),
    key: get(NAMES.key),
    models: { author: get(NAMES.author), learner: get(NAMES.learner), small: get(NAMES.small) },
  };
}

export class BudgetError extends Error {}

export interface Ask {
  /** What the call is for, in errors. */
  name: string;
  instructions: string;
  input: string;
  /** A strict JSON schema: every property required, no additional properties. */
  schema: Record<string, unknown>;
  maxOutputTokens?: number;
  effort?: 'low' | 'medium' | 'high';
  /** Pictures sent after the input, each with a caption. `url` is a data URL. */
  images?: { label: string; url: string }[];
}

interface Usage {
  calls: number;
  inputTokens: number;
  outputTokens: number;
}

const RETRY = new Set([0, 408, 409, 429, 500, 502, 503, 504]);

export function createModels(
  settings: ModelSettings,
  {
    fetch = globalThis.fetch,
    concurrency = 6,
    timeoutMs = 600_000,
    retries = 3,
    budget = Infinity,
    sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
  }: {
    fetch?: typeof globalThis.fetch;
    concurrency?: number;
    timeoutMs?: number;
    retries?: number;
    /** Refuse new calls once input plus output tokens reach this total. */
    budget?: number;
    sleep?: (ms: number) => Promise<void>;
  } = {},
) {
  const usage: Record<Role, Usage> = {
    author: { calls: 0, inputTokens: 0, outputTokens: 0 },
    learner: { calls: 0, inputTokens: 0, outputTokens: 0 },
    small: { calls: 0, inputTokens: 0, outputTokens: 0 },
  };
  const spent = () => Object.values(usage).reduce((n, u) => n + u.inputTokens + u.outputTokens, 0);
  let running = 0;
  const waiting: (() => void)[] = [];
  async function slot<T>(work: () => Promise<T>) {
    while (running >= concurrency) await new Promise<void>((r) => waiting.push(r));
    running++;
    try {
      return await work();
    } finally {
      running--;
      waiting.shift()?.();
    }
  }

  async function post(body: string, name: string) {
    let res: Response;
    try {
      res = await fetch(`${settings.endpoint}/responses`, {
        method: 'POST',
        headers: { 'api-key': settings.key, 'Content-Type': 'application/json' },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (error) {
      const timedOut = error instanceof Error && /Timeout|Abort/.test(error.name);
      return {
        status: timedOut ? 408 : 0,
        payload: null,
        message: `${name}: ${timedOut ? 'timed out' : 'not sent'}`,
      };
    }
    const payload = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    const error = payload?.error as { message?: string } | undefined;
    return {
      status: res.status,
      payload,
      message: `${name}: HTTP ${res.status} ${error?.message ?? ''}`.trim(),
    };
  }

  async function ask<T>(role: Role, request: Ask): Promise<T> {
    const body = JSON.stringify({
      model: settings.models[role],
      instructions: request.instructions,
      input: request.images?.length
        ? [
            {
              role: 'user',
              content: [
                { type: 'input_text', text: request.input },
                ...request.images.flatMap((image) => [
                  { type: 'input_text', text: image.label },
                  { type: 'input_image', image_url: image.url, detail: 'high' },
                ]),
              ],
            },
          ]
        : request.input,
      max_output_tokens: request.maxOutputTokens ?? 32_000,
      ...(request.effort && { reasoning: { effort: request.effort } }),
      text: { format: { type: 'json_schema', name: request.name, strict: true, schema: request.schema } },
    });
    return slot(async () => {
      if (spent() >= budget) throw new BudgetError(`The token budget of ${budget} is spent.`);
      for (let attempt = 0; ; attempt++) {
        const { status, payload, message } = await post(body, request.name);
        if (status === 200 && payload) {
          const u = usage[role];
          const tokens = payload.usage as { input_tokens?: number; output_tokens?: number } | undefined;
          u.calls++;
          u.inputTokens += tokens?.input_tokens ?? 0;
          u.outputTokens += tokens?.output_tokens ?? 0;
          if (payload.status === 'incomplete')
            throw new Error(`${request.name}: the answer was cut off. Raise maxOutputTokens.`);
          const output = (payload.output ?? []) as { content?: { type?: string; text?: string }[] }[];
          const text =
            typeof payload.output_text === 'string'
              ? payload.output_text
              : output
                  .flatMap((o) => o.content ?? [])
                  .filter((c) => c.type === 'output_text')
                  .map((c) => c.text ?? '')
                  .join('');
          try {
            return JSON.parse(text) as T;
          } catch {
            throw new Error(`${request.name}: the answer is not JSON.`);
          }
        }
        if (!RETRY.has(status) || attempt >= retries) throw new Error(message);
        await sleep(1000 * 2 ** attempt);
      }
    });
  }
  return {
    ask,
    models: settings.models,
    usage: () => ({ ...usage, total: spent() }),
  };
}
export type Models = Pick<ReturnType<typeof createModels>, 'ask' | 'models' | 'usage'>;

/** A strict object schema: every property required, nothing else allowed. */
export const object = (properties: Record<string, unknown>) => ({
  type: 'object',
  properties,
  required: Object.keys(properties),
  additionalProperties: false,
});
export const string = { type: 'string' };
export const strings = { type: 'array', items: string };
export const array = (items: unknown) => ({ type: 'array', items });
