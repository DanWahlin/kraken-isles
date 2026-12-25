import { spawn } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildSync } from 'esbuild';
import example from '../../examples/trigonometry/topic.json';
import { revision } from './build';
import { draftPrompt, generateDraft } from './draft';
import { askModel, proposeBrief, suggest } from './idea';
import { createConnection, type CredentialStore } from './credentials';
import { startPreview } from './preview';
import { assembleDraft, atlas, checkBrief, checkDraft, type Brief, type Draft } from './topic';
import { project, problem, Refusal, save, packageName, type Document } from './projects';

const TOOL = (path: string) => fileURLToPath(new URL(path, import.meta.url));
// The CLI's review page must also work as a single file, without the studio server.
let client: string;
function page(studio: { token: string } | null, draft: Draft | null = null) {
  const icon = readFileSync(TOOL('../../public/favicon.svg'), 'base64');
  const css = readFileSync(TOOL('./studio.css'), 'utf8').replace(
    /(?:brigantine|instructors|islands)\.webp/g,
    (name) => `data:image/webp;base64,${readFileSync(TOOL(`./${name}`), 'base64')}`,
  );
  client ??= buildSync({
    entryPoints: [TOOL('./editor/main.tsx')],
    bundle: true,
    minify: true,
    write: false,
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
  }).outputFiles[0].text;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Kraken Isles | ${draft ? 'Course review' : 'Course Studio'}</title>
    <link rel="icon" href="data:image/svg+xml;base64,${icon}"><style>${css}</style></head>
    <body><div id="app"></div><script>const studio = ${script(studio)}; const courseData = ${script({ draft, atlas })};</script>
    <script>${client}</script></body></html>`;
}
const script = (value: unknown) => JSON.stringify(value).replaceAll('<', '\\u003c');

/** The review page with the draft in it. With a studio token, its edits save back to the studio. */
export function reviewPage(draft: Draft, studio?: { token: string }) {
  return page(studio ?? null, draft);
}

export interface StudioOptions {
  workspace: string;
  credentials?: CredentialStore;
  /** Proposes a draft. Only a checked result is offered for acceptance. */
  generate?: (brief: Brief) => Promise<unknown>;
  /** Builds the draft saved in `draftFile`. The default runs the topic CLI, so a long voice build doesn't stop the studio. */
  build?: (draftFile: string, destination: string, approval: string, speech: boolean) => Promise<void>;
  preview?: (directory: string) => Promise<{ url: string; close: () => Promise<void> | void }>;
}

export interface Job {
  kind: 'draft' | 'build';
  project: string;
  started: number;
  running: boolean;
  error?: string;
  result?: string;
  proposal?: Draft;
  base?: string;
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

/**
 * The Course Studio's request handler: brief → draft → review → build → preview, saved in one
 * workspace folder. Only pages on this machine's loopback address, with the session token, may call it.
 */
export function createStudio(options: StudioOptions) {
  const workspace = resolve(options.workspace);
  mkdirSync(join(workspace, 'packages'), { recursive: true });
  const generate = options.generate ?? ((brief) => generateDraft(brief));
  const build = options.build ?? buildInProcess;
  const preview = options.preview ?? ((directory) => startPreview(directory, PREVIEW_PORT));
  const token = randomBytes(24).toString('hex');
  const connection = createConnection(workspace, options.credentials);
  let generating = false;
  let job: Job | null = null;
  let running: Promise<void> = Promise.resolve();
  let shown: { project: string; name: string; url: string; close: () => Promise<void> | void } | null = null;

  function start(id: string, kind: Job['kind'], work: (job: Job) => Promise<string | undefined>) {
    if (job?.running) throw new Refusal(409, `Wait for the ${job.kind} to finish.`);
    const current: Job = { project: id, kind, started: Date.now(), running: true };
    job = current;
    running = (async () => {
      try {
        current.result = await work(current);
      } catch (error) {
        current.error = message(error);
      } finally {
        current.running = false;
      }
    })();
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
    let value: unknown;
    try {
      value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      throw new Refusal(400, 'The request is not valid JSON.');
    }
    if (!value || typeof value !== 'object' || Array.isArray(value))
      throw new Refusal(400, 'Send a JSON object.');
    return value as Record<string, unknown>;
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

  async function api(method: string, path: string, req: IncomingMessage, id: string) {
    const course = project(workspace, id);
    const { packages } = course;
    const state = () => ({
      ...course.state(),
      ai: connection.info(),
      remembered: connection.remembered,
      scope: connection.scope,
      job: job?.project === id ? job : null,
      preview: shown?.project === id ? { name: shown.name, url: shown.url } : null,
    });
    if (method === 'GET' && path === '/api/state') return state();
    if (method === 'POST' && path === '/api/projects') {
      const { kind, document } = await body(req);
      const doc = kind === 'example' ? { brief: example.brief, draft: example } : document;
      if (
        !doc ||
        typeof doc !== 'object' ||
        !('brief' in doc) ||
        !doc.brief ||
        typeof doc.brief !== 'object' ||
        !('route' in doc.brief) ||
        !Array.isArray(doc.brief.route)
      )
        throw new Refusal(400, 'Choose a course to copy.');
      return { id: course.create(doc as Document) };
    }
    if (method === 'POST' && path === '/api/restore') {
      const { base, name } = await body(req);
      course.restore(base, name);
      return state();
    }
    if (method === 'POST' && path === '/api/validate') {
      const { brief, draft } = await body(req);
      const issue = problem(checkBrief, brief) ?? (draft ? problem(checkDraft, draft) : null);
      if (issue) throw new Refusal(400, issue);
      return { valid: true };
    }
    if (path === '/api/ai' && ['PUT', 'POST', 'DELETE'].includes(method))
      return connection.update(
        method,
        method === 'DELETE' && !req.headers['content-type'] ? {} : await body(req),
      );
    if (method === 'POST' && (path === '/api/idea' || path === '/api/assist')) {
      const { prompt, endpoint, model, action, base, island, goal } = await body(req);
      const ai = connection.active;
      if (!ai) throw new Refusal(409, 'Set the endpoint, model and key in AI settings first.');
      if (endpoint !== ai.endpoint || model !== ai.model)
        throw new Refusal(409, 'AI settings changed. Check them before sending your idea.');
      if (path === '/api/idea' && (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 8000))
        throw new Refusal(400, 'Enter a course idea of up to 8,000 characters.');
      if (generating) throw new Refusal(409, 'Wait for the current idea to finish.');
      generating = true;
      try {
        if (path === '/api/assist') {
          const { brief } = course.guard(base);
          if (!brief) throw new Refusal(400, 'Save a course first.');
          return await suggest(ai, brief, String(action), Number(island), Number(goal));
        }
        return { brief: await proposeBrief(ai, String(prompt).trim()) };
      } catch (error) {
        if (error instanceof Refusal) throw error;
        throw new Refusal(502, message(error));
      } finally {
        generating = false;
      }
    }
    if (method === 'PUT' && path === '/api/document') {
      const { brief, draft, base } = await body(req);
      if (
        draft !== null &&
        (!draft ||
          typeof draft !== 'object' ||
          !('brief' in draft) ||
          !('lessons' in draft) ||
          !Array.isArray(draft.lessons))
      )
        throw new Refusal(400, 'Send a course draft.');
      course.write(base, { brief: brief as Brief, draft: draft as Draft | null });
      return state();
    }
    if (method === 'POST' && path === '/api/draft') {
      const { base, index, endpoint, model } = await body(req);
      const { brief, draft, stamp } = course.guard(base);
      if (!brief) throw new Refusal(400, 'Save a course first.');
      const issue = problem(checkBrief, brief);
      if (issue) throw new Refusal(400, issue);
      const service = endpoint ? connection.active : null;
      if (endpoint && (!service || endpoint !== service.endpoint || model !== service.model))
        throw new Refusal(409, 'Check your AI settings before sending.');
      const single = typeof index === 'number';
      if (single && (!draft || !brief.route[index] || course.state().stale))
        throw new Refusal(409, 'Update the draft before regenerating a lesson.');
      const plan = single ? { ...brief, route: [brief.route[index]] } : brief;
      start(id, 'draft', async (job) => {
        const result = service
          ? assembleDraft(
              plan,
              await askModel(
                service,
                'Return the requested course JSON. Do not call tools.',
                draftPrompt(plan),
              ),
            )
          : await generate(plan);
        checkDraft(result);
        if (single && draft) {
          draft.lessons[index] = result.lessons[0];
          checkDraft(draft);
        }
        job.proposal = single && draft ? draft : result;
        job.base = stamp;
        return undefined;
      });
      return { started: true };
    }
    if (method === 'POST' && path === '/api/build') {
      const { approve, speech } = await body(req);
      const { document: draft, stale, draftError } = course.state();
      if (!draft || draftError) throw new Refusal(400, draftError ?? 'Review a draft first.');
      if (stale) throw new Refusal(409, 'The plan changed. Update the draft before building.');
      const current = revision(draft);
      if (approve !== current) throw new Refusal(409, 'The draft changed. Review the current revision.');
      const name = packageName(draft);
      if (existsSync(join(packages, name))) throw new Refusal(409, `${name} is already built.`);
      start(id, 'build', async () => {
        // The build reads this copy, so a save during the build can't change what you approved.
        save(course.file('draft.approved'), draft);
        await build(course.file('draft.approved'), join(packages, name), current, speech === true);
        return name;
      });
      return { started: true, name };
    }
    if (method === 'POST' && path === '/api/preview') {
      const { name } = await body(req);
      if (typeof name !== 'string' || !course.state().packages.includes(name))
        throw new Refusal(404, 'Build the package first.');
      await shown?.close();
      shown = null;
      const server = await preview(join(packages, name));
      shown = { project: id, name, ...server };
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
      const url = new URL(req.url ?? '/', 'http://studio');
      const path = url.pathname;
      const id = url.searchParams.get('project') ?? 'home';
      if (path.startsWith('/api/')) {
        if (!authorised(req)) throw new Refusal(403, 'Reload the studio page.');
        json(200, await api(method, path, req, id));
      } else if (method === 'GET' && (path === '/' || path === '/review'))
        send(200, 'text/html; charset=utf-8', page({ token }));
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
