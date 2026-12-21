import { mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, request, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import sample from '../../examples/trigonometry/topic.json';
import { revision } from '../../tools/topic/build';
import { createStudio, reviewPage, type StudioOptions } from '../../tools/topic/studio';
import type { Draft } from '../../tools/topic/topic';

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

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'kraken-studio-'));
});
afterEach(async () => {
  if (server) {
    await studio.close();
    server.closeAllConnections();
    await new Promise((done) => server.close(done));
    server = undefined as unknown as Server;
  }
  rmSync(root, { recursive: true, force: true });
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
    expect((await call('PUT', '/api/brief', undefined, { 'Content-Type': 'text/plain' })).status).toBe(415);
    const big = await new Promise<number>((done, fail) => {
      const req = request(
        {
          host: '127.0.0.1',
          port,
          method: 'PUT',
          path: '/api/brief',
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
    const bad = await call('PUT', '/api/brief', { brief: { ...draft.brief, route: [] } });
    expect(bad.json().error).toBeTruthy();
    expect((await state()).briefError).toBeTruthy();
    expect((await call('POST', '/api/draft')).status).toBe(400);
    const good = await call('PUT', '/api/brief', { brief: draft.brief });
    expect(good.json().error).toBeNull();
    expect((await state()).brief).toEqual(draft.brief);
  });

  it('writes a draft in the background, keeps the old one, and runs one job at a time', async () => {
    let finish!: (value: Draft) => void;
    const generate = vi.fn(() => new Promise<Draft>((done) => (finish = done)));
    await open({ generate });
    await call('PUT', '/api/brief', { brief: draft.brief });
    await call('PUT', '/api/draft', { draft: { ...draft, brief: { ...draft.brief, title: 'Old' } } });
    expect((await call('POST', '/api/draft')).status).toBe(200);
    expect((await state()).job).toMatchObject({ kind: 'draft', running: true });
    expect((await call('POST', '/api/draft')).status).toBe(409);
    finish(draft);
    await studio.settled();
    const after = await state();
    expect(after.job).toMatchObject({ kind: 'draft', running: false });
    expect(after.revision).toBe(revision(draft));
    expect(after.package).toBe(name);
    expect(JSON.parse(readFileSync(join(root, 'draft.previous.json'), 'utf8')).brief.title).toBe('Old');
  });

  it('marks a draft stale when the brief changes, and a review edit saves both', async () => {
    await open();
    await call('PUT', '/api/draft', { draft });
    expect((await state()).stale).toBe(false);
    await call('PUT', '/api/brief', { brief: { ...draft.brief, tagline: 'Changed' } });
    expect((await state()).stale).toBe(true);
    await call('PUT', '/api/draft', { draft });
    expect((await state()).stale).toBe(false);
  });

  it('builds only the revision you approved, once, from a frozen copy', async () => {
    const build = vi.fn(async (file: string, destination: string) => {
      expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual(draft);
      mkdirSync(destination);
    });
    await open({ build });
    await call('PUT', '/api/draft', { draft });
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
    await call('PUT', '/api/draft', { draft });
    await call('POST', '/api/build', { approve: revision(draft) });
    await studio.settled();
    expect((await state()).job).toMatchObject({ kind: 'build', running: false, error: 'ffmpeg is missing' });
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
