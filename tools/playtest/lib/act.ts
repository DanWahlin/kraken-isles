/**
 * What a player does with their hands (docs/specs/PLAYTESTS.md §6.3): walk up to someone and talk,
 * stand at a thing and press E, play a circuit's stations, arrive at an island, pick up what lies
 * about, and walk up the gangway. A shortcut only brings the player to where a step starts (a
 * teleport to a spot beside the thing); the step itself is played through the real input and UI.
 * Ids come from the course model, the compass or the game's hooks, never from here.
 */
import type { CourseModel, IslandModel } from './course-model';
import type { Driver } from './drive';
import type { Game, LearnState, Target } from './game';
import { berthOf, sail } from './helm';
import { approach, walk, type WalkProbe } from './walker';

const TAU = Math.PI * 2;
const SIDES = [0, 1, -1, 2, -2, 3, -3, 4];

/** Nothing on screen asks for an answer, and no scene plays. */
export const quiet = (s: LearnState) =>
  !s.dialogue &&
  !s.welcome &&
  !s.scripting &&
  !s.quiz &&
  !s.reveal &&
  !s.banner &&
  !s.forkForm &&
  !s.setupForm;

const fail = (g: Game, island: string, msg: string) => g.report.fail(island, msg);

/** A talk has begun: a conversation, a quiz or a form, or the NPC's bark in the subtitle. */
const began_ = (name: string) =>
  `window.__dev.state().dialogue || !!window.__dev.learn.getState().quiz || !!window.__dev.learn.getState().forkForm || document.querySelector('.hud-subtitle.show .hud-speaker')?.textContent === ${JSON.stringify(name)}`;

/**
 * Walks up to an NPC and presses E: from their front first, then round them, at talking reach. Fails
 * (and starts the talk through the hook, so the run goes on) when no side gives its prompt.
 */
export async function talk(g: Game, island: string, id: string): Promise<boolean> {
  const busy =
    'window.__dev.state().dialogue || window.__dev.state().welcome || window.__dev.state().scripting || window.__dev.state().talking';
  if (!(await g.waitFor(`!(${busy})`, 30_000))) fail(g, island, `still talking before ${id}`);
  const n = (await g.cast()).find((c) => c.id === id);
  if (!n) {
    fail(g, island, `no NPC ${id} in the cast`);
    return false;
  }
  // Those placed at their own height (on a deck, in a hammock) aren't on the ground.
  if (!n.keepY && Math.abs(n.y - n.ground) > 0.15)
    fail(g, island, `${id} stands ${(n.y - n.ground).toFixed(2)} m off the ground`);
  const first = n.name.split(' ')[0]!;
  const short = n.name.split(' ').at(-2) ?? first;
  const named = (prompt: string) =>
    prompt.includes('Talk to') && (prompt.includes(first) || prompt.includes(short));
  let ok = false;
  if (g.real) {
    if ((await g.state()).mode === 'sail') await ashore(g, island);
    ok = await approach(g, island, n.name, n, (p) => named(p.prompt) && Math.abs(p.y - n.y) < 1.5);
    g.act('talk', { id, ok });
    if (ok) await g.tap('KeyE');
    else fail(g, island, `walked to ${id} but got no talk prompt`);
    const began = await g.waitFor(began_(n.name), 4000);
    if (ok && !began) fail(g, island, `E at ${id} didn't start a conversation`);
    return ok && began;
  }
  for (const reach of [2.0, 2.8]) {
    for (const k of SIDES) {
      const a = n.h + (k * Math.PI) / 4;
      await g.teleport(n.x + Math.sin(a) * reach, n.z + Math.cos(a) * reach, a + Math.PI, n.y + 0.3);
      await g.wait(250);
      const at = await g.state();
      const prompt = await g.prompt();
      if (
        Math.abs(at.y - n.y) < 1 &&
        prompt.includes('Talk to') &&
        (prompt.includes(first) || prompt.includes(short))
      ) {
        // A spot off a raised floor (beyond the lighthouse gallery's rail) has the prompt only while
        // you fall past it: stay there only if you're still standing at their height.
        await g.wait(400);
        if (Math.abs((await g.state()).y - n.y) >= 1) continue;
        ok = true;
        break;
      }
    }
    if (ok) break;
  }
  g.act('talk', { id, ok });
  await g.look(n.h + Math.PI + 0.35, 0.16);
  await g.wait(500);
  if (ok) await g.tap('KeyE');
  else {
    fail(g, island, `can't get a talk prompt at ${id} from any side`);
    await g.D(`d.talk(${JSON.stringify(id)})`);
  }
  const started = await g.waitFor(began_(n.name), 4000);
  if (!started) {
    const s = await g.state();
    fail(
      g,
      island,
      `E at ${id} didn't start a conversation (you at y ${s.y.toFixed(1)}, ${id} at ${n.y.toFixed(1)}; focus ${s.focus ?? 'none'})`,
    );
    await g.D(`d.talk(${JSON.stringify(id)})`);
  }
  return ok && started;
}

