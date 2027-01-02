import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import sample from '../../examples/trigonometry/topic.json';
import applied from '../../examples/trigonometry/benchmark.json';
import { assessment } from '../../tools/topic/benchmark/assessment';
import { instructorReport } from '../../tools/topic/benchmark/report';
import { readPlayerZip } from '../../tools/topic/editor/import-course';
import { courseZip } from '../../tools/topic/archive';
import { revision } from '../../tools/topic/build';
import { createConnection, speechConnection, type CredentialStore } from '../../tools/topic/credentials';
import { createStudio, reviewPage, type StudioOptions } from '../../tools/topic/studio';
import { callStudio } from '../../tools/topic/agent/client';
import astronomy from '../../examples/astronomy/topic.json';
import type { Draft } from '../../tools/topic/topic';
import { addStop, blank, manualDraft, newGoal, type State } from '../../tools/topic/editor/model';
import { atlas, checkDraft } from '../../tools/topic/topic';
import { Workspace } from '../../tools/topic/editor/workspace';
import { recordingEstimate } from '../../tools/topic/voices';
import { cueIndex, explorerLine, explorerProblem, workedReview, triangle } from '../learn/explorer';
import { answerMatches, fromCable, measurements, problem } from '../learn/cable-problem';
import { compile } from '../../tools/topic/compile';

const example: unknown = structuredClone(sample);
checkDraft(example);
const draft = example;
function cableLesson(content: Draft) {
  const lesson = content.lessons[2].sections[1].explorer;
  if (lesson?.model !== 'cable') throw new Error('Missing cable example');
  return lesson;
}
const name = `${draft.brief.id}-v${draft.brief.version}-${revision(draft)}`;

let root: string;
let server: Server;
let studio: ReturnType<typeof createStudio>;
let port: number;

async function open(options: Partial<StudioOptions> = {}) {
  studio = createStudio({ workspace: root, ...options });
  server = createServer((req, res) => void studio.handle(req, res));
  await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
  port = (server.address() as AddressInfo).port;
}

/** node:http, not fetch, so a test can send any Host or Origin. */
function call(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const text = body === undefined ? undefined : JSON.stringify(body);
  return new Promise<{ status: number; json: () => Record<string, unknown>; text: string }>((done, fail) => {
    const req = request(
      {
        host: '127.0.0.1',
        port,
        method,
        path,
        headers: {
          'X-Studio-Token': studio.token,
          ...(text
            ? { 'Content-Type': 'application/json', 'Content-Length': String(Buffer.byteLength(text)) }
            : {}),
          ...headers,
        },
      },
      (res) => {
        let out = '';
        res.setEncoding('utf8');
        res.on('data', (chunk: string) => (out += chunk));
        res.on('end', () => done({ status: res.statusCode!, json: () => JSON.parse(out), text: out }));
      },
    );
    req.on('error', fail);
    req.end(text);
  });
}

const state = async (): Promise<State> => JSON.parse((await call('GET', '/api/state')).text);
async function saveCourse(value: Draft = draft, brief = value.brief) {
  return call('PUT', '/api/document', { base: (await state()).stamp, brief, draft: value });
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'kraken-studio-'));
});
afterEach(async () => {
  vi.unstubAllGlobals();
  if (server) {
    await studio.close();
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
    server = undefined as unknown as Server;
  }
  rmSync(root, { recursive: true, force: true });
});

