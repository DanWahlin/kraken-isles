import { spawn } from 'node:child_process';
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createInterface } from 'node:readline';
import { buildSync } from 'esbuild';
import example from '../../examples/trigonometry/topic.json';
import astronomy from '../../examples/astronomy/topic.json';
import { revision } from './build';
import { draftPrompt, generateDraft } from './draft';
import { askModel, proposeBrief, suggest, suggestLesson } from './idea';
import { createConnection, speechConnection, type CredentialStore } from './credentials';
import { compile } from './compile';
import {
  buildName,
  selectedVoice,
  supportsKokoro,
  type VoiceProvider,
  type ScriptInfo,
  type RecordingStatus,
} from './voices';
import { lineHash } from '../voice/lines';
import { kokoro } from '../voice/studio-speech';
import { startPreview } from './preview';
import { courseZip, openFolder } from './archive';
import { decide, pending, selection } from './agent/changes';
import { agentRequest } from './agent/service';
import { assembleDraft, atlas, checkBrief, checkDraft, type Brief, type Draft } from './topic';
import {
  changeTrash,
  editableDocument,
  readCourse,
  project,
  problem,
  Refusal,
  save,
  packageName,
} from './projects';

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
    loader: { '.css': 'text' },
    define: { 'process.env.NODE_ENV': '"production"' },
  }).outputFiles[0].text;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
    <title>Kraken Isles | ${draft ? 'Course review' : 'Course Studio'}</title>
    <link rel="icon" href="data:image/svg+xml;base64,${icon}"><style>${css}</style></head>
    <body><div id="app"></div><script>const studio = ${script(studio)}; const courseData = ${script({ draft, atlas, explorers: [...example.lessons, ...astronomy.lessons].flatMap((l) => l.sections.flatMap((s) => ('explorer' in s && s.explorer ? [s.explorer] : []))) })};</script>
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
  speechCredentials?: CredentialStore;
  openFolder?: (directory: string) => Promise<void>;
  /** Proposes a draft. Only a checked result is offered for acceptance. */
  generate?: (brief: Brief) => Promise<unknown>;
  /** Builds the draft saved in `draftFile`. The default runs the topic CLI, so a long voice build doesn't stop the studio. */
  build?: (
    draftFile: string,
    destination: string,
    approval: string,
    speech: false | VoiceProvider,
    key?: string,
  ) => Promise<void>;
  preview?: (
    directory: string,
    mount?: string,
  ) => Promise<{ url: string; close: () => Promise<void> | void }>;
}

export interface Job {
  kind: 'draft' | 'build' | 'playtest';
  report?: { path: string; passed: boolean; cases: unknown; coverage: unknown };
  project: string;
  started: number;
  running: boolean;
  error?: string;
  result?: string;
  proposal?: Draft;
  base?: string;
  progress?: string;
}

function readyDraft(course: ReturnType<typeof project>) {
  const { draft, stale } = course.current();
  if (stale) throw new Refusal(409, 'The plan changed. Update the draft before building.');
  if (!draft) throw new Refusal(400, 'Review a draft first.');
  const error = problem(checkDraft, draft);
  if (error) throw new Refusal(400, error);
  return draft;
}

function scriptInfo(course: ReturnType<typeof project>): ScriptInfo {
  const draft = readyDraft(course);
  const lines = compile(draft).lines;
  const cast = draft.voices;
  function status(tts: VoiceProvider): RecordingStatus[] {
    const planned = new Set<string>();
    return lines.map((line) => {
      const voice = selectedVoice(cast, tts, line.speaker);
      const key = lineHash({ ...line, tts }, voice);
      const stem = TOOL(`../../.tools/voice-cache/${key}`);
      if (existsSync(stem + '.wav') && existsSync(stem + '.json')) return 'cached';
      if (planned.has(key)) return 'reuse';
      planned.add(key);
      return 'record';
    });
  }
  return { lines, revision: revision(draft), kokoro: status('kokoro'), elevenlabs: status('elevenlabs') };
}