/**
 * Stands beside a target and faces it until the game focuses it (its prompt shows), then presses E.
 * Tries round it at two reaches inside its radius, with the floor under the spot first and then the
 * floor under the thing. Returns false (and fails) when no spot focuses it.
 */
export async function use(
  g: Game,
  island: string,
  t: Target,
  opts: { key?: string; quiet?: boolean } = {},
): Promise<boolean> {
  if (g.real) {
    if ((await g.state()).mode === 'sail') await ashore(g, island);
    const ok = await approach(g, island, t.id, t, (p: WalkProbe) => p.focus === t.id);
    if (ok) {
      g.act('use', { id: t.id, key: opts.key ?? 'KeyE' });
      await g.tap(opts.key ?? 'KeyE');
    } else if (!opts.quiet) fail(g, island, `walked to ${t.id} but it never took the focus`);
    return ok;
  }
  const reaches = [Math.min(1.1, t.radius * 0.5), Math.min(1.8, t.radius * 0.8)];
  for (const y of [undefined, t.y + 0.3]) {
    for (const r of reaches) {
      for (const k of SIDES) {
        const a = (k * Math.PI) / 4;
        const heading = (a + Math.PI) % TAU;
        await g.teleport(t.x + Math.sin(a) * r, t.z + Math.cos(a) * r, heading, y);
        await g.look(heading, 0.25);
        await g.wait(300);
        const s = await g.state();
        if (s.focus !== t.id) continue;
        g.act('use', { id: t.id, key: opts.key ?? 'KeyE' });
        await g.tap(opts.key ?? 'KeyE');
        return true;
      }
    }
  }
  if (!opts.quiet) fail(g, island, `no spot beside ${t.id} focuses it`);
  return false;
}

/** The live targets for some interaction ids (a `*` ends a prefix), switched-on ones first. */
export async function targetsFor(g: Game, ids: readonly string[]): Promise<Target[]> {
  const list = await g.targets(ids);
  return [...list].sort((a, b) => Number(b.on) - Number(a.on));
}

/** The puzzle's runtime id: its file's id, its name, or its name with dots (the game's own ids). */
export async function puzzleId(g: Game, ref: { id: string; name: string }): Promise<string | null> {
  const live = (await g.D<{ id: string }[]>('d.puzzles()')).map((p) => p.id);
  return [ref.id, ref.name, ref.name.replace(/-/g, '.')].find((id) => live.includes(id)) ?? null;
}

type Station = { id: string; at: string; kind: string };
type Spot = { id: string; x: number; y: number; z: number; on: boolean };

/**
 * Plays a circuit's lap: walks to the station that waits, presses E, and answers its card (the
 * driver matches it to the course model's station), until the lap has no station left; then drives
 * until its quest has left the lap's step and nothing is on screen (the island's loop does the rest).
 */