describe('Course Studio agent', () => {
  it('ships the same lessons and assessment in the showcase as in the editable example', () => {
    const player: unknown = JSON.parse(
      JSON.stringify(readPlayerZip(courseZip('public/showcase/trigonometry'))),
    );
    checkDraft(player);
    expect(player.brief.version).toBe(draft.brief.version);
    expect(player.lessons).toEqual(draft.lessons);
    expect(assessment(player, applied).warnings).toEqual([]);
  });

  it('builds the full example through Studio and separates the student packet from the grading key', async () => {
    await open();
    const { project, revision: stamp } = await callStudio(port, 'create', { content: draft });
    const review = await callStudio(port, 'review', { project });
    expect(review.valid).toBe(true);
    expect(review.revision).toBe(stamp);
    const { name: build } = await callStudio(port, 'build', { project, approve: stamp, audio: 'captions' });
    await studio.settled();
    expect(await callStudio(port, 'status', { project })).toMatchObject({
      kind: 'build',
      running: false,
      result: build,
    });
    const { path } = await callStudio(port, 'export', { project, name: build });
    const published: unknown = JSON.parse(JSON.stringify(readPlayerZip(readFileSync(path))));
    checkDraft(published);
    const { packet, score } = assessment(published, applied);
    expect(packet.lessons.map((l) => l.questions.length)).toEqual(draft.lessons.map((l) => l.tasks.length));
    expect(JSON.stringify(packet)).not.toMatch(
      /"(answer|answers|explain|feedback|hints|expected|method|guidance)":/,
    );
    const first = packet.lessons[0].questions[0];
    const responses = {
      [first.id]: { trial: '8', transfer: '13', reasoning: 'Counted the <marks>.', support: 'partial' },
    };
    const result = score({ assessment: packet.assessment, responses });
    expect(result.totals).toEqual({ expected: 40, submitted: 1, trialCorrect: 1, transferCorrect: 0 });
    expect(result.review).toContain('measure');
    expect(instructorReport(result)).toContain('Counted the &lt;marks&gt;.');
    expect(() => score({ assessment: 'different-run', responses })).toThrow('different assessment');

    const writer = await callStudio(port, 'benchmark', { project });
    expect(writer.objectives).toHaveLength(40);
    expect(writer.saved).toBeNull();
    expect(JSON.stringify(writer)).not.toContain(draft.lessons[0].sections[0].text.slice(0, 40));
    await expect(callStudio(port, 'packet', { project, name: build, condition: 'course' })).rejects.toThrow(
      'Save a benchmark first',
    );
    await expect(
      callStudio(port, 'save_benchmark', { project, content: { ...applied, items: applied.items.slice(1) } }),
    ).rejects.toThrow('Unmapped');
    expect(await callStudio(port, 'save_benchmark', { project, content: applied })).toMatchObject({
      saved: true,
      items: 40,
    });
    await expect(callStudio(port, 'save_benchmark', { project, content: applied })).rejects.toThrow(
      'replace',
    );
    const sent = await callStudio(port, 'packet', { project, name: build, condition: 'baseline' });
    expect(readdirSync(join(sent.path, '..'))).toEqual(['packet.json']);
    const before: unknown = JSON.parse(readFileSync(sent.path, 'utf8'));
    rmSync(join(sent.path, '..'), { recursive: true });
    expect(before).toMatchObject({ condition: 'baseline', assessment: packet.assessment });
    expect(before).not.toHaveProperty('lessons');
    const answer = (id: string, transfer: string) => ({
      [id]: { trial: '?', transfer, reasoning: 'Counted.', support: 'taught' },
    });
    const learner = 'test-model';
    const baseline = await callStudio(port, 'score', {
      project,
      name: build,
      learner,
      responses: { assessment: packet.assessment, condition: 'baseline', responses: answer('1', '13') },
    });
    expect(baseline).toMatchObject({ condition: 'baseline', gain: null });
    const course = await callStudio(port, 'score', {
      project,
      name: build,
      learner,
      responses: { assessment: packet.assessment, condition: 'course', responses: answer('1', '14 cm') },
    });
    expect(course.gain.transfer).toMatchObject({ before: 0, after: 1, gain: 1 });
    expect(course.gain.learned).toEqual(['measure']);
    expect(readFileSync(course.report, 'utf8')).toContain('LEARNING GAIN');
    expect(course.judge).toEqual([]);
    await expect(
      callStudio(port, 'judge', {
        project,
        run: course.run,
        judgements: { 1: { correct: true, reason: 'Fine.' } },
      }),
    ).rejects.toThrow('Only answered rubric items');
    const saved = await callStudio(port, 'results', { project });
    expect(saved.runs.map((r: { condition: string }) => r.condition)).toEqual(['baseline', 'course']);
    expect(saved.gain.learner).toBe(learner);
    await expect(
      callStudio(port, 'playtest', { project, name: build, island: 'anchorage', journey: true }),
    ).rejects.toThrow('full route');
  }, 30000);

  it('rejects gaps and copied questions and flags repeated inputs even when a formula repeats an angle', () => {
    const copy = structuredClone(draft);
    const task = copy.lessons[3].tasks[1];
    task.practice.prompt = 'A new rope of 27 m is at 32°. Estimate the reach.';
    task.trial.prompt = 'A 27 m slide is at 32°. Find its reach. Use cos(32°).';
    expect(assessment(copy, applied).warnings).toContainEqual(expect.stringContaining('27m and 32°'));
    task.trial.prompt = applied.items[0].prompt;
    expect(() => assessment(copy, applied)).toThrow('Repeated transfer prompt');
    expect(() => assessment(draft, { ...applied, items: applied.items.slice(1) })).toThrow('Unmapped');
  });
  it('flags a demonstration with no independent application or worked method', async () => {
    await open();
    const partial = structuredClone(draft);
    const story = cableLesson(partial);
    story.steps = story.steps.filter((s) => s.focus !== 'isolate');
    story.checks = story.checks.filter((c) => c.target !== 'find-adjacent');
    const { project } = await callStudio(port, 'create', { content: partial });
    const { warnings } = await callStudio(port, 'review', { project });
    expect(warnings).toEqual(
      expect.arrayContaining([
        expect.stringContaining('rearrangement'),
        expect.stringContaining('independently'),
      ]),
    );
  });
  it('rejects broken story cues before staging and keeps the draft unchanged', async () => {
    await open();
    await saveCourse();
    const project = 'home',
      base = (await state()).stamp;
    const { explorerSchema } = await callStudio(port, 'guide', { project });
    expect(explorerSchema.anyOf).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ properties: expect.objectContaining({ model: { const: 'seasons' } }) }),
        expect.objectContaining({ properties: expect.objectContaining({ model: { enum: ['cable'] } }) }),
      ]),
    );
    await expect(
      callStudio(port, 'propose', {
        project,
        base,
        changes: [
          {
            label: 'Change narration',
            edits: [
              {
                op: 'set',
                path: '/lessons/2/sections/1/explorer/steps/1/cue',
                value: 'absent phrase',
              },
            ],
          },
        ],
      }),
    ).rejects.toThrow('cue phrase');
    await expect(
      callStudio(port, 'preview', { project, island: 'thousand-bough', start: 'explorer', item: 1 }),
    ).rejects.toThrow('3D lesson');
    expect((await state()).agent).toBeNull();
    expect((await state()).stamp).toBe(base);
  });
  it('connects through MCP and uses the same project and tool policy as the CLI', async () => {
    await open();
    const client = new Client({ name: 'studio-test', version: '1.0.0' });
    try {
      await client.connect(
        new StdioClientTransport({
          command: process.execPath,
          args: ['--import', 'tsx', 'tools/topic/agent/mcp.ts', `--port=${port}`],
        }),
      );
      const { tools } = await client.listTools();
      expect(tools.map((t) => t.name)).toContain('course_propose');
      const created = await client.callTool({ name: 'course_create', arguments: { content: astronomy } });
      const [{ key: project }] = (await callStudio(port, 'list', {})).courses;
      expect(created.structuredContent).toMatchObject({ valid: true, project });
      const result = await callStudio(port, 'read', { project, island: 'anchorage' });
      expect(result.lesson).toEqual(astronomy.lessons[0]);
      const paid = await client.callTool({
        name: 'course_build',
        arguments: { project, approve: result.revision, audio: 'elevenlabs' },
      });
      expect(paid.isError).toBe(true);
      expect((await callStudio(port, 'status', { project })).kind).toBeNull();
    } finally {
      await client.close();
    }
  }, 15000);

  it('creates an independent course without a model, validates it and backs up only editable data', async () => {
    await open();
    const guide = await callStudio(port, 'guide', {});
    expect(guide.instructions).toContain('worked example');
    expect(guide.instructions).not.toContain('Never call tools');
    await expect(callStudio(port, 'validate', {})).rejects.toThrow('Specify content or project');
    const { project, stamp, valid } = await callStudio(port, 'create', { content: astronomy });
    expect(valid).toBe(true);
    const island = await callStudio(port, 'read', { project, island: 'meridian' });
    expect(island.lesson).toEqual(astronomy.lessons[1]);
    const copy = await callStudio(port, 'duplicate', { project, base: stamp, title: 'Night class' });
    expect(copy.project).not.toBe(project);
    expect((await callStudio(port, 'list', {})).courses).toHaveLength(2);
    const { path } = await callStudio(port, 'backup', { project });
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual({
      brief: astronomy.brief,
      draft: astronomy,
      reviewed: [],
    });
    expect((await state()).document).toBeNull();
  });

  it('keeps seasons data and narration together and rejects invalid model settings', () => {
    const source: unknown = structuredClone(astronomy);
    checkDraft(source);
    const lesson = source.lessons[1].sections[4].explorer;
    if (lesson?.model !== 'seasons') throw new Error('Missing seasons lesson');
    const { lines } = compile(source);
    expect(
      lines.filter((line) => line.id.startsWith('lesson01.page4.scene')).map((line) => line.text),
    ).toEqual(lesson.steps.map((s) => s.say));
    expect(workedReview(lesson)).toEqual([]);
    lesson.steps[1].cue = 'not a narrated phrase';
    expect(() => checkDraft(source)).toThrow('cue phrase');
    delete lesson.steps[1].cue;
    lesson.checks[0].tilt = 91;
    expect(() => checkDraft(source)).toThrow('tilt');
  });

  it('keeps suggestions separate, applies only selected changes and rejects obsolete reviews', async () => {
    await open();
    const project = 'home';
    await call('PUT', '/api/document', {
      base: (await state()).stamp,
      brief: draft.brief,
      draft,
      reviewed: ['anchorage', 'meridian'],
    });
    const base = (await state()).stamp;
    const changes = [
      {
        label: 'Explain the first task',
        edits: [{ op: 'set', path: '/lessons/0/tasks/0/dialogue', value: 'Look at the longest side.' }],
      },
      {
        label: 'Clarify the second island',
        edits: [{ op: 'set', path: '/lessons/1/welcome', value: 'Look for the compass.' }],
      },
    ];
    const suggest = () => callStudio(port, 'propose', { project, base, changes });
    const { pending: proposal } = await suggest();
    await expect(callStudio(port, 'build', { project, approve: revision(draft) })).rejects.toThrow(
      'pending changes',
    );
    expect((await state()).document).toEqual(draft);
    expect((await callStudio(port, 'validate', { project, pending: true })).valid).toBe(true);
    await expect(suggest()).rejects.toThrow('already waiting');
    const review = (id: string, selected: number[]) =>
      call('POST', '/api/agent-review', { proposal: id, selected });
    expect((await review(proposal, [0])).status).toBe(200);
    const after = await state();
    const expected = structuredClone(draft);
    expected.lessons[0].tasks[0].dialogue = 'Look at the longest side.';
    expect(after.document).toEqual(expected);
    expect(after.reviewed).toEqual(['meridian']);
    expect(after.agent?.changes).toEqual(changes.slice(1));
    expect((await review(proposal, [0])).status).toBe(409);
    expected.lessons[1].welcome = 'An instructor correction.';
    await saveCourse(expected);
    expect((await review(after.agent!.id, [0])).status).toBe(409);
    expect((await review(after.agent!.id, [])).status).toBe(200);
    expect((await state()).document).toEqual(expected);
    await expect(suggest()).rejects.toThrow('changed');
    const restored = await callStudio(port, 'restore', {
      project,
      base: (await state()).stamp,
      snapshot: after.history[0],
    });
    expect((await callStudio(port, 'read', { project: restored.project })).draft).toEqual(draft);
  });

  it('requires dependent list changes to stay together and rejects overlapping edits', async () => {
    await open();
    await saveCourse();
    const base = (await state()).stamp;
    const move = { op: 'move', path: '/lessons/1', to: 0 };
    const propose = (changes: unknown[]) => callStudio(port, 'propose', { project: 'home', base, changes });
    const reorder = { label: 'Reorder', edits: [move, { ...move, path: '/brief/route/1' }] };
    await expect(
      propose([
        {
          label: 'Incomplete dialogue',
          edits: [{ op: 'set', path: '/lessons/0/tasks/0/dialogue', value: '' }],
        },
      ]),
    ).rejects.toThrow('dialogue');
    expect((await state()).agent).toBeNull();
    await expect(propose([{ label: 'Split', edits: [move] }])).rejects.toThrow('Missing lesson activities');
    await expect(
      propose([
        reorder,
        { label: 'Rename', edits: [{ op: 'set', path: '/lessons/0/title', value: 'Test' }] },
      ]),
    ).rejects.toThrow('one group');
    const { pending } = await propose([reorder]);
    expect((await call('POST', '/api/agent-review', { proposal: pending, selected: [0] })).status).toBe(200);
    expect((await state()).document?.lessons[0]).toEqual(draft.lessons[1]);
  });

  it('restricts the bridge to local agent operations and a single approved build at a time', async () => {
    let finish!: () => void;
    const build = vi.fn(
      () =>
        new Promise<void>((done) => {
          finish = done;
        }),
    );
    await open({ build });
    await saveCourse();
    const local = { 'X-Kraken-Agent': '1' };
    expect(
      (await call('GET', '/agent', undefined, { ...local, Origin: `http://127.0.0.1:${port}` })).status,
    ).toBe(403);
    expect((await call('POST', '/agent', { name: 'list', input: {} }, local)).status).toBe(403);
    for (const name of ['delete', 'publish', 'agent-review', 'speech-key'])
      await expect(callStudio(port, name, {})).rejects.toThrow('Unknown course tool');
    const args = { project: 'home', approve: revision(draft) };
    await expect(callStudio(port, 'build', { ...args, audio: 'elevenlabs' })).rejects.toThrow();
    await expect(callStudio(port, 'build', { ...args, approve: '0'.repeat(16) })).rejects.toThrow(
      'draft changed',
    );
    await callStudio(port, 'build', args);
    await expect(callStudio(port, 'build', args)).rejects.toThrow('Wait for the build');
    expect(build).toHaveBeenCalledTimes(1);
    finish();
    await studio.settled();
    expect(await callStudio(port, 'status', { project: 'home' })).toMatchObject({
      running: false,
      result: name,
    });
  });
});

