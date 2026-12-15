// The first-time player test's parts that run without a browser or the network (tools/explorer.mjs):
// the decision model's client against a mocked fetch, and the trail's steering, stuck watch, episodes
// and summary.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { writeExplorerReport } from '../../tools/lib/explorer-report.mjs';
import { createProgressWatch, createQuizMemory, nextTile } from '../../tools/lib/explorer-completion.mjs';
import {
  DecisionError,
  choiceQuestion,
  createDecision,
  decisionSettings,
  parseEnv,
  readAnswer,
} from '../../tools/lib/decision.mjs';
import {
  acceleratedChoice,
  answerKey,
  createDetourMemory,
  createEpisodes,
  createStuckWatch,
  otherControl,
  promptKey,
  questionKey,
  sideOf,
  steerKeys,
  summarize,
  type Sample,
} from '../../tools/lib/explorer-trail.mjs';

const SETTINGS = { endpoint: 'https://example.test/systemone', key: 'test-key-123', model: 'Decision-1' };
const OPTIONS = { go: 'Walk on', wait: 'Stand still' };

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const choice = (pick: string, probabilities: Record<string, number>) => ({
  model: 'microsoft-decision-1',
  answers: { move: { type: 'choice', choice: pick, confidence: 0.5, probabilities } },
  usage: { input_tokens: 40, output_tokens: 3 },
});
const client = (fetch: typeof globalThis.fetch, more = {}) =>
  createDecision({ ...SETTINGS, fetch, sleep: () => Promise.resolve(), ...more });