export async function circuit(
  g: Game,
  d: Driver,
  island: string,
  puzzle: string,
  quest: string,
  step: string,
): Promise<void> {
  d.circuit = puzzle;
  for (let guard = 0; guard < 40; guard++) {
    const st = await g.puzzle<Station>(puzzle, 'station');
    if (!st) break;
    d.station = st.at;
    let spot: Spot | null = null;
    for (let w = 0; w < 30 && !spot; w++) {
      spot =
        ((await g.puzzle<Spot[]>(puzzle, 'spots')) ?? []).find((x) => x.id.endsWith(`:${st.at}`) && x.on) ??
        null;
      if (!spot) {
        if ((await g.learnState()).dialogue) await g.tap('KeyE');
        await g.wait(400);
      }
    }
    if (!spot) {
      fail(g, island, `${puzzle} ${st.at}: no usable station`);
      break;
    }
    if (g.real) {
      const at = spot;
      await approach(g, island, `${puzzle} ${st.at}`, at, (p) => p.focus === at.id, {
        busy: async () => void (await d.settle(`${puzzle} ${st.at} on the way`)),
      });
    } else await g.teleport(spot.x, spot.z, undefined, spot.y + 0.3);
    if (!(await g.waitFor(`!!document.querySelector('.hud-prompt.show')`, 8000)))
      fail(g, island, `${puzzle} ${st.at}: no prompt at the station`);
    g.act('station', { puzzle, at: st.at, kind: st.kind });
    await g.tap('KeyE');
    await g.wait(600);
    // A station can take several picks in a row (a sounding's planks, a petition's tiles), so only a
    // card that keeps asking for this long is stuck.
    for (let k = 0; k < 200 && (await g.puzzle<boolean>(puzzle, 'open')); k++) {
      await d.run(`${puzzle} ${st.at}`, () => true, 30_000);
      await g.wait(300);
    }
  }
  await d.run(`${puzzle} close`, (s) => s.quests[quest] !== step && quiet(s), 90_000);
  d.circuit = null;
  d.station = null;
}

/**
 * Arrives at an island as a player who finished the islands before it: their quests done, the
 * chart's travel to its quay, the arrival flight (held at a few moments for shots), and the welcome.
 */
export async function arrive(
  g: Game,
  model: CourseModel,
  isle: IslandModel,
  d: Driver,
  opts: { fixture?: boolean } = {},
): Promise<void> {
  const before = model.islands.slice(0, model.islands.indexOf(isle));
  // A continuous run earns every seal. L2 sails here; L1 travels only to an unlocked quay.
  const prior = opts.fixture === false ? [] : before.flatMap((i) => i.quests.map((q) => q.id));
  if (opts.fixture === false && g.real && (await g.island()) !== isle.id) {
    fail(g, isle.id, `the journey isn't at ${isle.id} (it's at ${await g.island()})`);
    return;
  }
  // L2 starts a later island from a fixture (its islands before done, the travel there), as L3's saves
  // will: the island itself is then played with real input only.
  if (prior.length) {
    if (g.real) g.report.trace('fixture', { done: prior.length, to: isle.id });
    else g.shortcut('quests before the island');
    // Their seals too: a route voyage opens an island with the seal of the one before.
    const seals = before.flatMap((i) => (i.seal ? [i.seal] : []));
    await g.js(`(${JSON.stringify(seals)}).forEach((s) => window.__dev.learn?.progress.add('seals', s))`);
    await g.D(`(${JSON.stringify(prior)}).forEach((id) => d.quest(id, 'done'))`);
  }
  await g.wait(800);
  if ((await g.island()) !== isle.id) {
    const quay = await g.js<{ x: number; z: number; heading: number } | null>(
      `window.__dev.session().islandQuay(${JSON.stringify(isle.id)})`,
    );
    if (!quay) {
      fail(g, isle.id, `${isle.id} isn't open after the islands before it`);
      return;
    }
    g.act('travel', { to: isle.id });
    if (g.real) g.report.trace('fixture', { travel: isle.id });
    else g.shortcut('travel');
    await g.js(`window.__dev.session().travel(${quay.x}, ${quay.z}, ${quay.heading})`);
    if (!(await g.waitFor(`window.__dev.session().island === ${JSON.stringify(isle.id)}`, 120_000)))
      fail(g, isle.id, `travel never reached ${isle.id}`);
    await g.wait(2500);
  }
  if (!(await g.waitFor('window.__dev.settled?.().ok !== false', 120_000)))
    g.report.note(`${isle.id}: the world hadn't settled 120 s after arriving`);
  await flight(g);
  // The first island is built with the world; a later one's people come with its stream.
  if (!(await g.waitFor(`window.__dev.session().debug.cast(${before.length === 0}).length > 0`, 90_000)))
    fail(g, isle.id, `${isle.id}'s cast never came`);
  await g.waitFor('window.__dev.state().dialogue', 8000);
  await g.shot('welcome');
  await d.run('welcome', (s) => !s.dialogue && !s.welcome, 90_000);
}

