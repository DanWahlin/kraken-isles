import { spawn } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import example from '../../examples/trigonometry/topic.json';
import { CHALLENGE_TYPES } from '../../src/course/challenges';
import { revision } from './build';
import { generateDraft } from './draft';
import { startPreview } from './preview';
import { activities, atlas, checkBrief, checkDraft, review, type Brief, type Draft } from './topic';

const TOOL = (path: string) => fileURLToPath(new URL(path, import.meta.url));
const page = (name: string) => readFileSync(TOOL(`./${name}`), 'utf8');
const script = (value: unknown) => JSON.stringify(value).replaceAll('<', '\\u003c');

/** The review page with the draft in it. With a studio token, its edits save back to the studio. */
export function reviewPage(draft: Draft, studio?: { token: string }) {
  return page('review.html')
    .replace('/*TOPIC*/null', () => script({ draft, atlas, activities }))
    .replace('/*STUDIO*/null', () => script(studio ?? null));
}

export interface StudioOptions {
  workspace: string;
  /** Writes a draft. It is checked after it's saved, so a bad draft can be fixed by hand. */
  generate?: (brief: Brief) => Promise<unknown>;
  /** Builds the draft saved in `draftFile`. The default runs the topic CLI, so a long voice build doesn't stop the studio. */
  build?: (draftFile: string, destination: string, approval: string, speech: boolean) => Promise<void>;
  preview?: (directory: string) => Promise<{ url: string; close: () => Promise<void> | void }>;
}

interface Job {
  kind: 'draft' | 'build';
  started: number;
  running: boolean;
  error?: string;
  result?: string;
}

class Refusal extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

/** Runs `npm run topic -- build` in a child process. Its output goes to the studio's terminal. */
export function buildInProcess(draftFile: string, destination: string, approval: string, speech: boolean) {
  const args = [TOOL('./cli.ts'), 'build', draftFile, destination, `--approve=${approval}`];
  if (speech) args.push('--speech');
  return new Promise<void>((done, fail) => {
    const child = spawn(process.execPath, [TOOL('../../node_modules/tsx/dist/cli.mjs'), ...args], {
      stdio: ['ignore', 'inherit', 'pipe'],
    });
    let tail = '';
    child.stderr.on('data', (chunk: Buffer) => {
      process.stderr.write(chunk);
      tail = (tail + chunk.toString()).slice(-2000);
    });
    child.once('error', fail);
    child.once('close', (code, signal) => {
      if (code === 0) done();
      else {
        const last = tail
          .trim()
          .split('\n')
          .filter((line) => /error/i.test(line))
          .pop();
        fail(
          new Error(last ?? `The build stopped (${signal ?? `exit ${code}`}). See the studio's terminal.`),
        );
      }
    });
  });
}

const PACKAGE = /^[a-z][a-z0-9-]{0,49}-v\d+-[0-9a-f]{16}$/;
const packageName = (draft: Draft) => `${draft.brief.id}-v${draft.brief.version}-${revision(draft)}`;
/** The game for a built package. The trigonometry example's own preview keeps 5301. */
const PREVIEW_PORT = 5311;
const MAX_BODY = 8 * 1024 * 1024;
const message = (error: unknown) => (error instanceof Error ? error.message : String(error));
const HEADERS = {
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
  'Referrer-Policy': 'no-referrer',
  'Content-Security-Policy':
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};

/** Writes through a temporary file, so a stopped studio never leaves half a file. */
function save(path: string, value: unknown) {
  const temp = `${path}.${process.pid}.tmp`;
  writeFileSync(temp, JSON.stringify(value, null, 2) + '\n');
  renameSync(temp, path);
}

function load(path: string): { value?: unknown; error?: string } {
  if (!existsSync(path)) return {};
  try {
    return { value: JSON.parse(readFileSync(path, 'utf8')) };
  } catch (error) {
    return { error: `${path}: ${message(error)}` };
  }
}

function check<T>(checker: (input: unknown) => asserts input is T, value: unknown) {
  try {
    checker(value);
    return undefined;
  } catch (error) {
    return message(error);
  }
}

/**
 * The Course Studio's request handler: brief → draft → review → build → preview, saved in one
 * workspace folder. Only pages on this machine's loopback address, with the session token, may call it.
 */