describe('the decision client', () => {
  it('posts the deployment, the state and the question, with the key in its header only', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(json(choice('go', { go: 0.9, wait: 0.1 }))),
    );
    const state = { task: 'Find Lyra', compass: { label: 'Lyra', metres: 30 } };
    const answer = await client(fetch).choose(state, 'Pick the next move.', OPTIONS);

    expect(fetch).toHaveBeenCalledTimes(1);
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(SETTINGS.endpoint);
    expect(init?.method).toBe('POST');
    expect(init?.headers).toMatchObject({ 'api-key': SETTINGS.key, 'Content-Type': 'application/json' });
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(body).toEqual({
      model: 'Decision-1',
      state,
      questions: { move: { type: 'choice', instructions: 'Pick the next move.', criteria: OPTIONS } },
    });
    expect(String(init?.body)).not.toContain(SETTINGS.key);
    expect(answer).toMatchObject({ type: 'choice', choice: 'go', probability: 0.9 });
    expect(answer.ms).toBeGreaterThanOrEqual(0);
  });

  it('reads each type of answer', () => {
    const payload = {
      answers: {
        move: { type: 'choice', choice: 'wait', confidence: 0.4, probabilities: { go: 0.3, wait: 0.7 } },
        clear: { type: 'score', score: 1.6, probabilities: { 0: 0.1, 1: 0.2, 2: 0.7 }, legend: { 0: 'no' } },
        lost: { type: 'noul', noul: 0.08 },
      },
    };
    expect(readAnswer(payload, 'move', ['go', 'wait'])).toMatchObject({ choice: 'wait', probability: 0.7 });
    expect(readAnswer(payload, 'clear')).toMatchObject({ type: 'score', score: 1.6 });
    expect(readAnswer(payload, 'lost')).toEqual({ type: 'noul', probability: 0.08 });
  });

  it('refuses a missing answer, an option that was not offered and an unknown type', () => {
    expect(() => readAnswer({ answers: {} }, 'move')).toThrow(DecisionError);
    expect(() => readAnswer(null, 'move')).toThrow(/no answer/);
    const other = { answers: { move: { type: 'choice', choice: 'fly', probabilities: { fly: 1 } } } };
    expect(() => readAnswer(other, 'move', ['go', 'wait'])).toThrow(/wasn't offered/);
    expect(() => readAnswer({ answers: { move: { type: 'essay' } } }, 'move')).toThrow(/unknown answer type/);
    expect(() => choiceQuestion('Pick.', { only: 'One option' })).toThrow(/two or more/);
  });

  it('retries a rate limit and a server error, then answers', async () => {
    const replies = [
      json({ error: { code: 'rate_limit', message: 'slow down' } }, 429),
      json({ error: { code: 'server', message: 'oops' } }, 503),
      json(choice('wait', { go: 0.2, wait: 0.8 })),
    ];
    const fetch = vi.fn<typeof globalThis.fetch>(() => Promise.resolve(replies.shift()!));
    const sleep = vi.fn(() => Promise.resolve());
    const decision = client(fetch, { sleep, backoffMs: 100 });
    const answer = await decision.choose('state', 'Pick.', OPTIONS);
    expect(answer.choice).toBe('wait');
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(sleep.mock.calls).toEqual([[100], [200]]);
    expect(decision.stats()).toMatchObject({
      calls: 1,
      retries: 2,
      failures: 0,
      inputTokens: 40,
      outputTokens: 3,
    });
  });

  it('gives up after its retries, and does not retry a request the service refuses', async () => {
    const busy = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(json({ error: { code: 'busy' } }, 429)),
    );
    const decision = client(busy, { retries: 1 });
    await expect(decision.choose('s', 'Pick.', OPTIONS)).rejects.toMatchObject({ status: 429, code: 'busy' });
    expect(busy).toHaveBeenCalledTimes(2);
    expect(decision.stats().failures).toBe(1);

    const refused = vi.fn<typeof globalThis.fetch>(() =>
      Promise.resolve(
        json({ error: { code: 'unsupported_request_argument', message: 'invalid question move' } }, 400),
      ),
    );
    await expect(client(refused).choose('s', 'Pick.', OPTIONS)).rejects.toMatchObject({
      name: 'DecisionError',
      status: 400,
      code: 'unsupported_request_argument',
      message: 'HTTP 400: invalid question move',
    });
    expect(refused).toHaveBeenCalledTimes(1);
  });

  it('reports a time-out, a network failure and a reply that is not JSON, never with the key', async () => {
    const slow = vi.fn<typeof globalThis.fetch>(() =>
      Promise.reject(Object.assign(new Error('aborted'), { name: 'TimeoutError' })),
    );
    await expect(client(slow, { retries: 0, timeoutMs: 50 }).ask('s', {})).rejects.toMatchObject({
      status: 408,
      code: 'timeout',
    });

    const down = vi.fn<typeof globalThis.fetch>(() =>
      Promise.reject(new Error(`connect failed for key ${SETTINGS.key}`)),
    );
    const failure = await client(down)
      .ask('s', {})
      .catch((e: unknown) => e as DecisionError);
    expect(failure).toBeInstanceOf(DecisionError);
    expect(failure).toMatchObject({ status: 0, code: 'network' });
    expect((failure as DecisionError).message).not.toContain(SETTINGS.key);
    // A network failure isn't retried (nothing says the service is there).
    expect(down).toHaveBeenCalledTimes(1);

    const html = vi.fn<typeof globalThis.fetch>(() => Promise.resolve(new Response('<html>gateway</html>')));
    await expect(client(html).ask('s', {})).rejects.toThrow(/not JSON with an answers object/);
  });

  it('needs all three settings, from the environment or the first .env that has them, and never names a value', () => {
    expect(
      parseEnv('# a note\nexport AI_DECISION_MODEL="Decision-1"\nAI_DECISION_KEY=abc=def\n\nBAD LINE\n'),
    ).toEqual({
      AI_DECISION_MODEL: 'Decision-1',
      AI_DECISION_KEY: 'abc=def',
    });
    const env = { AI_DECISION_ENDPOINT: 'https://e.test', AI_DECISION_KEY: 'k', AI_DECISION_MODEL: 'm' };
    expect(decisionSettings({ env, paths: ['/nowhere/.env'] })).toEqual({
      endpoint: 'https://e.test',
      key: 'k',
      model: 'm',
    });
    const missing = () =>
      decisionSettings({ env: { AI_DECISION_KEY: 'secret-value' }, paths: ['/nowhere/.env'] });
    expect(missing).toThrow(/AI_DECISION_ENDPOINT, AI_DECISION_MODEL/);
    expect(missing).not.toThrow(/secret-value/);
    expect(() => createDecision({ endpoint: '', key: 'k', model: 'm' })).toThrow(DecisionError);
  });
});