/** Runs `npm run topic -- build` in a child process. Its output goes to the studio's terminal. */
function buildInProcess(
  draftFile: string,
  destination: string,
  approval: string,
  speech: false | VoiceProvider,
  key?: string,
  progress?: (label: string) => void,
) {
  const args = [TOOL('./cli.ts'), 'build', draftFile, destination, `--approve=${approval}`];
  if (speech === 'elevenlabs') args.push('--eleven-key-stdin');
  if (speech === 'kokoro') args.push('--kokoro');
  return new Promise<void>((done, fail) => {
    const child = spawn(process.execPath, [TOOL('../../node_modules/tsx/dist/cli.mjs'), ...args], {
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let total = 0,
      recorded = 0,
      faces = 0;
    createInterface({ input: child.stdout }).on('line', (line) => {
      const captions = /^(\d+) captions/.exec(line);
      if (captions) {
        total = Number(captions[1]);
        progress?.(speech ? `Preparing ${total} lines of speech` : 'Checking captions');
      } else if (/, \d+\.\d+s$/.test(line)) progress?.(`Recording line ${++recorded} of ${total}`);
      else if (/: \d+ cues$/.test(line)) progress?.(`Matching mouth movements · ${++faces} lines complete`);
      else if (line.startsWith('Generated ')) progress?.('Matching mouth movements');
      console.log(line);
    });
    child.stdin.on('error', fail);
    child.stdin.end(speech === 'elevenlabs' ? key : undefined);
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
    "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; img-src 'self' data:; media-src data:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
};

/**
 * The Course Studio's request handler: brief → draft → review → build → preview, saved in one
 * workspace folder. Only pages on this machine's loopback address, with the session token, may call it.
 */
export function createStudio(options: StudioOptions) {
  const workspace = resolve(options.workspace);
  mkdirSync(join(workspace, 'packages'), { recursive: true });
  const generate = options.generate ?? ((brief) => generateDraft(brief));
  const preview = options.preview ?? ((directory, mount) => startPreview(directory, PREVIEW_PORT, mount));
  const token = randomBytes(24).toString('hex');
  const sessions = new Map<string, number>();
  const jobs = new Map<string, Job>();
  const agentJobs = new Map<string, Job>();
  let sample: { path: string; wav: Buffer; expires: number } | undefined;
  let agentVersion = 0;
  const connection = createConnection(workspace, options.credentials);
  const speechKeys = speechConnection(workspace, options.speechCredentials);
  let previewing = false;
  let generating = false;
  let activeJob: Job | null = null;
  let running: Promise<void> = Promise.resolve();
  let shown: { project: string; name: string; url: string; close: () => Promise<void> | void } | null = null;
  let switchingPreview = false;

  async function show(id: string, name: string, source: string | Draft) {
    const mount = typeof source === 'string' ? '/__lesson/' : `/__studio__/${name}/`;
    if (switchingPreview) throw new Refusal(409, 'Wait for the current preview to start.');
    if (shown?.project === id && shown.name === name) return { url: shown.url, mount };
    switchingPreview = true;
    let temporary: string | undefined;
    try {
      let directory: string;
      if (typeof source === 'string') directory = source;
      else {
        temporary = mkdtempSync(join(tmpdir(), 'isles-preview-'));
        const file = join(temporary, 'draft.json');
        save(file, source);
        directory = join(temporary, 'package');
        await buildInProcess(file, directory, revision(source), false);
      }
      await shown?.close();
      shown = null;
      const server = await preview(directory, mount);
      shown = {
        project: id,
        name,
        url: server.url,
        async close() {
          try {
            await server.close();
          } finally {
            if (temporary) rmSync(temporary, { recursive: true, force: true });
          }
        },
      };
      return { url: server.url, mount };
    } catch (error) {
      if (temporary) rmSync(temporary, { recursive: true, force: true });
      throw error;
    } finally {
      switchingPreview = false;
    }
  }

  async function listen(text: unknown, voice: unknown) {
    if (typeof text !== 'string' || !text.trim() || text.length > 1600 || typeof voice !== 'string')
      throw new Refusal(400, 'Enter a spoken line of up to 1,600 characters.');
    if (previewing) throw new Refusal(409, 'Wait for the other preview to finish.');
    previewing = true;
    try {
      return await kokoro(text, voice);
    } finally {
      previewing = false;
    }
  }

  function start(
    id: string,
    kind: Job['kind'],
    work: (job: Job) => Promise<string | undefined>,
    agent = false,
  ) {
    if (activeJob) throw new Refusal(409, `Wait for the ${activeJob.kind} to finish.`);
    const current: Job = { project: id, kind, started: Date.now(), running: true };
    activeJob = current;
    jobs.set(id, current);
    if (agent) agentJobs.set(id, current);
    running = (async () => {
      try {
        current.result = await work(current);
      } catch (error) {
        current.error = message(error);
      } finally {
        current.running = false;
        activeJob = null;
        if (agent) agentVersion++;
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

  async function api(method: string, url: URL, req: IncomingMessage, id: string) {
    const path = url.pathname;
    if (method === 'GET' && path === '/api/agent-version') return { agentVersion };
    const course = project(workspace, id);
    const state = (view: 'editor' | 'library' | 'all' = 'editor') => ({
      ...course.state(view),
      agent: view === 'library' ? null : pending(course),
      agentVersion,
      ai: connection.info(),
      remembered: connection.remembered,
      scope: connection.scope,
      speech: speechKeys.info(),
      job: view === 'library' ? null : (jobs.get(id) ?? null),
      preview: view !== 'library' && shown?.project === id ? { name: shown.name, url: shown.url } : null,
    });
    if (method === 'GET' && path === '/api/state') {
      const view = url.searchParams.get('view');
      return state(view === 'editor' || view === 'library' ? view : 'all');
    }
    if (method === 'POST' && path === '/api/agent-review') {
      const { proposal, selected } = await body(req);
      decide(course, proposal, selected);
      agentVersion++;
      return state();
    }
    if (path === '/api/trash' && (method === 'POST' || method === 'DELETE')) {
      const { action, key, modified } = await body(req);
      if (
        typeof key !== 'string' ||
        (action !== 'delete' && action !== 'trash' && action !== 'restore') ||
        (method === 'DELETE') !== (action === 'delete')
      )
        throw new Refusal(400, 'Choose a course and a Trash action.');
      if (action === 'trash' && (activeJob?.project === key || switchingPreview))
        throw new Refusal(
          409,
          'Wait for the current operation to finish before moving this course to Trash.',
        );
      changeTrash(workspace, action, key, modified);
      if (action === 'trash') {
        jobs.delete(key);
        agentJobs.delete(key);
        if (shown?.project === key) {
          const preview = shown;
          shown = null;
          await preview.close();
        }
      }
      return { action, key };
    }
    if (path === '/api/speech-key' && ['POST', 'PUT', 'DELETE'].includes(method))
      return speechKeys.update(method, await body(req));
    if (path === '/api/lines' && method === 'GET') return scriptInfo(course);
    if (path === '/api/listen' && method === 'POST') {
      const { text, voice } = await body(req);
      const { wav, words } = await listen(text, voice);
      return { audio: `data:audio/wav;base64,${wav.toString('base64')}`, words };
    }
    if (method === 'POST' && path === '/api/projects') {
      const { kind, document } = await body(req);
      return { id: course.create(readCourse(kind === 'example' ? example : document)) };
    }
    if (method === 'POST' && path === '/api/restore') {
      const { base, name } = await body(req);
      course.restore(base, name);
      return state();
    }
    if (method === 'POST' && path === '/api/validate') {
      const input = await body(req);
      if ('source' in input) return readCourse(input.source);
      const { brief, draft, reviewed, recovery } = input;
      if (recovery === true) {
        editableDocument(brief, draft, reviewed);
        return { valid: true };
      }
      const issue = problem(checkBrief, brief) ?? (draft != null ? problem(checkDraft, draft) : null);
      if (issue) throw new Refusal(400, issue);
      return { valid: true };
    }
    if (path === '/api/ai' && ['PUT', 'POST', 'DELETE'].includes(method))
      return connection.update(
        method,
        method === 'DELETE' && !req.headers['content-type'] ? {} : await body(req),
      );
    if (method === 'POST' && (path === '/api/idea' || path === '/api/assist')) {
      const { prompt, endpoint, model, action, base, island, goal, writer, part } = await body(req);
      const lesson =
        path === '/api/assist' &&
        ['dialogue', 'question', 'explanation', 'hints', 'quality'].includes(String(action));
      const cli = (path === '/api/idea' || lesson) && writer === 'cli';
      const ai = cli ? null : connection.active;
      if (!ai && !cli) throw new Refusal(409, 'Set the endpoint, model and key in AI settings first.');
      if (ai && (endpoint !== ai.endpoint || model !== ai.model))
        throw new Refusal(409, 'AI settings changed. Check them before sending your idea.');
      if (path === '/api/idea' && (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 8000))
        throw new Refusal(400, 'Enter a course idea of up to 8,000 characters.');
      if (generating) throw new Refusal(409, 'Wait for the current idea to finish.');
      generating = true;
      try {
        if (lesson) {
          const { draft, stale } = course.guard(base);
          if (!draft || stale) throw new Refusal(409, 'Update the lessons before requesting suggestions.');
          return await suggestLesson(
            ai,
            draft,
            String(action),
            Number(island),
            Number(goal),
            part === 'trial' ? 'trial' : 'practice',
          );
        }
        if (path === '/api/assist' && ai) {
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
      const { brief, draft, base, reviewed } = await body(req);
      course.write(base, { brief, draft, reviewed });
      return state();
    }
    if (method === 'POST' && path === '/api/draft') {
      const { base, index, endpoint, model } = await body(req);
      const { brief, draft, stamp, stale } = course.guard(base);
      if (!brief) throw new Refusal(400, 'Save a course first.');
      const issue = problem(checkBrief, brief);
      if (issue) throw new Refusal(400, issue);
      const service = endpoint ? connection.active : null;
      if (endpoint && (!service || endpoint !== service.endpoint || model !== service.model))
        throw new Refusal(409, 'Check your AI settings before sending.');
      const single = typeof index === 'number';
      if (single && (!draft || !brief.route[index] || stale))
        throw new Refusal(409, 'Update the draft before regenerating a lesson.');
      const plan = single ? { ...brief, route: [brief.route[index]] } : brief;
      start(id, 'draft', async (job) => {
        job.progress = `Writing ${plan.route.length} ${single ? 'lesson' : 'lessons'} for ${plan.route.flatMap((s) => s.goals).length} objectives`;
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
        job.progress = 'Checking the lesson structure, answers and stations';
        checkDraft(result);
        if (draft?.voices) result.voices = draft.voices;
        // A text writer cannot regenerate instructor-authored demonstrations.
        for (const lesson of result.lessons) {
          const previous = draft?.lessons.find((l) => l.island === lesson.island);
          if (!previous) continue;
          for (const [i, section] of previous.sections.entries()) {
            if (!section.explorer) continue;
            const page = lesson.sections.find((s) => s.title === section.title) ?? lesson.sections[i];
            if (
              !page ||
              (page.explorer && JSON.stringify(page.explorer) !== JSON.stringify(section.explorer))
            )
              throw new Error(
                'Keep each existing 3D lesson on a separate page. Review the storyboard before regenerating.',
              );
            page.explorer = section.explorer;
          }
        }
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
    if (method === 'POST' && path === '/api/build') return build(course, await body(req));
    if (method === 'POST' && path === '/api/live') {
      const request = await body(req);
      const draft =
        'proposal' in request
          ? selection(course, request.proposal, request.selected).doc?.draft
          : request.draft;
      return live(id, draft, request.island);
    }
    if (method === 'POST' && (path === '/api/preview' || path === '/api/folder')) {
      const { name } = await body(req);
      const directory = course.buildFolder(name);
      if (path === '/api/folder') {
        await (options.openFolder ?? openFolder)(directory);
        return { name };
      }
      const { url } = await show(id, String(name), directory);
      return { url };
    }
    throw new Refusal(404, 'Not found.');
  }

  function build(course: ReturnType<typeof project>, request: Record<string, unknown>, agent = false) {
    const { id, packages } = course;
    const { approve, speech = 'captions', confirmPaid } = request;
    if (speech !== 'captions' && speech !== 'kokoro' && speech !== 'elevenlabs')
      throw new Refusal(400, 'Choose captions, Kokoro or ElevenLabs.');
    if (speech === 'elevenlabs' && (agent || !speechKeys.key || confirmPaid !== true))
      throw new Refusal(400, 'Set your ElevenLabs key and confirm paid voice generation first.');
    if (speech === 'elevenlabs' && request.speechVersion !== speechKeys.info().version)
      throw new Refusal(409, 'Voice settings changed. Reload Studio and confirm the paid build again.');
    if (agent && pending(course))
      throw new Refusal(409, 'Review the pending changes in Studio before building.');
    const draft = readyDraft(course);
    if (speech === 'kokoro' && !supportsKokoro(draft.brief.language))
      throw new Refusal(400, 'These Kokoro voices support English courses only.');
    const current = revision(draft);
    if (approve !== current) throw new Refusal(409, 'The draft changed. Review the current revision.');
    const name = buildName(packageName(draft), speech);
    if (existsSync(join(packages, name))) throw new Refusal(409, `${name} is already built.`);
    start(
      id,
      'build',
      async (job) => {
        // The build reads this copy, so a save during the build can't change what you approved.
        save(course.file('draft.approved'), draft);
        const args: Parameters<NonNullable<StudioOptions['build']>> = [
          course.file('draft.approved'),
          join(packages, name),
          current,
          speech === 'captions' ? false : speech,
          speech === 'elevenlabs' ? speechKeys.key : undefined,
        ];
        if (options.build) await options.build(...args);
        else
          await buildInProcess(...args, (label) => {
            job.progress = label;
          });
        return name;
      },
      agent,
    );
    return { started: true, name };
  }
  function live(id: string, draft: unknown, island: unknown) {
    if (
      !draft ||
      typeof draft !== 'object' ||
      !('brief' in draft) ||
      !('lessons' in draft) ||
      !Array.isArray(draft.lessons)
    )
      throw new Refusal(400, 'Create lessons before starting a game preview.');
    let selected: unknown = draft;
    try {
      // A finished island can be tested while the rest of the route is still being written.
      if (typeof island === 'string' && problem(checkDraft, draft)) {
        const plan = draft.brief;
        checkBrief(plan);
        const index = plan.route.findIndex((stop) => stop.island === island);
        if (index < 0) throw new Error('Choose an island in this draft.');
        selected = {
          ...draft,
          brief: { ...plan, route: [plan.route[index]] },
          lessons: [draft.lessons[index]],
        };
      }
      checkDraft(selected);
    } catch (error) {
      throw new Refusal(400, `Finish the lesson before previewing: ${message(error)}`);
    }
    const name = `draft-${revision(selected)}`;
    return show(id, name, selected);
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
      if (method === 'GET' && sample && path === sample.path && Date.now() < sample.expires) {
        res.writeHead(200, { ...HEADERS, 'Content-Type': 'audio/wav', 'Content-Length': sample.wav.length });
        res.end(sample.wav);
        return;
      }
      if (path === '/agent') {
        // CLI and stdio MCP share a narrow local transport, never the editor's token or settings API.
        if (
          req.headers.origin !== undefined ||
          req.headers['sec-fetch-site'] !== undefined ||
          req.headers['x-kraken-agent'] !== '1'
        )
          throw new Refusal(403, 'Local agent clients only.');
        const now = Date.now();
        for (const [key, expires] of sessions) if (expires <= now) sessions.delete(key);
        if (method === 'GET') {
          if (sessions.size >= 128) throw new Refusal(429, 'Wait before connecting more agents.');
          const agentToken = randomBytes(24).toString('hex');
          sessions.set(agentToken, now + 30_000);
          res.writeHead(204, { ...HEADERS, 'X-Course-Session': agentToken });
          res.end();
          return;
        }
        const session = req.headers['x-course-session'];
        if (method !== 'POST' || typeof session !== 'string' || !sessions.delete(session))
          throw new Refusal(403, 'Reconnect the agent.');
        const { name, input } = await body(req);
        const origin = `http://${req.headers.host}`;
        const result = await agentRequest(
          {
            workspace,
            origin,
            start: (key, kind, work) => start(key, kind, work, true),
            job: (key) => agentJobs.get(key) ?? null,
            lines: (key) => scriptInfo(project(workspace, key)),
            sample: async (text, voice) => {
              const { wav } = await listen(text, voice);
              const path = `/sample/${randomBytes(24).toString('hex')}.wav`;
              const ttl = 5 * 60_000;
              sample = { path, wav, expires: Date.now() + ttl };
              setTimeout(() => {
                if (sample?.path === path) sample = undefined;
              }, ttl).unref();
              return origin + path;
            },
            build: (key, payload) => build(project(workspace, key), payload, true),
            live,
          },
          name,
          input,
        );
        if (
          ['create', 'propose', 'rename', 'duplicate', 'restore', 'build', 'playtest', 'preview'].includes(
            String(name),
          )
        )
          agentVersion++;
        json(200, result);
        return;
      }
      if (path.startsWith('/api/')) {
        if (!authorised(req)) throw new Refusal(403, 'Reload the studio page.');
        if (method === 'GET' && path === '/api/download') {
          const course = project(workspace, id);
          const name = url.searchParams.get('name');
          const archive = courseZip(course.buildFolder(name));
          res.writeHead(200, {
            ...HEADERS,
            'Content-Type': 'application/zip',
            'Content-Disposition': `attachment; filename="${name}.zip"`,
            'Content-Length': archive.byteLength,
          });
          res.end(archive);
          return;
        }
        json(200, await api(method, url, req, id));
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
