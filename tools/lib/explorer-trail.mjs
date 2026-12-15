// The parts of tools/explorer.mjs that need no browser: turning a compass marker into held keys,
// noticing where the player has stopped getting anywhere, grouping those moments into episodes, and
// writing the run's summary. Times are seconds since the run began; distances are metres.

/** Where a marker `deg` degrees off the middle of the view is, in a player's words. */
export function sideOf(deg, edge = false) {
  const a = Math.abs(deg);
  const side = deg < 0 ? 'left' : 'right';
  if (edge || a >= 85) return `off the ${side} edge (behind you or far to the ${side})`;
  if (a <= 10) return 'straight ahead';
  if (a <= 35) return `a little to the ${side}`;
  return `well to the ${side}`;
}

/**
 * The keys to hold to walk toward a marker `deg` degrees off the middle of the view (negative: left).
 * Movement is relative to the camera, which swings round behind you as you walk: ahead is W, a marker
 * off to one side is W with A or D, and one past 70° is A or D alone (a turn on the spot).
 */
export function steerKeys(deg, { run = false, edge = false } = {}) {
  const a = Math.abs(deg);
  const side = deg < 0 ? 'KeyA' : 'KeyD';
  const keys = edge || a > 70 ? [side] : a > 10 ? ['KeyW', side] : ['KeyW'];
  if (run && keys.includes('KeyW') && a <= 35) keys.push('ShiftLeft');
  return keys;
}

/** Whether `keys` include a movement key. */
export const isMoving = (keys) =>
  keys.some((k) => k === 'KeyW' || k === 'KeyA' || k === 'KeyS' || k === 'KeyD');

/** A shared action word alone doesn't identify the control (for example, two levers). */
export function otherControl(label, prompt) {
  if (!prompt || !label) return false;
  const action = prompt.replace(/^E: /, '');
  const first = label.split(' ')[0];
  return action.startsWith(`${first} `) && !action.includes(label);
}

/** Routine moves in accelerated play. Leave answers, ambiguous prompts and detours to the model. */
export function acceleratedChoice(context, options, { hasLine, advanced, wanted, verdict, transition } = {}) {
  const ids = Object.keys(options);
  if (context === 'talk') return hasLine && !advanced ? 'next' : 'listen';
  if (context === 'scene') return options.skip ? 'skip' : 'watch';
  if (context === 'panel') {
    return ids.find((id) => {
      const label = options[id];
      if (/^(Esc Later|Skip for now Esc|E Stow it in the Logbook)$/.test(label)) return true;
      return verdict && /^E (Continue|Try again)$/.test(label);
    });
  }
  if (context === 'walk') {
    if (transition && options.wait) return 'wait';
    if (options.interact && (wanted || /^Press E: Unstuck:/.test(options.interact))) return 'interact';
    // A hint can be available on a long walk. Only a real detour needs a choice.
    if (options.hop || options.left || options.right || options.back || options.forward) return;
    if (options.ask_wingman && !options.go_to_marker) return;
    if (options.interact && !options.go_to_marker) return 'interact';
    if (options.run_to_marker) return 'run_to_marker';
    if (options.go_to_marker) return 'go_to_marker';
  }
}

/** Don't ask for the same blocked move again until we've moved, or tried the alternatives. */
export function createDetourMemory() {
  let origin;
  const tried = new Set();
  return {
    filter(o, options) {
      if (
        !origin ||
        origin.target !== o.compass?.label ||
        Math.hypot(o.x - origin.x, o.z - origin.z) >= 0.5
      ) {
        origin = { x: o.x, z: o.z, target: o.compass?.label };
        tried.clear();
      }
      const moves = Object.keys(options).filter((id) => id !== 'interact');
      if (moves.every((id) => tried.has(id))) tried.clear();
      for (const id of tried) delete options[id];
    },
    remember(id) {
      if (id !== 'interact') tried.add(id);
    },
  };
}

/** Hints change the panel text after a miss. A single-answer question is still the same
 * question, even if the buttons are shuffled or a hint is added. */
export function answerKey(label) {
  return label.replace(/^\d+\s+/, '');
}

export function questionKey(task, title, labels) {
  return JSON.stringify([task, title, labels.map(answerKey).sort()]);
}

/** A new instruction or marker gives a familiar prompt a new meaning. */
export function promptKey(o, task) {
  return `${task?.id}|${task?.detail}|${o.compass?.label}|${o.prompt}|${o.readout ?? ''}`;
}

/**
 * Watches the samples of a run for the signs of a player who is lost. `step(sample)` returns the
 * conditions that hold now, each `{ kind, why }`:
 * - `wall`: movement keys held for `wallSeconds` with under `wallMetres` covered.
 * - `stalled`: free to walk, and within `stallMetres` of one spot for `idleSeconds`.
 * - `off-course`: free to walk with a compass target, and no nearer to it than the nearest so far for
 *   `idleSeconds`, or `awayMetres` farther off than that. A talk or a card, or a jump in the distance,
 *   starts the count over (a circuit keeps one name on the compass as its target moves on).
 * - `unsure`: the model's chosen move had a probability under `lowProbability`.
 * A sample is `{ t, x, z, free, moving, target, distance, probability, choice }`: `free` is false
 * while a talk, a card or a cut scene has the screen (that time doesn't count against the player),
 * `target` is the compass's label and `distance` its metres (null without one).
 */