describe('accelerated exploration', () => {
  it('records the line before advancing and does not hammer a held line', () => {
    const moves = { listen: 'Listen', next: 'Press E' };
    expect(acceleratedChoice('talk', moves, { hasLine: false })).toBe('listen');
    expect(acceleratedChoice('talk', moves, { hasLine: true })).toBe('next');
    expect(acceleratedChoice('talk', moves, { hasLine: true, advanced: true })).toBe('listen');
  });

  it('follows the marker instead of talking to a neighbour, but asks for a detour', () => {
    const moves = { go_to_marker: 'Walk', interact: 'Press E: Talk to Nell', wait: 'Wait' };
    expect(acceleratedChoice('walk', moves)).toBe('go_to_marker');
    expect(acceleratedChoice('walk', moves, { wanted: true })).toBe('interact');
    expect(acceleratedChoice('walk', { ...moves, left: 'Step left', hop: 'Jump' })).toBeUndefined();
    expect(acceleratedChoice('walk', { ...moves, interact: 'Press E: Unstuck: back' })).toBe('interact');
  });

  it('tries different detours at a wall until it moves or exhausts the alternatives', () => {
    const memory = createDetourMemory();
    const options = (x: number) => {
      const moves = { left: 'Left', right: 'Right', interact: 'Use' };
      memory.filter({ x, z: 1 }, moves);
      return Object.keys(moves);
    };
    options(0);
    memory.remember('left');
    expect(options(0.1)).toEqual(['right', 'interact']);
    memory.remember('right');
    expect(options(0.1)).toContain('left');
    memory.remember('right');
    expect(options(2)).toContain('right');
  });

  it('keeps steering locally when a hint is available on a long approach', () => {
    const walk = { wait: 'Wait', go_to_marker: 'Walk', ask_wingman: 'Ask for a hint' };
    expect(acceleratedChoice('walk', walk)).toBe('go_to_marker');
    expect(acceleratedChoice('walk', { ...walk, run_to_marker: 'Run' })).toBe('run_to_marker');
    expect(acceleratedChoice('walk', { left: 'Step aside', ask_wingman: 'Ask' })).toBeUndefined();
  });

  it('walks past a different lever even when the controls share a verb', () => {
    expect(otherControl('Pull Dry-Run', 'E: Pull --yes')).toBe(true);
    expect(otherControl('Pull Dry-Run', 'E: Pull Dry-Run')).toBe(false);
    const moves = { go_to_marker: 'Walk', interact: 'Press E: Pull --yes' };
    expect(acceleratedChoice('walk', moves)).toBe('go_to_marker');
    expect(acceleratedChoice('walk', moves, { wanted: true })).toBe('interact');
  });

  it('defers external work and advances feedback but leaves unanswered choices to the model', () => {
    expect(acceleratedChoice('panel', { one: 'E I did it', two: 'Esc Later' })).toBe('two');
    const answers = { one: '1 Apple', two: '2 Pear', close: 'Close' };
    expect(acceleratedChoice('panel', answers)).toBeUndefined();
    expect(acceleratedChoice('panel', { ...answers, retry: 'E Try again' }, { verdict: 'wrong' })).toBe(
      'retry',
    );
    expect(acceleratedChoice('panel', { ...answers, more: 'E Continue' }, { verdict: 'right' })).toBe('more');
  });

  it('remembers an interaction across distance changes but not a new instruction', () => {
    const task = { id: 'a', detail: 'Find the stand' };
    const seen = { prompt: 'E: Talk to Nell', compass: { label: 'Stand', distance: 3 } };
    const first = promptKey(seen, task);
    seen.compass.distance = 1;
    expect(promptKey(seen, task)).toBe(first);
    expect(promptKey(seen, { ...task, detail: 'Return to Nell' })).not.toBe(first);
    expect(promptKey({ ...seen, compass: { label: 'Nell' } }, task)).not.toBe(first);
    expect(promptKey({ ...seen, readout: 'New result' }, task)).not.toBe(first);
  });

  it('recognizes a missed answer after a shuffle without excluding it on another question', () => {
    const original = questionKey('task', 'Which tool?', ['1 Terminal', '2 Chat']);
    expect(questionKey('task', 'Which tool?', ['1 Chat', '2 Terminal'])).toBe(original);
    expect(answerKey('2 Terminal')).toBe(answerKey('1 Terminal'));
    expect(questionKey('task', 'Where next?', ['1 Chat', '2 Terminal'])).not.toBe(original);
    expect(questionKey('task', 'Which tool?', ['1 Terminal', '2 Editor'])).not.toBe(original);
  });

  it('distinguishes local moves from measured decisions even without a model call', () => {
    const text = summarize({
      run: {
        islandName: 'Cay',
        mode: 'accelerated',
        minutes: 1,
        seconds: 2,
        decisions: 0,
        localMoves: 8,
        outcome: 'stopped',
      },
      tasks: [],
      episodes: [],
      decision: { calls: 0, medianMs: null, p95Ms: null, failures: 0 },
      answers: [{ t: 1, question: 'Continue?', picked: 'Yes', probability: null, result: 'right' }],
    });
    expect(text).toContain('0 model decisions, 8 local moves');
    expect(text).toContain('Yes | local | right');
    expect(text).not.toContain('ms median');
  });
});