/**
 * The arrival flight: L1 holds it at a few moments for shots, then skips it; L2 watches it to the
 * end as a first-timer does, with a shot every few seconds.
 */
export async function flight(g: Game): Promise<void> {
  const phase = () => g.D<string | null>('d.arrival()?.phase ?? null');
  if (g.real) {
    for (let i = 0; i < 80 && (await phase()) === 'flying'; i++) {
      if (i % 12 === 3) await g.shot(`arrival-${i}`);
      await g.wait(500);
    }
    return;
  }
  for (const t of [1.5, 8, 13, 18, 23]) {
    await g.D(`d.holdArrival(${t})`);
    await g.wait(900);
    if ((await phase()) !== 'flying') break;
    await g.shot(`arrival-${t}`);
  }
  await g.D('d.holdArrival(null)');
  if ((await phase()) === 'flying') await g.D('d.skipArrival()');
}

/** Opens the island's chests (walked up to, E), reads its bottles, and picks up its starfish. */
export async function collect(g: Game, model: CourseModel, isle: IslandModel, d: Driver): Promise<void> {
  const ours = model.chests.filter((c) => c.chapter === isle.chapter);
  const chestIds = new Set(ours.filter((c) => c.kind === 'chest').map((c) => c.id));
  const bottleIds = new Set(ours.filter((c) => c.kind === 'bottle').map((c) => c.id));
  if (g.real) return collectOnFoot(g, isle, d, chestIds, bottleIds);
  type Chest = { id: string; x: number; z: number; h: number; opened: boolean };
  const chests = (await g.D<Chest[]>('d.chests()')).filter((c) => chestIds.has(c.id));
  for (const c of chests) {
    if (await g.js<boolean>(`window.__dev.learn.isChestOpen(${JSON.stringify(c.id)})`)) continue;
    let opened = false;
    for (const a of [c.h, c.h + Math.PI / 2, c.h - Math.PI / 2, c.h + Math.PI]) {
      await g.teleport(c.x + Math.sin(a) * 1.5, c.z + Math.cos(a) * 1.5, a + Math.PI);
      await g.wait(450);
      if (!(await g.prompt()).toLowerCase().includes('chest')) continue;
      g.act('chest', { id: c.id });
      await g.tap('KeyE');
      if (!(await g.waitFor('!!window.__dev.learn.getState().reveal', 8000)))
        fail(g, isle.id, `chest ${c.id}: E didn't open it`);
      await d.run(`chest ${c.id}`, quiet, 30_000);
      opened = true;
      break;
    }
    if (!opened) fail(g, isle.id, `chest ${c.id}: no prompt beside it from any side`);
  }
  for (const id of chestIds)
    if (!(await g.js<boolean>(`window.__dev.learn.isChestOpen(${JSON.stringify(id)})`)))
      g.report.note(`chest ${id} is still shut (a step gives it later, or it's elsewhere)`);

  type Bottle = { id: string; x: number; z: number; read: boolean };
  const bottles = (await g.D<Bottle[]>('d.bottles()')).filter((b) => bottleIds.has(b.id));
  for (const b of bottles) {
    if (b.read) continue;
    let read = false;
    for (const a of SIDES.slice(0, 4).map((k) => (k * Math.PI) / 2)) {
      await g.teleport(b.x + Math.sin(a) * 1.2, b.z + Math.cos(a) * 1.2, a + Math.PI);
      await g.wait(450);
      if (!(await g.prompt()).toLowerCase().includes('bottle')) continue;
      g.act('bottle', { id: b.id });
      await g.tap('KeyE');
      if (!(await g.waitFor('!!window.__dev.learn.getState().reveal', 6000)))
        fail(g, isle.id, `bottle ${b.id}: E didn't open its message`);
      await d.run(`bottle ${b.id}`, quiet, 30_000);
      read = true;
      break;
    }
    if (!read) fail(g, isle.id, `bottle ${b.id}: no prompt beside it`);
  }

  type Star = { id: string; island: string; x: number; y: number; z: number };
  const stars = (await g.D<Star[]>('d.starfish()')).filter((s) => s.island === isle.id);
  const found = () => g.js<string[]>('[...window.__dev.learn.progress.data.starfish]');
  for (const sf of stars) {
    if ((await found()).includes(sf.id)) continue;
    let got = false;
    for (const a of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
      await g.teleport(sf.x + Math.sin(a) * 3, sf.z + Math.cos(a) * 3, a + Math.PI, sf.y);
      await g.wait(400);
      for (let k = 0; k < 14 && !got; k++) {
        await g.hold(['KeyW'], 120);
        got = (await found()).includes(sf.id);
      }
      if (got) break;
    }
    g.act('starfish', { id: sf.id, got });
    if (!got) fail(g, isle.id, `starfish ${sf.id}: walking onto it didn't pick it up`);
    await d.settle(`starfish ${sf.id}`, 15_000);
  }
}