export function createStuckWatch({
  idleSeconds = 20,
  wallSeconds = 2.5,
  wallMetres = 0.5,
  stallMetres = 3,
  awayMetres = 15,
  lowProbability = 0.45,
} = {}) {
  let last = null;
  /** Free seconds near the anchor spot. */
  let anchor = null;
  let anchored = 0;
  /** Where the current push began, and how long it has gone on. */
  let push = null;
  let target = null;
  let best = Infinity;
  /** Free seconds since the target was last the nearest it has been. */
  let sinceBest = 0;
  /** The target's distance at the last free sample. */
  let seenAt = null;

  return {
    step(s) {
      const dt = last ? Math.max(0, Math.min(2, s.t - last.t)) : 0;
      last = s;
      const out = [];
      if (s.probability !== null && s.probability !== undefined && s.probability < lowProbability)
        out.push({
          kind: 'unsure',
          why: `the best move (${s.choice}) had a probability of only ${s.probability.toFixed(2)}`,
        });
      if (!s.free) {
        // A talk or a card: nothing here is the player's doing, and the walk starts over after it.
        push = null;
        anchor = null;
        anchored = 0;
        // What the compass points at may be somewhere else afterwards, under the same name (the
        // next station of a circuit): how near it has been starts over.
        best = Infinity;
        sinceBest = 0;
        return out;
      }

      if (s.moving) {
        if (!push) push = { t: s.t, x: s.x, z: s.z };
        const far = Math.hypot(s.x - push.x, s.z - push.z);
        if (far >= wallMetres) push = { t: s.t, x: s.x, z: s.z };
        else if (s.t - push.t >= wallSeconds)
          out.push({
            kind: 'wall',
            why: `held the movement keys for ${(s.t - push.t).toFixed(1)} s and moved ${far.toFixed(1)} m`,
          });
      } else push = null;

      if (!anchor || Math.hypot(s.x - anchor.x, s.z - anchor.z) > stallMetres) {
        anchor = { x: s.x, z: s.z };
        anchored = 0;
      } else anchored += dt;
      if (anchored >= idleSeconds)
        out.push({
          kind: 'stalled',
          why: `stayed within ${stallMetres} m of one spot for ${Math.round(anchored)} s`,
        });

      // A new target, or the same name suddenly farther off than a run could take the player (5 m/s).
      const jumped = typeof s.distance === 'number' && seenAt !== null && s.distance - seenAt > 3 + 5 * dt;
      if (s.target !== target || jumped) {
        target = s.target;
        best = Infinity;
        sinceBest = 0;
      }
      seenAt = typeof s.distance === 'number' ? s.distance : null;
      if (target !== null && typeof s.distance === 'number') {
        if (s.distance < best - 1) {
          best = s.distance;
          sinceBest = 0;
        } else sinceBest += dt;
        if (s.distance - best >= awayMetres)
          out.push({
            kind: 'off-course',
            why: `${Math.round(s.distance)} m from ${target}, after being as near as ${Math.round(best)} m`,
          });
        else if (sinceBest >= idleSeconds)
          out.push({
            kind: 'off-course',
            why: `no nearer to ${target} (${Math.round(s.distance)} m) for ${Math.round(sinceBest)} s`,
          });
      }
      return out;
    },
  };
}

/**
 * Groups moments into episodes: `add(t, kind, why, context)` extends the open episode of that kind if
 * its last moment was under `gap` seconds ago, or starts one. It returns the episode when it is new
 * (the caller takes its still then), else null. `list()` is every episode, oldest first.
 */
export function createEpisodes({ gap = 6 } = {}) {
  const all = [];
  const open = new Map();
  return {
    add(t, kind, why, context = {}) {
      const e = open.get(kind);
      if (e && t - e.until <= gap && e.task === (context.task ?? null)) {
        e.until = t;
        e.moments++;
        e.why = why;
        return null;
      }
      const fresh = { kind, from: t, until: t, moments: 1, why, task: context.task ?? null, ...context };
      open.set(kind, fresh);
      all.push(fresh);
      return fresh;
    },
    list: () => all,
  };
}

export const KIND_TITLE = {
  wall: 'Walked into something',
  stalled: 'Stood in one place',
  'off-course': 'Walked without getting nearer',
  unsure: 'Unsure what to do',
  'wrong-answer': 'Answered wrong',
  'panel-loop': 'Went round in a panel',
  repeat: 'Went back to something already done',
  'button-off-screen': 'A button was outside the view',
  'left-the-island': 'Boarded the ship',
  'game-unstuck': 'The game offered its Unstuck hop',
  error: 'Tool or page error',
};

export const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