describe('completion runs', () => {
  it('extends a productive walk but stops a loop through familiar prompts and markers', () => {
    const stalled = createProgressWatch(90);
    const walk = (t: number, distance: number, milestone = 'walk', step = 'a') =>
      stalled({ t, distance, step, target: 'yard', milestone });
    expect(walk(0, 100)).toBe(false);
    expect(walk(72, 50)).toBe(false);
    expect(walk(130, 3)).toBe(false);
    expect(walk(140, 3, 'talk')).toBe(false);
    expect(walk(200, 6)).toBe(false);
    expect(walk(231, 3, 'talk')).toBe(true);
    expect(walk(232, 3, 'talk', 'b')).toBe(false);
  });

  it('remembers wrong and missing checks after a shuffle without changing a different question', () => {
    const decide = createQuizMemory();
    const q = { key: 'one', type: 'multi' as const };
    const a = { label: 'A', selected: true };
    const b = { label: 'B', selected: false };
    const c = { label: 'C', selected: true };
    expect(decide({ ...q, rows: [a, b, c] })).toBeUndefined();
    decide({ ...q, rows: [{ ...a, mark: 'wrong' }, { ...b, mark: 'wrong' }, c], verdict: 'wrong' });
    expect(decide({ ...q, rows: [c, b, a] })).toBe(1);
    const rows = [c, { ...b, selected: true }, { ...a, selected: false }];
    expect(decide({ ...q, rows })).toBe('check');
    expect(decide({ ...q, key: 'two', rows })).toBeUndefined();
  });

  it('moves items one place at a time and never resubmits an order with a rejected position', () => {
    const memory = createQuizMemory();
    const order = ['A', 'B', 'C', 'D', 'E'];
    const goal = ['E', 'B', 'A', 'D', 'C'];
    const attempts = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const rows = order.map((label) => ({ label }));
      const q = { key: 'order', type: 'ordering' as const, rows };
      const move = memory(q);
      if (typeof move === 'number') {
        expect(move).toBeGreaterThan(0);
        order.splice(move - 1, 0, ...order.splice(move, 1));
      } else {
        if (order.join() === goal.join()) break;
        expect(attempts.has(order.join())).toBe(false);
        attempts.add(order.join());
        memory({
          ...q,
          rows: rows.map(({ label }, j) => ({ label, mark: goal[j] === label ? 'right' : 'wrong' })),
          verdict: 'wrong',
        });
      }
    }
    expect(order).toEqual(goal);
  });

  it('finds a turn beyond the twelfth control and opens only after the visible channel connects', () => {
    const straight = { index: 2, label: 'straight, north to south' };
    const last = { index: 17, label: 'straight, east to west' };
    const board = { gates: ['crew'], wheels: ['crew'], cells: [[straight], [last]] };
    expect(nextTile(board)).toBe(17);
    last.label = straight.label;
    expect(nextTile(board)).toBe('open');
    last.label = 'rock';
    expect(nextTile(board)).toBeUndefined();
  });
});

