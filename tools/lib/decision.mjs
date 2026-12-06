// A client for a Microsoft Foundry Microsoft-Decision-1 deployment: a small, fast model that answers
// typed questions about a state (text or JSON) with a choice, a score or a yes/no probability, and
// no prose. tools/explorer.mjs asks it for a first-time player's next move a few times a second.
//   https://learn.microsoft.com/en-us/azure/foundry/foundry-models/how-to/use-foundry-models-microsoft-decision
// The settings come from the environment, then the project's `.env`, then `~/.env`: AI_DECISION_ENDPOINT
// (…/providers/microsoft/v1/systemone), AI_DECISION_KEY and AI_DECISION_MODEL (the deployment's name). The key goes in the `api-key` header only:
// it is never logged, and no error this module throws contains it.
import { existsSync, readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const NAMES = ['AI_DECISION_ENDPOINT', 'AI_DECISION_KEY', 'AI_DECISION_MODEL'];
/** The project's `.env` (git-ignored), then the user's. */
const ENV_FILES = [
  join(dirname(fileURLToPath(import.meta.url)), '..', '..', '.env'),
  join(homedir(), '.env'),
];

/** `KEY=value` lines (quotes and an `export ` prefix dropped; `#` lines skipped) as an object. */
export function parseEnv(text) {
  const out = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim().replace(/^export\s+/, '');
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq < 1) continue;
    const value = line.slice(eq + 1).trim();
    const quoted = /^(["']).*\1$/.test(value);
    out[line.slice(0, eq).trim()] = quoted ? value.slice(1, -1) : value;
  }
  return out;
}

/**
 * The deployment's settings: `{ endpoint, key, model }`, from `env` first and then the first file in
 * `paths` that has them. Throws (naming what is missing, never a value) if one isn't set.
 */
export function decisionSettings({ env = process.env, paths = ENV_FILES } = {}) {
  const files = NAMES.every((n) => env[n])
    ? []
    : paths.filter((p) => existsSync(p)).map((p) => parseEnv(readFileSync(p, 'utf8')));
  const get = (n) => env[n] || files.find((f) => f[n])?.[n] || '';
  const missing = NAMES.filter((n) => !get(n));
  if (missing.length)
    throw new DecisionError(`not set (environment, ${paths.join(' or ')}): ${missing.join(', ')}`);
  return {
    endpoint: get('AI_DECISION_ENDPOINT'),
    key: get('AI_DECISION_KEY'),
    model: get('AI_DECISION_MODEL'),
  };
}

/** A call that failed: `status` (the HTTP status, 0 if there was none) and the service's `code`. */
export class DecisionError extends Error {
  constructor(message, { status = 0, code = '' } = {}) {
    super(message);
    this.name = 'DecisionError';
    this.status = status;
    this.code = code;
  }
}

/** A `choice` question from its instructions and options (`{ id: what it means }`, two or more). */
export function choiceQuestion(instructions, options) {
  if (Object.keys(options).length < 2) throw new DecisionError('a choice needs two or more options');
  return { type: 'choice', instructions, criteria: options };
}

/**
 * Reads one answer of a response by its question's type:
 * - `choice`: `{ type, choice, probability, probabilities }`, where `probability` is the chosen
 *   option's own (the service's `confidence` is a different measure and is passed along as it is).
 * - `score`: `{ type, score, probabilities, legend }`; `noul`: `{ type, probability }`.
 * A choice that isn't one of `options` (when given) is an error.
 */
export function readAnswer(payload, name, options) {
  const a = payload?.answers?.[name];
  if (!a || typeof a !== 'object') throw new DecisionError(`the response has no answer "${name}"`);
  if (a.type === 'choice') {
    const probabilities = a.probabilities ?? {};
    if (typeof a.choice !== 'string' || (options && !options.includes(a.choice)))
      throw new DecisionError(`"${name}" chose an option that wasn't offered: ${JSON.stringify(a.choice)}`);
    return {
      type: 'choice',
      choice: a.choice,
      probability: Number(probabilities[a.choice] ?? a.confidence ?? 0),
      probabilities,
      confidence: a.confidence ?? null,
    };
  }
  if (a.type === 'score') {
    if (typeof a.score !== 'number') throw new DecisionError(`"${name}" has no score`);
    return { type: 'score', score: a.score, probabilities: a.probabilities ?? {}, legend: a.legend ?? {} };
  }
  if (a.type === 'noul') {
    if (typeof a.noul !== 'number') throw new DecisionError(`"${name}" has no probability`);
    return { type: 'noul', probability: a.noul };
  }
  throw new DecisionError(`"${name}" has an unknown answer type: ${JSON.stringify(a.type)}`);
}

const RETRY = new Set([408, 429, 500, 502, 503, 504]);

/**
 * The client: `ask(state, questions)` posts once (retrying a rate limit, a time-out or a server error
 * up to `retries` times, with a doubling wait) and returns `{ answers, model, usage, ms }`;
 * `choose(state, instructions, options)` asks one choice and returns its answer with `ms`.
 * `fetch`, `sleep` and `now` can be passed in (tests).
 */
export function createDecision({
  endpoint,
  key,
  model,
  fetch = globalThis.fetch,
  timeoutMs = 4000,
  retries = 2,
  backoffMs = 250,
  sleep = (ms) => new Promise((r) => setTimeout(r, ms)),
  now = () => performance.now(),
} = {}) {
  if (!endpoint || !key || !model) throw new DecisionError('endpoint, key and model are all needed');
  const stats = { calls: 0, retries: 0, failures: 0, ms: [], inputTokens: 0, outputTokens: 0 };

  async function post(body) {
    let res;
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'api-key': key, 'Content-Type': 'application/json', Accept: 'application/json' },
        body,
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      const timedOut = e?.name === 'TimeoutError' || e?.name === 'AbortError';
      throw new DecisionError(timedOut ? `no answer in ${timeoutMs} ms` : 'the request could not be sent', {
        status: timedOut ? 408 : 0,
        code: timedOut ? 'timeout' : 'network',
      });
    }
    const text = await res.text();
    let payload = null;
    try {
      payload = JSON.parse(text);
    } catch {
      // Left null: reported below with the status.
    }
    if (!res.ok) {
      const err = payload?.error ?? {};
      throw new DecisionError(`HTTP ${res.status}${err.message ? `: ${err.message}` : ''}`, {
        status: res.status,
        code: String(err.code ?? ''),
      });
    }
    if (!payload || typeof payload.answers !== 'object' || payload.answers === null)
      throw new DecisionError('the response is not JSON with an answers object', { status: res.status });
    return payload;
  }

  async function ask(state, questions) {
    const body = JSON.stringify({ model, state, questions });
    const t0 = now();
    stats.calls++;
    for (let attempt = 0; ; attempt++) {
      try {
        const payload = await post(body);
        const ms = now() - t0;
        stats.ms.push(ms);
        stats.inputTokens += payload.usage?.input_tokens ?? 0;
        stats.outputTokens += payload.usage?.output_tokens ?? 0;
        return { answers: payload.answers, model: payload.model ?? null, usage: payload.usage ?? null, ms };
      } catch (e) {
        const again = e instanceof DecisionError && RETRY.has(e.status) && attempt < retries;
        if (!again) {
          stats.failures++;
          throw e;
        }
        stats.retries++;
        await sleep(backoffMs * 2 ** attempt);
      }
    }
  }

  return {
    ask,
    async choose(state, instructions, options) {
      const res = await ask(state, { move: choiceQuestion(instructions, options) });
      return { ...readAnswer(res, 'move', Object.keys(options)), ms: res.ms };
    },
    /** Calls, retries, failures, tokens and the latencies' median and 95th percentile (ms). */
    stats() {
      const sorted = [...stats.ms].sort((a, b) => a - b);
      const at = (p) =>
        sorted.length ? Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]) : null;
      return {
        calls: stats.calls,
        retries: stats.retries,
        failures: stats.failures,
        inputTokens: stats.inputTokens,
        outputTokens: stats.outputTokens,
        medianMs: at(0.5),
        p95Ms: at(0.95),
      };
    },
  };
}