/** The run's summary as Markdown, from its report (see tools/explorer.mjs for the report's shape). */
export function summarize(report) {
  const lines = [];
  const { run, tasks, episodes, decision } = report;
  const required = tasks.filter((task) => !task.optional);
  const fast = run.mode === 'accelerated' || run.mode === 'completion';
  lines.push(
    `# ${run.mode === 'completion' ? 'Completion' : fast ? 'Accelerated' : 'First-time player'} run: ${run.islandName}`,
    '',
  );
  lines.push(
    `Mode: ${run.mode ?? 'human'}. A run of ${clock(run.seconds)} (of ${run.minutes} min allowed). ` +
      `${run.decisions} model decisions, ${run.localMoves ?? 0} local moves. ` +
      (decision.medianMs === null
        ? ''
        : `${decision.medianMs} ms median for an answer (${decision.p95Ms} ms at the 95th percentile), `) +
      `${decision.failures} failed calls.`,
    '',
    ...(fast
      ? ['Routine moves and dialogue advance automatically. These times do not measure learner pace.', '']
      : []),
    ...(run.mode === 'completion'
      ? [
          `Assisted play: ${run.helpCount} Wingman requests. The explorer uses visible feedback and local puzzle planning. It stops after ${run.stallSeconds} seconds without progress.`,
          '',
        ]
      : []),
    `Outcome: ${run.outcome}. Required tasks done: ${required.filter((t) => t.done).length} of ${required.length}.`,
    '',
  );
  if (decision.calls && decision.inputTokens != null) lines.push(tokenLine(run, decision), '');
  lines.push(
    '## Time on each task',
    '',
    '| Task | Time | Result | Stuck episodes |',
    '| --- | --- | --- | --- |',
  );
  for (const t of tasks) {
    const n = episodes.filter((e) => e.task === t.id).length;
    lines.push(
      `| ${t.id} ${t.title}: ${t.task} | ${clock(t.seconds)} | ${t.done ? 'done' : t.seconds ? 'not finished' : 'not reached'} | ${n} |`,
    );
  }
  lines.push('');

  const kinds = [...new Set(episodes.map((e) => e.kind))];
  lines.push('## Where it got stuck', '');
  if (!episodes.length) lines.push('No stuck moments were recorded.', '');
  for (const kind of kinds) {
    const list = episodes.filter((e) => e.kind === kind);
    const total = list.reduce((s, e) => s + (e.until - e.from), 0);
    lines.push(`### ${KIND_TITLE[kind] ?? kind} (${list.length}, ${Math.round(total)} s in all)`, '');
    for (const e of list) {
      const where = [
        e.task ? `task ${e.task}` : null,
        e.target
          ? `compass on ${e.target}${e.distance != null ? ` at ${Math.round(e.distance)} m` : ''}`
          : null,
        e.at ? `at x ${e.at.x.toFixed(0)}, z ${e.at.z.toFixed(0)}` : null,
      ]
        .filter(Boolean)
        .join(', ');
      const span = e.until - e.from >= 1 ? ` for ${Math.round(e.until - e.from)} s` : '';
      lines.push(`- **${clock(e.from)}**${span}: ${e.why}.${where ? ` Where: ${where}.` : ''}`);
      if (e.seen) lines.push(`  - On screen: ${e.seen}`);
      if (e.still) lines.push(`  - Still: ![${kind} at ${clock(e.from)}](${e.still})`);
    }
    lines.push('');
  }
  if (report.answers?.length) {
    lines.push(
      '## Questions it answered',
      '',
      '| Time | Question | Picked | Probability | Result |',
      '| --- | --- | --- | --- | --- |',
    );
    for (const a of report.answers)
      lines.push(
        `| ${clock(a.t)} | ${cell(a.question)} | ${cell(a.picked)} | ${a.probability?.toFixed(2) ?? 'local'} | ${a.result} |`,
      );
    lines.push('');
  }
  lines.push(
    '## How to read this',
    '',
    'The model sees text only: the tracker, the compass, the prompt, open panels and their buttons, the ' +
      'lines it was shown, and what is near. It cannot see the picture, so a place where it walked into a ' +
      'wall may be obvious to a person looking at the screen; check the still. A picture question ' +
      '("Find it on the screen") is answered from the labels of its targets.',
    '',
  );
  return lines.join('\n');
}

/** The model's use over the run: calls, the tokens the service counted, and the rates they come to. */
function tokenLine(run, d) {
  const total = d.inputTokens + d.outputTokens;
  const answered = d.calls - d.failures;
  const n = (v) => Math.round(v).toLocaleString('en-US');
  const perMinute = run.seconds > 0 ? (total / run.seconds) * 60 : 0;
  return (
    `Model use: ${n(d.calls)} calls, ${n(d.inputTokens)} input tokens and ${n(d.outputTokens)} output tokens ` +
    `(${n(total)} in all): ` +
    (answered > 0
      ? `about ${n(d.inputTokens / answered)} input and ${n(d.outputTokens / answered)} output tokens a call, and `
      : '') +
    `${n(perMinute)} tokens a minute of play.`
  );
}

const cell = (s) => String(s).replace(/\|/g, '/').replace(/\s+/g, ' ').slice(0, 110);