describe('explorer webpage', () => {
  function run(dir: string, finished: boolean) {
    mkdirSync(dir, { recursive: true });
    const report = {
      run: {
        island: 'anchorage',
        islandName: 'Cay',
        mode: 'accelerated',
        minutes: 6,
        seconds: 2,
        outcome: 'time ran out',
      },
      decision: { calls: 1, inputTokens: 500000, failures: 0 },
      tasks: [
        { id: 'a', title: '<Start>', done: finished, seconds: 0 },
        { id: 'b', title: 'Next', done: false, seconds: 0 },
        { id: 'c', title: 'Extra', done: true, optional: true },
      ],
      episodes: [],
      pageErrors: [],
    };
    writeFileSync(join(dir, 'report.json'), JSON.stringify(report));
    const row = { task: 'a', choice: 'go_to_marker', source: finished ? 'local' : 'model' };
    writeFileSync(join(dir, 'trail.jsonl'), JSON.stringify(row));
  }

  it('distinguishes attempts from tasks and includes short attempts even when time rounds to zero', async ({
    onTestFinished,
  }) => {
    const dir = mkdtempSync(join(tmpdir(), 'isles-report-'));
    onTestFinished(() => rmSync(dir, { recursive: true }));
    run(join(dir, 'one'), true);
    run(join(dir, 'two'), false);
    const html = readFileSync(await writeExplorerReport(dir), 'utf8');
    expect(html).toContain('1 of 2 distinct tasks');
    expect(html).toContain('1 started but unfinished');
    expect(html).toContain('2 not reached');
    expect(html).toContain('&lt;Start&gt;');
    expect(html).not.toContain('Extra');
    expect(html).toContain('4.20¢');
  });

  it('compares model moves only for matched studies and rejects missing attempts', async ({
    onTestFinished,
  }) => {
    const dir = mkdtempSync(join(tmpdir(), 'isles-report-'));
    onTestFinished(() => rmSync(dir, { recursive: true }));
    const before = join(dir, 'before');
    const after = join(dir, 'after');
    run(before, false);
    run(join(after, 'one'), true);
    const html = readFileSync(await writeExplorerReport(after, before), 'utf8');
    expect(html).toContain('Calls to follow a marker</dt><dd>1 <i>→</i> 0');
    run(join(after, 'two'), true);
    await expect(writeExplorerReport(after, before)).rejects.toThrow(/run counts/);
  });
});