describe('Course Studio idea assistant', () => {
  const endpoint = 'https://model.example/v1/chat/completions';
  const settings = { endpoint, model: 'course-model', key: 'test-only-credential' };
  const idea = { endpoint, model: settings.model, prompt: 'Teach navigation on two islands.' };
  const answer = (content: string) => Response.json({ choices: [{ message: { content } }] });

  it('proposes only the selected AI change and never writes feedback or extra fields into the course', async () => {
    await open();
    await saveCourse();
    await call('PUT', '/api/ai', settings);
    const base = (await state()).stamp;
    const request = { base, endpoint, model: settings.model, island: 0, goal: 0, part: 'practice' };
    const explain = { correct: 'Count the spaces, not the marks.', wrong: 'Subtract the starting mark.' };
    const send = vi
      .fn()
      .mockResolvedValueOnce(
        answer(JSON.stringify({ explain, dialogue: 'Unrequested', brief: { title: 'Unrequested' } })),
      )
      .mockResolvedValueOnce(
        answer(JSON.stringify({ feedback: 'Check that each worked example teaches its question.' })),
      )
      .mockResolvedValueOnce(
        answer(JSON.stringify({ question: { ...draft.lessons[0].tasks[0].practice, answer: 'missing' } })),
      );
    vi.stubGlobal('fetch', send);
    const expected = structuredClone(draft);
    expected.lessons[0].tasks[0].practice.explain = explain;
    expect((await call('POST', '/api/assist', { ...request, action: 'explanation' })).json()).toEqual({
      replacement: expected,
    });
    expect((await call('POST', '/api/assist', { ...request, action: 'quality' })).json().feedback).toContain(
      'worked example',
    );
    expect((await call('POST', '/api/assist', { ...request, action: 'question' })).status).toBe(502);
    expect((await state()).document).toEqual(draft);
  });

  it('keeps the key in memory and only sends it to the configured provider', async () => {
    await open();
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValue(answer('```json\n' + JSON.stringify(draft.brief) + '\n```'));
    vi.stubGlobal('fetch', send);
    expect((await call('POST', '/api/idea', idea)).status).toBe(409);
    const saved = await call('PUT', '/api/ai', { ...settings, endpoint: 'https://model.example/v1/' });
    expect(saved.json()).toEqual({ ai: { endpoint, model: settings.model }, remembered: false });
    expect(JSON.stringify(await state())).not.toContain(settings.key);
    expect((await call('POST', '/api/idea', { ...idea, endpoint: 'https://other.example' })).status).toBe(
      409,
    );
    expect((await call('POST', '/api/idea', { ...idea, prompt: ' ' })).status).toBe(400);
    expect(send).not.toHaveBeenCalled();
    expect((await call('POST', '/api/idea', idea)).json()).toEqual({ brief: draft.brief });
    expect(send).toHaveBeenCalledOnce();
    const [url, request] = send.mock.calls[0]!;
    expect(url).toBe(endpoint);
    expect(request?.redirect).toBe('error');
    expect(request?.headers).toMatchObject({ Authorization: `Bearer ${settings.key}` });
    const body = String(request?.body);
    expect(body).not.toContain(settings.key);
    expect(JSON.parse(body)).toMatchObject({
      model: settings.model,
      messages: [
        { role: 'system', content: expect.stringContaining('lighthouse') },
        { role: 'user', content: idea.prompt },
      ],
    });
    expect(readdirSync(root)).toEqual(['packages']);
    expect((await call('DELETE', '/api/ai')).json()).toEqual({ ai: null, remembered: false });
    expect((await call('POST', '/api/idea', idea)).status).toBe(409);
  });

  it('restores only for the original endpoint after a restart, and forgets the key on clear', async () => {
    let value: string | null = null;
    const credentials: CredentialStore = {
      getPassword: async () => value,
      setPassword: async (v) => {
        value = v;
      },
      deleteCredential: async () => {
        value = null;
        return true;
      },
    };
    const before = createConnection(root, credentials);
    await before.update('PUT', { ...settings, remember: true });
    await open({ credentials });
    const fields = { endpoint, model: settings.model };
    expect((await call('POST', '/api/ai', { ...fields, endpoint: 'https://other.example/v1' })).status).toBe(
      409,
    );
    expect((await state()).ai).toBeNull();
    expect((await call('POST', '/api/ai', fields)).json()).toEqual({ ai: fields, remembered: true });
    expect(JSON.stringify(await state())).not.toContain(settings.key);
    expect(
      (
        await call('PUT', '/api/ai', {
          ...fields,
          endpoint: 'https://other.example/v1',
          remember: true,
          key: '',
        })
      ).status,
    ).toBe(400);
    expect(
      (await call('PUT', '/api/ai', { ...fields, model: 'second', remember: true, key: '' })).json().ai,
    ).toEqual({ ...fields, model: 'second' });
    expect((await call('DELETE', '/api/ai')).status).toBe(200);
    expect(value).toBeNull();
    expect((await call('POST', '/api/ai', fields)).status).toBe(404);
  });

  it('reports a locked store without leaking credentials or blocking session-only use', async () => {
    const unavailable = async () => {
      throw new Error(settings.key);
    };
    await open({
      credentials: { getPassword: unavailable, setPassword: unavailable, deleteCredential: unavailable },
    });
    const failed = await call('PUT', '/api/ai', { ...settings, remember: true });
    expect(failed.status).toBe(503);
    expect(failed.text).not.toContain(settings.key);
    expect((await state()).ai).toBeNull();
    expect((await call('PUT', '/api/ai', { ...settings, remember: false })).status).toBe(200);
  });

  it('rejects insecure or incomplete settings before making a request', async () => {
    await open();
    for (const change of [
      { endpoint: 'http://remote.example/v1' },
      { endpoint: 'https://model.example/v1?key=test' },
      { model: '' },
      { key: ' ' },
    ]) {
      expect((await call('PUT', '/api/ai', { ...settings, ...change })).status).toBe(400);
    }
    expect((await state()).ai).toBeNull();
  });

  it('fills in omitted publishing fields without assigning the example course license', async () => {
    await open();
    const partial = { ...draft.brief, copyright: undefined, license: undefined };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(answer(JSON.stringify({ brief: partial }))));
    await call('PUT', '/api/ai', settings);
    expect((await call('POST', '/api/idea', idea)).json().brief).toEqual({
      ...draft.brief,
      copyright: 'Course author',
      license: 'All rights reserved',
    });
  });

  it('preserves the saved work on provider errors, malformed JSON and invalid routes', async () => {
    await open();
    await saveCourse();
    await call('PUT', '/api/ai', settings);
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(new Response(settings.key, { status: 401 }))
      .mockResolvedValueOnce(answer('Not JSON'))
      .mockResolvedValueOnce(
        answer(JSON.stringify({ ...draft.brief, route: [...draft.brief.route, ...draft.brief.route] })),
      );
    vi.stubGlobal('fetch', send);
    for (const problem of ['API key', 'usable JSON', 'Duplicate island']) {
      const reply = await call('POST', '/api/idea', idea);
      expect(reply.status).toBe(502);
      expect(reply.text).toContain(problem);
      expect(reply.text).not.toContain(settings.key);
    }
    expect(await state()).toMatchObject({ brief: draft.brief, revision: revision(draft), stale: false });
    expect(String(send.mock.calls[0]![1]?.body)).not.toContain(draft.brief.title);
  });
});

