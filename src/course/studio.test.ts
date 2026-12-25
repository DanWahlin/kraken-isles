import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import sample from '../../examples/trigonometry/topic.json';
import { revision } from '../../tools/topic/build';
import { createConnection, type CredentialStore } from '../../tools/topic/credentials';
import { createStudio, reviewPage, type StudioOptions } from '../../tools/topic/studio';
import type { Draft } from '../../tools/topic/topic';
import { addStop, blank, manualDraft, newGoal } from '../../tools/topic/editor/model';
import { atlas, checkDraft } from '../../tools/topic/topic';

const draft = sample as unknown as Draft;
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
          ...(text ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
      },
      (res) => {
        let out = '';
        res.on('data', (chunk: Buffer) => (out += chunk.toString()));
        res.on('end', () => done({ status: res.statusCode!, json: () => JSON.parse(out), text: out }));
      },
    );
    req.on('error', fail);
    req.end(text);
  });
}

const state = async () => (await call('GET', '/api/state')).json();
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

describe('Course Studio idea assistant', () => {
  const endpoint = 'https://model.example/v1/chat/completions';
  const settings = { endpoint, model: 'course-model', key: 'test-only-credential' };
  const idea = { endpoint, model: settings.model, prompt: 'Teach navigation on two islands.' };
  const answer = (content: string) => Response.json({ choices: [{ message: { content } }] });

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
      brief: draft.brief,
      document: draft,
    });
    expect((await state()).brief).toBeNull();
    expect((await call('GET', '/api/state?project=../')).status).toBe(404);
    expect((await call('POST', '/api/restore', { name: '../draft.json' })).status).toBe(404);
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
      job: { proposal: { briefing: draft.briefing, lessons: [draft.lessons[0], { title: 'Revised' }] } },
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
    const started = await call('POST', '/api/build', { approve: revision(draft), speech: true });
    expect(started.json()).toEqual({ started: true, name });
    await studio.settled();
    expect(build).toHaveBeenCalledWith(
      join(root, 'draft.approved.json'),
      join(root, 'packages', name),
      revision(draft),
      true,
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

  describe('Course editor', () => {
    it('allocates identifiers across islands and leaves unique stations behind on copy', () => {
      const b = blank();
      addStop(b, atlas[0], draft.brief.route[0]);
      addStop(b, atlas[1], b.route[0]);
      for (const stop of b.route) stop.goals.push(newGoal(b, atlas[0]));
      const ids = b.route.flatMap((s) => s.goals.map((g) => g.id));
      expect(new Set(ids).size).toBe(4);
      expect(b.route[1].goals[0].site).toBeUndefined();
    });
    it('keeps compatible lesson work when a route changes', () => {
      const reordered = manualDraft({ ...draft.brief, route: [...draft.brief.route].reverse() }, draft);
      checkDraft(reordered);
      expect(reordered.lessons).toEqual([...draft.lessons].reverse());
    });
  });

  it('previews only a built package, and one at a time', async () => {
    const close = vi.fn();
    const preview = vi.fn(async () => ({ url: 'http://127.0.0.1:5311/', close }));
    await open({ preview });
    expect((await call('POST', '/api/preview', { name: '../../etc' })).status).toBe(404);
    expect((await call('POST', '/api/preview', { name })).status).toBe(404);
    mkdirSync(join(root, 'packages', name));
    expect((await call('POST', '/api/preview', { name })).json()).toEqual({ url: 'http://127.0.0.1:5311/' });
    await call('POST', '/api/preview', { name });
    expect(close).toHaveBeenCalledTimes(1);
    expect((await state()).preview).toEqual({ name, url: 'http://127.0.0.1:5311/' });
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