describe('the trail', () => {
  it('steers toward the compass marker with the keys a player holds', () => {
    expect(steerKeys(0)).toEqual(['KeyW']);
    expect(steerKeys(-8)).toEqual(['KeyW']);
    expect(steerKeys(-30)).toEqual(['KeyW', 'KeyA']);
    expect(steerKeys(45)).toEqual(['KeyW', 'KeyD']);
    expect(steerKeys(80)).toEqual(['KeyD']);
    expect(steerKeys(-86, { edge: true })).toEqual(['KeyA']);
    expect(steerKeys(5, { run: true })).toEqual(['KeyW', 'ShiftLeft']);
    // No running through a sharp turn.
    expect(steerKeys(50, { run: true })).toEqual(['KeyW', 'KeyD']);
    expect(sideOf(3)).toBe('straight ahead');
    expect(sideOf(-20)).toBe('a little to the left');
    expect(sideOf(60)).toBe('well to the right');
    expect(sideOf(86, true)).toMatch(/off the right edge/);
  });

  const at = (t: number, more: Partial<Sample> = {}): Sample => ({
    t,
    x: 0,
    z: 0,
    free: true,
    moving: false,
    target: null,
    distance: null,
    ...more,
  });
  const kinds = (watch: ReturnType<typeof createStuckWatch>, samples: Sample[]) =>
    samples.map((s) =>
      watch
        .step(s)
        .map((c) => c.kind)
        .join(','),
    );

  it('flags a wall when the keys are held and the player goes nowhere', () => {
    const watch = createStuckWatch({ wallSeconds: 2 });
    const walking = [0, 1, 2, 3].map((t) => at(t, { moving: true, x: t * 2 }));
    expect(kinds(watch, walking)).toEqual(['', '', '', '']);
    // The last spot it got anywhere from was at 3 s, so two seconds of pushing is up at 5 s.
    const pushing = [4, 5, 6, 7].map((t) => at(t, { moving: true, x: 6.1 }));
    expect(kinds(watch, pushing)).toEqual(['', 'wall', 'wall', 'wall']);
    // Letting go ends it.
    expect(kinds(watch, [at(8, { x: 6.1 })])).toEqual(['']);
  });

  it('flags standing about, but not time spent in a talk or a card', () => {
    const watch = createStuckWatch({ idleSeconds: 5 });
    const talk = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((t) => at(t, { free: false }));
    expect(kinds(watch, talk).every((k) => k === '')).toBe(true);
    const idle = [9, 10, 11, 12, 13, 14, 15].map((t) => at(t));
    expect(kinds(watch, idle)).toEqual(['', '', '', '', '', 'stalled', 'stalled']);
    // Walking off clears it.
    expect(kinds(watch, [at(16, { x: 10 })])).toEqual(['']);
  });

  it('flags walking that gets no nearer to the compass target, and a new target starts over', () => {
    const watch = createStuckWatch({ idleSeconds: 4, awayMetres: 10, stallMetres: 0.1 });
    const nearer = [0, 1, 2].map((t) => at(t, { x: t * 3, target: 'Lyra', distance: 40 - t * 3 }));
    expect(kinds(watch, nearer)).toEqual(['', '', '']);
    const round = [3, 4, 5, 6, 7].map((t) => at(t, { x: t * 3, target: 'Lyra', distance: 35 }));
    expect(kinds(watch, round)).toEqual(['', '', '', 'off-course', 'off-course']);
    // Walking away from it: once it is 10 m farther off than it has been, the reason says so.
    watch.step(at(8, { x: 27, target: 'Lyra', distance: 38 }));
    watch.step(at(9, { x: 30, target: 'Lyra', distance: 41 }));
    const away = watch.step(at(10, { x: 33, target: 'Lyra', distance: 44 }));
    expect(away[0]).toMatchObject({ kind: 'off-course' });
    expect(away[0]!.why).toMatch(/44 m from Lyra, after being as near as 34 m/);
    expect(kinds(watch, [at(11, { x: 36, target: 'Agnes', distance: 80 })])).toEqual(['']);
  });

  it("starts the count over when the same name moves on (a circuit's next station)", () => {
    const watch = createStuckWatch({ idleSeconds: 3, stallMetres: 0.1 });
    const first = [0, 1, 2].map((t) => at(t, { x: t * 2, target: 'The Lever', distance: 8 - t * 3 }));
    expect(kinds(watch, first)).toEqual(['', '', '']);
    // The station's card (not free), then the next station under the same name, 12 m off.
    expect(kinds(watch, [at(3, { free: false, x: 4, target: null })])).toEqual(['']);
    const next = [4, 5, 6, 7].map((t) => at(t, { x: t * 2, target: 'The Lever', distance: 20 - t * 2 }));
    expect(kinds(watch, next)).toEqual(['', '', '', '']);
    // With no card between: the distance jumps, and that starts it over too.
    const jump = [8, 9, 10].map((t) => at(t, { x: t * 2, target: 'The Lever', distance: 30 - t }));
    expect(kinds(watch, jump)).toEqual(['', '', '']);
  });

  it('flags a move the model was unsure of, whatever has the screen', () => {
    const watch = createStuckWatch({ lowProbability: 0.5 });
    expect(watch.step(at(0, { free: false, probability: 0.41, choice: 'press_2' }))).toEqual([
      { kind: 'unsure', why: 'the best move (press_2) had a probability of only 0.41' },
    ]);
    expect(watch.step(at(1, { free: false, probability: 0.9, choice: 'press_1' }))).toEqual([]);
  });

  it('groups moments into episodes by kind, time and task', () => {
    const episodes = createEpisodes({ gap: 5 });
    const first = episodes.add(10, 'wall', 'pushed 2.5 s', { task: 'Q7.1' });
    expect(first).toMatchObject({ kind: 'wall', from: 10, until: 10, moments: 1, task: 'Q7.1' });
    expect(episodes.add(12, 'wall', 'pushed 4.5 s', { task: 'Q7.1' })).toBeNull();
    expect(first).toMatchObject({ until: 12, moments: 2, why: 'pushed 4.5 s' });
    // Another kind, a long gap and another task each start a new one.
    expect(episodes.add(13, 'unsure', 'p 0.3', { task: 'Q7.1' })).not.toBeNull();
    expect(episodes.add(30, 'wall', 'pushed 2.5 s', { task: 'Q7.1' })).not.toBeNull();
    expect(episodes.add(31, 'wall', 'pushed 3 s', { task: 'Q7.2' })).not.toBeNull();
    expect(episodes.list().map((e) => `${e.kind}@${e.from}`)).toEqual([
      'wall@10',
      'unsure@13',
      'wall@30',
      'wall@31',
    ]);
  });

  it('writes a summary with each task, each stuck episode and its still', () => {
    const text = summarize({
      run: {
        islandName: 'Tidewheel Caldera',
        seconds: 125,
        minutes: 10,
        decisions: 400,
        outcome: 'time ran out',
      },
      tasks: [
        {
          id: 'Q7.1',
          title: 'Programming the Sequencer',
          task: 'Hear the Bard’s tale',
          seconds: 95,
          done: true,
        },
        { id: 'Q7.2', title: 'The Four Gears', task: 'Learn the gears', seconds: 30, done: false },
      ],
      episodes: [
        {
          kind: 'wall',
          from: 42,
          until: 51,
          moments: 20,
          why: 'held the movement keys for 9.0 s and moved 0.2 m',
          task: 'Q7.1',
          target: 'Lyra',
          distance: 31.4,
          at: { x: 7860.2, z: 9081.7 },
          still: 'stills/00-wall.png',
        },
      ],
      decision: {
        medianMs: 240,
        p95Ms: 410,
        failures: 0,
        calls: 400,
        inputTokens: 120000,
        outputTokens: 1200,
      },
      answers: [
        { t: 80, question: 'What | is it?', picked: 'A saved run', probability: 0.62, result: 'right' },
      ],
    });
    expect(text).toContain('# First-time player run: Tidewheel Caldera');
    expect(text).toContain('| Q7.1 Programming the Sequencer: Hear the Bard’s tale | 1:35 | done | 1 |');
    expect(text).toContain('| Q7.2 The Four Gears: Learn the gears | 0:30 | not finished | 0 |');
    expect(text).toContain(
      'Model use: 400 calls, 120,000 input tokens and 1,200 output tokens (121,200 in all): about 300 input ' +
        'and 3 output tokens a call, and 58,176 tokens a minute of play.',
    );
    expect(text).toContain('### Walked into something (1, 9 s in all)');
    expect(text).toContain('**0:42** for 9 s: held the movement keys for 9.0 s and moved 0.2 m.');
    expect(text).toContain('compass on Lyra at 31 m, at x 7860, z 9082');
    expect(text).toContain('![wall at 0:42](stills/00-wall.png)');
    expect(text).toContain('| 1:20 | What / is it? | A saved run | 0.62 | right |');
  });
});