describe('Course Studio', () => {
  it('rejects malformed autosaves before writing history and isolates a damaged course in the library', async () => {
    await open();
    await saveCourse();
    const before = await state();
    const malformed = { ...draft, lessons: [{ island: 'anchorage' }] };
    const res = await call('PUT', '/api/document', {
      base: before.stamp,
      brief: draft.brief,
      draft: malformed,
    });
    expect(res.status).toBe(400);
    expect(await state()).toMatchObject({ stamp: before.stamp, document: draft, history: [] });
    const { id } = (await call('POST', '/api/projects', { kind: 'example' })).json();
    writeFileSync(join(root, 'projects', String(id), 'draft.json'), JSON.stringify(malformed));
    expect((await state()).courses).toContainEqual(
      expect.objectContaining({ key: id, name: 'Unreadable course' }),
    );
    expect((await call('GET', `/api/state?project=${id}`)).status).toBe(400);
    expect((await saveCourse()).status).toBe(200);
  });
  it('keeps a finished suggestion available when another project starts a job', async () => {
    await open({ generate: async () => draft, build: async () => {} });
    const { stamp: base } = (await saveCourse()).json();
    const { id } = (await call('POST', '/api/projects', { kind: 'example' })).json();
    await call('POST', '/api/draft', { base });
    await studio.settled();
    expect((await call('POST', `/api/build?project=${id}`, { approve: revision(draft) })).status).toBe(200);
    await studio.settled();
    expect((await state()).job).toMatchObject({ kind: 'draft', proposal: draft, base });
    expect((await call('GET', `/api/state?project=${id}`)).json().job).toMatchObject({
      kind: 'build',
      result: name,
    });
  });
  it('keeps edits made while a history restore is in flight', async () => {
    await open();
    await saveCourse();
    const original = await state();
    const later = { ...draft, briefing: 'Another version.' };
    await saveCourse(later);
    const saved = await state();
    vi.stubGlobal('courseData', { draft: null });
    vi.stubGlobal('studio', { token: studio.token });
    vi.stubGlobal('location', new URL(`http://127.0.0.1:${port}/`));
    vi.stubGlobal('window', globalThis);
    const store = new Workspace(saved);
    let respond!: (response: Response) => void;
    const sent = new Promise<void>((resolve) => {
      vi.stubGlobal(
        'fetch',
        () =>
          new Promise<Response>((done) => {
            respond = done;
            resolve();
          }),
      );
    });
    const restore = store.restore(saved.history[0]);
    await sent;
    store.edit((doc) => {
      doc.brief.title = 'Unsaved edits';
    });
    respond(Response.json(original));
    await expect(restore).rejects.toThrow('course changed');
    expect(store.doc?.brief.title).toBe('Unsaved edits');
    expect(store.dirty).toBe(true);
    vi.stubGlobal('studio', null);
    await store.flush();
  });
  it('allows unfinished work to be restored but reports every affected destination and refuses release', async () => {
    await open();
    const partial = structuredClone(draft);
    partial.lessons[2].sections[3].text = '';
    partial.lessons[3].tasks[0].dialogue = '';
    const scenario = partial.lessons[7].tasks[4].practice;
    if (scenario.type !== 'scenario') throw new Error('Expected the end-of-course scenario');
    scenario.situation = '';
    const doc = { brief: partial.brief, draft: partial };
    expect((await call('POST', '/api/validate', { ...doc, recovery: true })).status).toBe(200);
    expect((await call('POST', '/api/validate', doc)).status).toBe(400);
    await saveCourse(partial);
    expect((await state()).issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ island: 2, tab: 'Lesson', page: 3, field: 'text' }),
        expect.objectContaining({ island: 3, tab: 'Dialogue', goal: 0 }),
        expect.objectContaining({ island: 7, tab: 'Practice', goal: 4, field: 'situation' }),
      ]),
    );
    expect((await call('POST', '/api/build', { approve: revision(partial) })).status).toBe(400);
    Object.assign(scenario, { options: null });
    expect((await call('POST', '/api/validate', { ...doc, recovery: true })).status).toBe(400);
  });
  it('only answers its own loopback address, same-origin pages and the session token', async () => {
    await open();
    expect((await call('GET', '/api/state', undefined, { Host: `evil.example:${port}` })).status).toBe(403);
    expect((await call('GET', '/api/state', undefined, { Host: `127.0.0.1:${port + 1}` })).status).toBe(403);
    expect((await call('GET', '/api/state', undefined, { Origin: 'http://evil.example' })).status).toBe(403);
    expect((await call('GET', '/api/state', undefined, { 'X-Studio-Token': 'nope' })).status).toBe(403);
    expect((await call('GET', '/api/state', undefined, { Origin: `http://127.0.0.1:${port}` })).status).toBe(
      200,
    );
    expect((await call('GET', '/api/state', undefined, { Host: `localhost:${port}` })).status).toBe(200);
  });

  it('puts the token in the studio page and asks for JSON bodies of a sane size', async () => {
    await open();
    const page = await call('GET', '/', undefined, { 'X-Studio-Token': '' });
    expect(page.status).toBe(200);
    expect(page.text).toContain(`const studio = {"token":"${studio.token}"}`);
    expect((await call('PUT', '/api/document', undefined, { 'Content-Type': 'text/plain' })).status).toBe(
      415,
    );
    const big = await new Promise<number>((done, fail) => {
      const req = request(
        {
          host: '127.0.0.1',
          port,
          method: 'PUT',
          path: '/api/document',
          headers: {
            'X-Studio-Token': studio.token,
            'Content-Type': 'application/json',
            'Content-Length': 9 * 1024 * 1024,
          },
        },
        (res) => {
          done(res.statusCode!);
          req.destroy();
        },
      );
      req.on('error', fail);
      req.flushHeaders();
    });
    expect(big).toBe(413);
  });

  it('saves a brief even when it has problems, and reports them', async () => {
    await open();
    const bad = await saveCourse(draft, { ...draft.brief, route: [] });
    expect(bad.json().briefError).toBeTruthy();
    expect((await state()).briefError).toBeTruthy();
    expect((await call('POST', '/api/draft', { base: bad.json().stamp })).status).toBe(400);
    const good = await saveCourse();
    expect(good.json().briefError).toBeNull();
    expect((await state()).brief).toEqual(draft.brief);
  });

  it('writes a draft in the background, keeps the old one, and runs one job at a time', async () => {
    let finish!: (value: Draft) => void;
    const generate = vi.fn(() => new Promise<Draft>((done) => (finish = done)));
    await open({ generate });
    const old = { ...draft, brief: { ...draft.brief, title: 'Old' } };
    const { stamp: base } = (await saveCourse(old, draft.brief)).json();
    expect((await call('POST', '/api/draft', { base })).status).toBe(200);
    expect((await state()).job).toMatchObject({ kind: 'draft', running: true });
    expect((await call('POST', '/api/draft', { base })).status).toBe(409);
    finish(draft);
    await studio.settled();
    expect(await state()).toMatchObject({ job: { proposal: draft, base }, document: old });
    const after = (await saveCourse()).json();
    expect(after.job).toMatchObject({ kind: 'draft', running: false });
    expect(after.revision).toBe(revision(draft));
    expect(after.package).toBe(name);
    expect(JSON.parse(readFileSync(join(root, 'draft.previous.json'), 'utf8')).brief.title).toBe('Old');
  });

  it('rejects stale builds and edits, and restores a saved plan and draft together', async () => {
    await open();
    const first = (await saveCourse()).json();
    const changed = { ...draft.brief, tagline: 'Changed' };
    const second = (await saveCourse(draft, changed)).json();
    expect(second.stale).toBe(true);
    expect((await call('POST', '/api/build', { approve: revision(draft) })).status).toBe(409);
    expect(
      (await call('PUT', '/api/document', { base: first.stamp, brief: draft.brief, draft })).status,
    ).toBe(409);
    expect((await state()).brief).toEqual(changed);
    const restored = await call('POST', '/api/restore', {
      base: second.stamp,
      name: (second.history as string[])[0],
    });
    expect(restored.json()).toMatchObject({ brief: draft.brief, document: draft, stale: false });
  });

  it('keeps projects separate and refuses unknown project and recovery paths', async () => {
    await open();
    const { id } = (await call('POST', '/api/projects', { kind: 'example' })).json();
    expect((await call('GET', `/api/state?project=${id}`)).json()).toMatchObject({
      brief: sample.brief,
      document: sample,
    });
    expect((await state()).brief).toBeNull();
    expect((await call('GET', '/api/state?project=../')).status).toBe(404);
    expect((await call('POST', '/api/restore', { name: '../draft.json' })).status).toBe(404);
  });

  it('moves only the original course out of a shared workspace and restores its history and builds', async () => {
    const close = vi.fn();
    await open({ preview: async () => ({ url: 'http://127.0.0.1:5311/', close }) });
    await saveCourse({ ...draft, brief: { ...draft.brief, title: 'Earlier' } });
    await saveCourse();
    const { id } = (await call('POST', '/api/projects', { kind: 'example' })).json();
    mkdirSync(join(root, 'packages', name));
    mkdirSync(join(root, 'packages', 'unrelated'));
    await call('POST', '/api/preview', { name });
    const before = await state();
    const home = before.courses.find((c) => c.key === 'home')!;
    expect((await call('POST', '/api/trash', { ...home, action: 'trash', modified: 0 })).status).toBe(409);
    expect((await call('POST', '/api/trash', { ...home, action: 'trash' })).status).toBe(200);
    expect(close).toHaveBeenCalledOnce();
    const moved = await state();
    expect(moved.courses.map((c) => c.key)).toEqual([id]);
    expect(moved.document).toBeNull();
    expect(readdirSync(join(root, 'packages'))).toEqual(['unrelated']);
    const [card] = moved.trash;
    expect((await call('POST', '/api/trash', { ...card, action: 'restore' })).status).toBe(200);
    expect((await call('GET', `/api/state?project=${card.key}`)).json()).toMatchObject({
      document: draft,
      history: before.history,
      packages: [name],
      trash: [],
    });
    expect((await call('DELETE', '/api/trash', { ...card, action: 'delete' })).status).toBe(404);
    expect((await call('DELETE', '/api/trash', { ...card, action: 'delete', key: '..' })).status).toBe(404);
    expect((await call('DELETE', '/api/trash', { ...home, action: 'delete' })).status).toBe(404);
  });

  it('refuses to trash a course during a build and removes only a confirmed trashed project', async () => {
    let finish!: () => void;
    await open({
      build: () =>
        new Promise<void>((resolve) => {
          finish = resolve;
        }),
    });
    const { id } = (await call('POST', '/api/projects', { kind: 'example' })).json();
    const card = (await state()).courses[0];
    await call('POST', `/api/build?project=${id}`, { approve: revision(draft) });
    expect((await call('POST', '/api/trash', { ...card, action: 'trash' })).status).toBe(409);
    finish();
    await studio.settled();
    expect((await call('POST', '/api/trash', { ...card, action: 'trash' })).status).toBe(200);
    expect((await call('GET', `/api/state?project=${id}`)).status).toBe(404);
    expect((await call('POST', '/api/trash', { ...card, action: 'delete' })).status).toBe(400);
    expect((await call('DELETE', '/api/trash', { ...card, action: 'delete' })).status).toBe(200);
    expect(readdirSync(join(root, '.trash'))).toEqual([]);
    expect((await state()).courses).toEqual([]);
  });

  it('proposes a single replacement lesson without rewriting other lessons or the introduction', async () => {
    const generate = vi.fn(async () => ({
      ...draft,
      brief: { ...draft.brief, route: [draft.brief.route[1]] },
      briefing: 'Do not replace',
      lessons: [{ ...draft.lessons[1], title: 'Revised' }],
    }));
    await open({ generate });
    const { stamp: base } = (await saveCourse()).json();
    await call('POST', '/api/draft', { base, index: 1 });
    await studio.settled();
    expect(generate).toHaveBeenCalledWith({ ...draft.brief, route: [draft.brief.route[1]] });
    expect(await state()).toMatchObject({
      document: draft,
      job: {
        proposal: {
          briefing: draft.briefing,
          lessons: [draft.lessons[0], { title: 'Revised' }, ...draft.lessons.slice(2)],
        },
      },
    });
  });

  it('builds only the revision you approved, once, from a frozen copy', async () => {
    const build = vi.fn(async (file: string, destination: string) => {
      expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(draft);
      mkdirSync(destination);
    });
    await open({ build });
    await saveCourse();
    expect((await call('POST', '/api/build', { approve: '0'.repeat(16) })).status).toBe(409);
    const started = await call('POST', '/api/build', { approve: revision(draft), speech: 'captions' });
    expect(started.json()).toEqual({ started: true, name });
    await studio.settled();
    expect(build).toHaveBeenCalledWith(
      join(root, 'draft.approved.json'),
      join(root, 'packages', name),
      revision(draft),
      false,
      undefined,
    );
    expect((await state()).packages).toEqual([name]);
    expect((await call('POST', '/api/build', { approve: revision(draft) })).status).toBe(409);
  });

  it('reports a failed build in the job', async () => {
    await open({ build: () => Promise.reject(new Error('ffmpeg is missing')) });
    await saveCourse();
    await call('POST', '/api/build', { approve: revision(draft) });
    await studio.settled();
    expect((await state()).job).toMatchObject({ kind: 'build', running: false, error: 'ffmpeg is missing' });
  });

  it('separates the speech key, requires paid consent and builds distinct editions', async () => {
    let key: string | null = null;
    const build = vi.fn(async () => {});
    const speechCredentials: CredentialStore = {
      getPassword: async () => key,
      setPassword: async (value) => {
        key = value;
      },
      deleteCredential: async () => {
        key = null;
        return true;
      },
    };
    await open({ build, speechCredentials });
    await saveCourse();
    const paid = { approve: revision(draft), speech: 'elevenlabs' };
    expect((await call('POST', '/api/build', { ...paid, confirmPaid: true })).status).toBe(400);
    await speechConnection(root, speechCredentials).update('PUT', { key: 'test-voice-only', remember: true });
    const saved = await call('POST', '/api/speech-key', {});
    expect(saved.json()).toMatchObject({ configured: true, remembered: true });
    expect((await state()).ai).toBeNull();
    expect(JSON.stringify(await state())).not.toContain('test-voice-only');
    expect((await call('POST', '/api/build', paid)).status).toBe(400);
    expect((await call('POST', '/api/build', { ...paid, speech: true })).status).toBe(400);
    expect(build).not.toHaveBeenCalled();
    expect((await call('POST', '/api/build', { ...paid, speech: 'kokoro' })).json().name).toBe(
      `${name}-kokoro`,
    );
    await studio.settled();
    expect(build).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.any(String),
      paid.approve,
      'kokoro',
      undefined,
    );
    const changed = await call('PUT', '/api/speech-key', { key: 'new-voice-key', remember: true });
    expect(
      (await call('POST', '/api/build', { ...paid, confirmPaid: true, speechVersion: saved.json().version }))
        .status,
    ).toBe(409);
    expect(build).toHaveBeenCalledTimes(1);
    expect(
      (
        await call('POST', '/api/build', {
          ...paid,
          confirmPaid: true,
          speechVersion: changed.json().version,
        })
      ).json().name,
    ).toBe(`${name}-elevenlabs`);
    await studio.settled();
    expect(build).toHaveBeenLastCalledWith(
      expect.any(String),
      expect.any(String),
      paid.approve,
      'elevenlabs',
      'new-voice-key',
    );
    expect((await call('DELETE', '/api/speech-key', {})).status).toBe(200);
    expect(key).toBeNull();
  });

  it('previews only local voices and returns the script for the saved revision', async () => {
    await open();
    await saveCourse();
    const lines = await call('GET', '/api/lines');
    expect(lines.json()).toMatchObject({
      revision: revision(draft),
      lines: expect.arrayContaining([expect.objectContaining({ text: draft.briefing })]),
    });
    const request = await call('POST', '/api/listen', { text: draft.briefing, voice: 'paid-voice' });
    expect(request.text).toContain('Choose a Kokoro voice');
    const changed = { ...draft, voices: { kokoro: { Nell: 'unknown' } } };
    expect((await call('POST', '/api/validate', { brief: draft.brief, draft: changed })).status).toBe(400);
  });

  describe('Course editor', () => {
    it('rejects missing or reversed instrument cues and a measurement that would disclose the target', () => {
      const lesson = structuredClone(cableLesson(draft));
      expect(explorerProblem(lesson)).toBeUndefined();
      const measure = lesson.steps[1];
      const beats = measure.beats!;
      measure.beats = [...beats].reverse();
      expect(explorerProblem(lesson)).toContain('narration order');
      delete measure.beats;
      expect(explorerProblem(lesson)).toContain('six measurement');
      measure.beats = beats;
      lesson.steps[0].unknown = 'angle';
      expect(explorerProblem(lesson)).toContain('adjacent');
    });
    it('reviews the second example independently of the first', () => {
      const lesson = structuredClone(cableLesson(draft));
      expect(workedReview(lesson)).toEqual([]);
      const inverse = lesson.steps.findIndex((s) => s.unknown === 'angle');
      delete lesson.steps[inverse].origin;
      lesson.steps = lesson.steps.filter((s, i) => i < inverse || s.focus !== 'isolate');
      const warnings = workedReview(lesson);
      expect(warnings).toEqual([
        expect.stringContaining('(angle): explain where'),
        expect.stringContaining('(angle): show the unknown'),
      ]);
    });
    it('solves all four unknowns from the displayed measurements without exposing the result', () => {
      const shape = triangle(4, 3, false);
      for (const [key, expected] of [
        ['adjacent', 4],
        ['opposite', 3],
        ['hypotenuse', 5],
        ['angle', 36.9],
      ] as const) {
        const task = problem(shape, key);
        expect(task.answer).toBe(expected);
        expect(answerMatches(String(expected), task)).toBe(true);
        expect(answerMatches('', task)).toBe(false);
        expect(answerMatches('NaN', task)).toBe(false);
      }
      const b = fromCable(60, 14, true);
      expect(measurements(b, 'adjacent')).toEqual({ run: '–', rise: '?', angle: '60°', cable: '14 m' });
      expect(problem(b, 'adjacent').answer).toBe(7);
      expect(answerMatches('11,6', problem(fromCable(50, 18), 'adjacent'))).toBe(true);
    });
    it('keeps narration in the normal voice pipeline with word cues and lesson references', () => {
      const lesson = draft.lessons[2].sections[1].explorer!;
      const { lines } = compile(draft);
      for (const [i, step] of lesson.steps.entries()) {
        const clip = lines.find((l) => l.id === explorerLine('lesson02.page1', i));
        expect(clip).toMatchObject({ text: step.say, speaker: 'Wingman' });
        if (step.cue)
          expect(step.say.split(/\s+/).slice(cueIndex(step)).join(' ').toLowerCase()).toMatch(
            new RegExp('^' + step.cue.toLowerCase()),
          );
      }
    });
    it('changes the reference angle without moving the cable and keeps the ratio when scaled', () => {
      const a = triangle(4, 3, false),
        b = triangle(4, 3, true),
        large = triangle(8, 6, false);
      expect(a.opposite).toBe(b.adjacent);
      expect(a.adjacent).toBe(b.opposite);
      expect(b.hypotenuse).toBe(a.hypotenuse);
      expect(a.angle + b.angle).toBeCloseTo(90);
      expect(a.opposite / a.hypotenuse).toBe(large.opposite / large.hypotenuse);
    });
    it('counts only new voice characters once in both cost estimates', () => {
      const lines = ['A🌊', 'A🌊', 'Cached'].map((text, i) => ({ id: String(i), speaker: 'Juno', text }));
      const info = {
        revision: 'draft',
        lines,
        kokoro: ['record', 'reuse', 'cached'],
        elevenlabs: ['record', 'reuse', 'cached'],
      } as const;
      expect(recordingEstimate(info, 'elevenlabs', 1.25)).toMatchObject({
        characters: 2,
        estimatedCredits: 3,
        pending: [lines[0]],
      });
      expect(recordingEstimate(info, 'kokoro', 1.25).estimatedCredits).toBe(0);
    });
    it('does not reuse deleted objective IDs or the answer for a different measurement rule', () => {
      const old = structuredClone(draft);
      old.brief.route[0].goals[0].id = 'goal-1';
      old.lessons[0].tasks[0].goal = 'goal-1';
      const plan = structuredClone(old.brief);
      plan.route[0].goals.shift();
      const fresh = newGoal(plan, atlas[0], undefined, old.brief);
      expect(fresh.id).not.toBe('goal-1');
      plan.route[0].goals.push(fresh);
      plan.route[7].goals[0].puzzle!.rule = 'cable-length';
      const updated = manualDraft(plan, old);
      expect(updated.lessons[0].tasks.at(-1)?.dialogue).toBe('');
      expect(updated.lessons[7].tasks[0].practice).toMatchObject({
        type: 'numeric',
        answer: 56.6,
        prompt: '',
      });
      expect(updated.lessons[7].tasks[0].trial).toEqual(old.lessons[7].tasks[0].trial);
    });
    it('allocates identifiers across islands and leaves unique stations behind on copy', () => {
      const b = blank();
      addStop(b, atlas[0], draft.brief.route[0]);
      addStop(b, atlas[1], b.route[0]);
      for (const stop of b.route) stop.goals.push(newGoal(b, atlas[0]));
      const ids = b.route.flatMap((s) => s.goals.map((g) => g.id));
      expect(new Set(ids).size).toBe(ids.length);
      expect(b.route[1].goals.every((g) => !g.site)).toBe(true);
    });
    it('keeps compatible lesson work when a route changes', () => {
      const reordered = manualDraft({ ...draft.brief, route: [...draft.brief.route].reverse() }, draft);
      checkDraft(reordered);
      expect(reordered.lessons).toEqual([...draft.lessons].reverse());
    });
  });

  it('previews the current island without building a release or requiring other lessons to be finished', async () => {
    let previewDraft: unknown;
    await open({
      preview: async (directory) => {
        previewDraft = JSON.parse(readFileSync(join(directory, 'topic.json'), 'utf8'));
        return { url: 'http://127.0.0.1:5311/', close: () => {} };
      },
    });
    await saveCourse();
    const edited = structuredClone(draft);
    edited.lessons[0].tasks[0].dialogue = '';
    edited.lessons[1].tasks[0].dialogue = 'Try the revised example.';
    expect((await call('POST', '/api/live', { draft: edited })).status).toBe(400);
    const response = await call('POST', '/api/live', { draft: edited, island: edited.lessons[1].island });
    expect(response.status, response.text).toBe(200);
    expect(response.json().mount).toMatch(/^\/__studio__\/draft-/);
    expect(previewDraft).toMatchObject({ lessons: [edited.lessons[1]] });
    expect(await state()).toMatchObject({ document: draft, packages: [] });
    expect(readdirSync(root)).not.toContain('draft.approved.json');
  }, 30000);

  it('previews only a built package, and one at a time', async () => {
    const close = vi.fn();
    const preview = vi.fn(async () => ({ url: 'http://127.0.0.1:5311/', close }));
    await open({ preview });
    expect((await call('POST', '/api/preview', { name: '../../etc' })).status).toBe(404);
    expect((await call('POST', '/api/folder', { name: '../' })).status).toBe(404);
    expect((await call('GET', '/api/download?name=../')).status).toBe(404);
    expect((await call('POST', '/api/preview', { name })).status).toBe(404);
    mkdirSync(join(root, 'packages', name));
    expect((await call('POST', '/api/preview', { name })).json()).toEqual({ url: 'http://127.0.0.1:5311/' });
    await call('POST', '/api/preview', { name });
    expect(preview).toHaveBeenCalledOnce();
    const other = `${name}-kokoro`;
    mkdirSync(join(root, 'packages', other));
    await call('POST', '/api/preview', { name: other });
    expect(close).toHaveBeenCalledTimes(1);
    expect((await state()).preview).toEqual({ name: other, url: 'http://127.0.0.1:5311/' });
  });
});

describe('reviewPage', () => {
  it('puts the draft and the studio token in the page as script-safe JSON', () => {
    const tricky = { ...draft, brief: { ...draft.brief, title: '</script><b>$& $1' } };
    const page = reviewPage(tricky, { token: 'abc' });
    expect(page).not.toContain('</script><b>');
    expect(page).toContain('\\u003c/script>\\u003cb>$& $1');
    expect(page).toContain('const studio = {"token":"abc"}');
    expect(reviewPage(draft)).toContain('const studio = null');
  });
});