export function createStudio(options: StudioOptions) {
  const workspace = resolve(options.workspace);
  const packages = join(workspace, 'packages');
  mkdirSync(packages, { recursive: true });
  const files = {
    brief: join(workspace, 'brief.json'),
    draft: join(workspace, 'draft.json'),
    previous: join(workspace, 'draft.previous.json'),
    approved: join(workspace, 'draft.approved.json'),
  };
  const generate = options.generate ?? ((brief) => generateDraft(brief));
  const build = options.build ?? buildInProcess;
  const preview = options.preview ?? ((directory) => startPreview(directory, PREVIEW_PORT));
  const token = randomBytes(24).toString('hex');
  let job: Job | null = null;
  let running: Promise<void> = Promise.resolve();
  let shown: { name: string; url: string; close: () => Promise<void> | void } | null = null;

  function start(kind: Job['kind'], work: () => Promise<string | undefined>) {
    if (job?.running) throw new Refusal(409, `Wait for the ${job.kind} to finish.`);
    const current: Job = { kind, started: Date.now(), running: true };
    job = current;
    running = (async () => {
      try {
        current.result = await work();
      } catch (error) {
        current.error = message(error);
      } finally {
        current.running = false;
      }
    })();
  }

  function validBrief() {
    const { value, error } = load(files.brief);
    if (error || value === undefined) throw new Refusal(400, error ?? 'Save a brief first.');
    const issue = check(checkBrief, value);
    if (issue) throw new Refusal(400, `Fix the brief first: ${issue}`);
    return value as Brief;
  }

  function validDraft() {
    const { value, error } = load(files.draft);
    if (error || value === undefined) throw new Refusal(400, error ?? 'Write a draft first.');
    const issue = check(checkDraft, value);
    if (issue) throw new Refusal(400, `Fix the draft first: ${issue}`);
    return value as Draft;
  }

  function state() {
    const brief = load(files.brief);
    const draft = load(files.draft);
    const briefError =
      brief.error ?? (brief.value === undefined ? undefined : check(checkBrief, brief.value));
    const draftError =
      draft.error ?? (draft.value === undefined ? undefined : check(checkDraft, draft.value));
    const valid = draft.value !== undefined && !draftError ? (draft.value as Draft) : null;
    return {
      workspace,
      map: { activities, mechanics: CHALLENGE_TYPES, islands: atlas },
      example: example.brief,
      brief: brief.value ?? null,
      briefError: briefError ?? null,
      draft: draft.value !== undefined,
      draftError: draftError ?? null,
      // The review page's edits to the brief go back to brief.json, so only a newer brief differs.
      stale: !!valid && brief.value !== undefined && !isDeepStrictEqual(valid.brief, brief.value),
      review: valid ? review(valid) : null,
      revision: valid ? revision(valid) : null,
      package: valid ? packageName(valid) : null,
      packages: readdirSync(packages)
        .filter((name) => PACKAGE.test(name))
        .sort(),
      job,
      preview: shown && { name: shown.name, url: shown.url },
    };
  }

  async function body(req: IncomingMessage) {
    if (!/^application\/json\b/.test(req.headers['content-type'] ?? '')) throw new Refusal(415, 'Send JSON.');
    // Refuse before reading, so the answer arrives before the socket closes.
    if (Number(req.headers['content-length'] ?? 0) > MAX_BODY)
      throw new Refusal(413, 'The request is too large.');
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of req as AsyncIterable<Buffer>) {
      size += chunk.length;
      if (size > MAX_BODY) throw new Refusal(413, 'The request is too large.');
      chunks.push(chunk);
    }
    try {
      return JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<string, unknown>;
    } catch {
      throw new Refusal(400, 'The request is not valid JSON.');
    }
  }

  function allowed(req: IncomingMessage) {
    // A page from another site can't name this port's loopback host (DNS rebinding) or send the token.
    const host = req.headers.host ?? '';
    const match = /^(?:127\.0\.0\.1|localhost):(\d+)$/.exec(host);
    if (!match || Number(match[1]) !== req.socket.localPort) return false;
    const origin = req.headers.origin;
    if (origin !== undefined && origin !== `http://${host}`) return false;
    return true;
  }

  function authorised(req: IncomingMessage) {
    const sent = Buffer.from(String(req.headers['x-studio-token'] ?? ''));
    const expected = Buffer.from(token);
    return sent.length === expected.length && timingSafeEqual(sent, expected);
  }

  async function api(method: string, path: string, req: IncomingMessage) {
    if (method === 'GET' && path === '/api/state') return state();
    if (method === 'PUT' && path === '/api/brief') {
      const { brief } = await body(req);
      if (!brief || typeof brief !== 'object') throw new Refusal(400, 'Send a brief object.');
      save(files.brief, brief);
      return { error: check(checkBrief, brief) ?? null };
    }
    if (method === 'PUT' && path === '/api/draft') {
      const { draft } = await body(req);
      if (!draft || typeof draft !== 'object' || !('brief' in draft))
        throw new Refusal(400, 'Send a draft object.');
      save(files.draft, draft);
      // The review page edits goals and guidance, which the next AI draft should use.
      save(files.brief, draft.brief);
      return { error: check(checkDraft, draft) ?? null };
    }
    if (method === 'POST' && path === '/api/draft') {
      const brief = validBrief();
      start('draft', async () => {
        const draft = await generate(brief);
        if (existsSync(files.draft)) renameSync(files.draft, files.previous);
        save(files.draft, draft);
        return check(checkDraft, draft);
      });
      return { started: true };
    }
    if (method === 'POST' && path === '/api/build') {
      const { approve, speech } = await body(req);
      const draft = validDraft();
      const current = revision(draft);
      if (approve !== current) throw new Refusal(409, 'The draft changed. Review the current revision.');
      const name = packageName(draft);
      if (existsSync(join(packages, name))) throw new Refusal(409, `${name} is already built.`);
      start('build', async () => {
        // The build reads this copy, so a save during the build can't change what you approved.
        save(files.approved, draft);
        await build(files.approved, join(packages, name), current, speech === true);
        return name;
      });
      return { started: true, name };
    }
    if (method === 'POST' && path === '/api/preview') {
      const { name } = await body(req);
      if (typeof name !== 'string' || !PACKAGE.test(name) || !existsSync(join(packages, name)))
        throw new Refusal(404, 'Build the package first.');
      await shown?.close();
      shown = null;
      const server = await preview(join(packages, name));
      shown = { name, ...server };
      return { url: server.url };
    }
    throw new Refusal(404, 'Not found.');
  }

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const send = (status: number, type: string, text: string) => {
      res.writeHead(status, { ...HEADERS, 'Content-Type': type });
      res.end(text);
    };
    const json = (status: number, value: unknown) => send(status, 'application/json', JSON.stringify(value));
    try {
      if (!allowed(req)) throw new Refusal(403, 'Open the studio at its 127.0.0.1 address.');
      const method = req.method ?? 'GET';
      const path = new URL(req.url ?? '/', 'http://studio').pathname;
      if (path.startsWith('/api/')) {
        if (!authorised(req)) throw new Refusal(403, 'Reload the studio page.');
        json(200, await api(method, path, req));
      } else if (method === 'GET' && path === '/')
        send(
          200,
          'text/html; charset=utf-8',
          page('studio.html').replace('/*STUDIO*/null', () => script({ token })),
        );
      else if (method === 'GET' && path === '/review')
        send(200, 'text/html; charset=utf-8', reviewPage(validDraft(), { token }));
      else throw new Refusal(404, 'Not found.');
    } catch (error) {
      if (error instanceof Refusal) json(error.status, { error: error.message });
      else json(500, { error: message(error) });
    }
  }

  return {
    token,
    handle,
    /** Resolves when the current draft or build is done. */
    settled: () => running,
    close: async () => {
      await shown?.close();
      shown = null;
    },
  };
}

export async function startStudio(workspace: string, port = 5310) {
  const studio = createStudio({ workspace });
  const server = createServer((req, res) => void studio.handle(req, res));
  await new Promise<void>((done, fail) => {
    server.once('error', fail);
    server.listen(port, '127.0.0.1', done);
  });
  const stop = async () => {
    await studio.close();
    server.close();
    process.exit(0);
  };
  process.once('SIGINT', () => void stop());
  process.once('SIGTERM', () => void stop());
  console.log(`Course Studio: http://127.0.0.1:${port}/`);
  console.log(`Workspace: ${resolve(workspace)}`);
}