/** L2's collecting: walks up to each chest and bottle until its prompt shows (E), and onto each starfish. */
async function collectOnFoot(
  g: Game,
  isle: IslandModel,
  d: Driver,
  chestIds: ReadonlySet<string>,
  bottleIds: ReadonlySet<string>,
): Promise<void> {
  const busy = async () => void (await d.settle('collecting'));
  const open = (id: string) => g.js<boolean>(`window.__dev.learn.isChestOpen(${JSON.stringify(id)})`);
  const things = [
    ...[...chestIds].map((id) => ({ id, kind: 'chest' })),
    ...[...bottleIds].map((id) => ({ id, kind: 'bottle' })),
  ];
  for (const t of things) {
    if (await open(t.id)) continue;
    const [it] = await g.targets([`${t.kind}:${t.id}`]);
    if (!it) {
      g.report.note(`${t.kind} ${t.id} isn't here (a step gives it later, or it's elsewhere)`);
      continue;
    }
    const ok = await approach(g, isle.id, `${t.kind} ${t.id}`, it, (p) => p.focus === it.id, { busy });
    if (!ok) {
      fail(g, isle.id, `${t.kind} ${t.id}: walked there, no prompt`);
      continue;
    }
    g.act(t.kind, { id: t.id });
    await g.tap('KeyE');
    if (!(await g.waitFor('!!window.__dev.learn.getState().reveal', 8000)))
      fail(g, isle.id, `${t.kind} ${t.id}: E didn't open it`);
    await d.run(`${t.kind} ${t.id}`, quiet, 30_000);
  }
  type Star = { id: string; island: string; x: number; y: number; z: number };
  const stars = (await g.D<Star[]>('d.starfish()')).filter((s) => s.island === isle.id);
  const found = () => g.js<string[]>('[...window.__dev.learn.progress.data.starfish]');
  for (const sf of stars) {
    if ((await found()).includes(sf.id)) continue;
    await walk(g, isle.id, { label: `starfish ${sf.id}`, to: sf, within: 0.3, busy });
    let got = false;
    for (let k = 0; k < 20 && !got; k++) {
      got = (await found()).includes(sf.id);
      if (!got) await g.wait(200);
    }
    g.act('starfish', { id: sf.id, got });
    if (!got) fail(g, isle.id, `starfish ${sf.id}: walking onto it didn't pick it up`);
    await d.settle(`starfish ${sf.id}`, 15_000);
  }
}

/**
 * Takes the captain back ashore when they're aboard (a christening sails off): L1 by the chart's
 * travel to the island's quay, L2 by sailing back to its berth and docking.
 */
export async function ashore(g: Game, island: string, d?: Driver): Promise<boolean> {
  if ((await g.js<string>('window.__dev.session().mode')) === 'walk') return true;
  if (g.real) {
    const b = await berthOf(g, island);
    const ok = await sail(g, island, {
      label: `${island}'s berth`,
      to: b,
      busy: d ? async () => void (await d.settle('at sea')) : undefined,
    });
    if (!ok || (await g.island()) !== island) fail(g, island, `sailing back didn't put the captain ashore`);
    await g.waitFor('!window.__dev.state().dialogue', 30_000);
    return ok;
  }
  const quay = await g.js<{ x: number; z: number; heading: number } | null>(
    `window.__dev.session().islandQuay(${JSON.stringify(island)})`,
  );
  if (!quay) {
    fail(g, island, `no quay to go back ashore to`);
    return false;
  }
  g.act('ashore', {});
  await g.js(`window.__dev.session().travel(${quay.x}, ${quay.z}, ${quay.heading})`);
  const ok = await g.waitFor(`window.__dev.session().mode === 'walk'`, 60_000);
  if (!ok) fail(g, island, `travel to the quay didn't put the captain ashore`);
  await g.waitFor('!window.__dev.state().dialogue', 30_000);
  return ok;
}

/** Walks up the gangway (from just before its foot, W held) until the captain takes the helm. */
export async function board(g: Game, island: string): Promise<boolean> {
  if ((await g.js<string>('window.__dev.session().mode')) === 'sail') return true;
  type Plank = { down: boolean; foot: { x: number; z: number }; top: { x: number; z: number } };
  // A Seal's cues (the celebration, the lighting) play out before the script sets the quest that
  // lowers the gangway.
  await g.waitFor(
    '!window.__dev.state().dialogue && !window.__dev.state().scripting && window.__dev.session().debug.gangway().down',
    20_000,
  );
  const p = await g.D<Plank>('d.gangway()');
  if (!p.down) {
    fail(g, island, 'the gangway is still up');
    return false;
  }
  if (g.real) {
    // The compass is on the ship: follow it to the gangway's prompt, and E.
    const ok = await walk(g, island, {
      label: 'the gangway',
      to: 'compass',
      until: (q) => q.mode === 'sail' || /Board/.test(q.prompt),
    });
    if (ok && (await g.js<string>('window.__dev.session().mode')) !== 'sail') {
      g.act('board', {});
      await g.tap('KeyE');
    }
    const aboard = await g.waitFor(`window.__dev.state()?.mode === 'sail'`, 15_000);
    if (!aboard) fail(g, island, 'walking to the gangway and E did not board');
    return aboard;
  }
  const yaw = Math.atan2(p.top.x - p.foot.x, p.top.z - p.foot.z);
  await g.teleport(p.foot.x - Math.sin(yaw) * 0.8, p.foot.z - Math.cos(yaw) * 0.8, yaw);
  await g.look(yaw, 0.2);
  await g.wait(500);
  g.act('board', {});
  await g.hold(['KeyW'], 2600);
  const ok = await g.waitFor(`window.__dev.state()?.mode === 'sail'`, 8000);
  if (!ok) fail(g, island, 'walking up the gangway did not board');
  return ok;
}
