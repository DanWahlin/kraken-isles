/**
 * The walker (docs/specs/PLAYTESTS.md §6.4): in L2 the captain gets about the way a player does. It
 * reads where the route goes next (the compass's gold marker, or the same walking routes to any spot),
 * turns the camera there with the mouse, and holds W (Shift on a long leg), in the real walker and
 * collisions. When it stops getting nearer it side-steps, then pushes until the game offers Unstuck and
 * takes it (or takes it from the pause menu), and reports the place. In L1 the same calls teleport.
 */
import type { Game } from './game';

export interface Spot {
  x: number;
  y: number;
  z: number;
}

/** What the walker reads each tick (probes only). */
export interface WalkProbe {
  x: number;
  y: number;
  z: number;
  mode: string;
  focus: string | null;
  /** A talk, a scene, a card or a quiz has the screen. */
  busy: boolean;
  yaw: number;
  /** Where to head now and how far it is along the route; null when the compass shows nothing. */
  /** The next waypoint and the route's length; `y` is the waypoint's height (a level away: a ride). */
  leg: { x: number; y: number; z: number; length: number } | null;
  /** The height of where it's going (a deck, a gallery, a bluff), or null. */
  ty: number | null;
  prompt: string;
}

/** A prompt that takes you up or down (a lift, the lighthouse's stair). */
const RIDE = /Ride the|Climb|Go back down|Go down/;

export interface WalkOptions {
  /** What it's walking to (the report's name for it). */
  label: string;
  /** A spot, by the walking routes; or `compass`, the gold marker's route. */
  to: Spot | 'compass';
  /** Arrived when this holds (a focus, a prompt). Without it, arrived within `within` metres. */
  until?: (p: WalkProbe) => boolean | Promise<boolean>;
  /** Metres along the route that count as there (default 1). */
  within?: number;
  /** Plays out a talk, a card or a scene that takes the screen on the way (default: E through it). */
  busy?: () => Promise<void>;
  /** Gives up after this long (default: from the route's length). */
  ms?: number;
  /** Walks without running (short, careful steps near ledges and stalls). */
  walk?: boolean;
  /** Gives up when stuck instead of taking Unstuck (a short try round a thing). */
  noHop?: boolean;
}

const TICK = 110;
/** A walk that's no nearer after this long is stuck. */
const STUCK_MS = 3200;
/** The game offers Unstuck after 4 s of pushing; give it a little more. */
const PUSH_MS = 6500;
const MAX_HOPS = 3;
/** Radians a tick may be off before the mouse turns the camera. */
const TURN_SLOP = 0.1;
/** Beyond this, stop and turn first (a turn on the spot, not a wide arc). */
const TURN_STOP = 1.1;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function probeExpr(to: Spot | 'compass'): string {
  const leg =
    to === 'compass'
      ? `(() => { const c = d.compass(); return c.aim ? { x: c.leg.x, y: c.leg.y, z: c.leg.z, length: c.length } : null; })()`
      : `d.route(${to.x}, ${to.y}, ${to.z})`;
  const ty = to === 'compass' ? `(d.compass().aim?.y ?? null)` : `${to.y}`;
  return `(() => {
    const s = window.__dev.session();
    const d = s.debug;
    const st = d.state();
    const l = window.__dev.learn?.getState?.() ?? {};
    const card = l.appTask || l.reflection || l.badge || l.resume;
    return {
      x: st.x, y: st.y, z: st.z, mode: st.mode, focus: st.focus,
      busy: !!(st.dialogue || st.welcome || st.scripting || l.quiz || l.reveal || l.banner || l.forkForm || l.setupForm || card),
      yaw: s.camera.yaw,
      leg: st.mode === 'walk' ? ${leg} : null,
      ty: ${ty},
      prompt: document.querySelector('.hud-prompt.show')?.textContent ?? '',
    };
  })()`;
}

export function probe(g: Game, to: Spot | 'compass'): Promise<WalkProbe> {
  return g.js<WalkProbe>(probeExpr(to));
}

/** E through a talk until the screen is free (the default when nothing's given to play it out). */
async function waitOut(g: Game): Promise<void> {
  for (let i = 0; i < 200; i++) {
    const p = await probe(g, { x: 0, y: 0, z: 0 });
    if (!p.busy) return;
    await g.tap('KeyE');
    await g.wait(400);
  }
}

/**
 * Walks to a spot or along the compass until `until` holds (or it's within `within` metres). True
 * when it got there; false (with the reason on the report) when it gave up.
 */
export async function walk(g: Game, island: string, opts: WalkOptions): Promise<boolean> {
  // A spot with no height (a starfish on the sand) is on the ground there.
  if (opts.to !== 'compass' && !Number.isFinite(opts.to.y)) {
    const { x, z } = opts.to;
    opts = {
      ...opts,
      to: { x, z, y: await g.js<number>(`window.__dev.session().world.groundAt(${x}, ${z})`) },
    };
  }
  const within = opts.within ?? 1;
  const t0 = Date.now();
  let limit = opts.ms ?? 0;
  let best = Infinity;
  let bestAt = Date.now();
  let sideSteps = 0;
  let hops = 0;
  let stuckAt: Spot | null = null;
  let eased = false;
  let rides = 0;
  let slips = 0;
  let rodeFrom: { y: number; t: number } | null = null;
  g.act('walk', { to: opts.label });
  try {
    for (;;) {
      const p = await probe(g, opts.to);
      if (await opts.until?.(p)) return true;
      if (p.mode !== 'walk') {
        await g.release();
        return !!(await opts.until?.(p));
      }
      if (p.busy) {
        await g.release();
        await (opts.busy ? opts.busy() : g.onBusy ? g.onBusy() : waitOut(g));
        await g.wait(250);
        best = Infinity;
        bestAt = Date.now();
        continue;
      }
      if (!p.leg) {
        await g.release();
        if (Date.now() - t0 > 15_000) {
          g.report.fail(island, `walk to ${opts.label}: the compass shows nothing to follow`);
          return false;
        }
        await g.wait(300);
        continue;
      }
      const dist = p.leg.length;
      const climb = p.ty === null ? 0 : p.ty - p.y;
      // Up or down a level: a ride's prompt takes you there (E), as a player reads it.
      // Back where a ride started without riding (a doorway that's the way down): next time, go round.
      if (rodeFrom && Date.now() - rodeFrom.t < 15_000 && Math.abs(p.y - rodeFrom.y) < 1.5) {
        slips++;
        rodeFrom = null;
      }
      const down = /down/i.test(p.prompt);
      // Ride only when the route's next waypoint is a level away (the route goes by the ride), not
      // merely because the target is: Meridian's market is above the quay, but the lift goes to the
      // bluff, and the way to the market is the stair street.
      const step = p.leg.y - p.y;
      if (Math.abs(step) > 2.5 && RIDE.test(p.prompt) && down === step < 0 && rides < 6) {
        rides++;
        await ride(g, p);
        rodeFrom = { y: p.y, t: Date.now() };
        if (slips && opts.to !== 'compass') {
          const q = await probe(g, opts.to);
          await round(g, island, opts, q, opts.to, slips % 2 ? 1 : -1);
        }
        best = Infinity;
        bestAt = Date.now();
        continue;
      }
      if (!limit) limit = Math.max(40_000, (dist / 1.5) * 1000 * 2.2 + 20_000);
      if (!opts.until && dist <= within) {
        await g.release();
        if (stuckAt) report(g, island, opts.label, stuckAt, 'side step');
        return true;
      }
      if (opts.until && dist <= 0.45) {
        await g.release();
        return false;
      }
      if (Date.now() - t0 > limit) {
        await g.release();
        if (opts.noHop) return false;
        g.report.fail(
          island,
          `walk to ${opts.label}: not there after ${Math.round(limit / 1000)} s (${dist.toFixed(1)} m to go, at ${where(p)})`,
        );
        report(g, island, opts.label, p, 'gave up');
        await g.shot(`lost-${opts.label}`);
        return false;
      }
      if (dist < best - 0.25) {
        best = dist;
        bestAt = Date.now();
        eased = false;
      } else if (!eased && Date.now() - bestAt > STUCK_MS - 900) {
        // Ease off the keys a moment, as a player does when they bump into something (it also keeps
        // the game's Unstuck offer for when the walker asks for it).
        eased = true;
        await g.release();
        await g.wait(120);
      } else if (Date.now() - bestAt > STUCK_MS) {
        // Up against the thing itself (a post, a stall): as near as a player gets.
        if (dist < 1.6) {
          await g.release();
          return !opts.until;
        }
        stuckAt ??= { x: p.x, y: p.y, z: p.z };
        // A level away and up against it: look about for its way up (or down) and take it.
        const step = p.leg.y - p.y;
        if (Math.abs(step) > 2.5 && rides < 6 && (await rideNear(g, island, opts.label, step))) {
          best = Infinity;
          bestAt = Date.now();
          continue;
        }
        if (sideSteps < 2) {
          // Round whatever's in the way, as a player does: along it one way, then the other.
          sideSteps++;
          await g.release();
          await around(g, opts.to, sideSteps % 2 ? 'KeyA' : 'KeyD', dist);
        } else if (sideSteps < 4 && opts.to !== 'compass' && Math.abs(climb) < 2.5 && dist < 14) {
          sideSteps++;
          await round(g, island, opts, p, opts.to, sideSteps % 2 ? 1 : -1);
        } else if (dist < 4 && opts.until) {
          // Close, but walled off from it: the caller comes at it from another side.
          await g.release();
          report(g, island, opts.label, stuckAt, 'walled off near it');
          return false;
        } else if (hops < MAX_HOPS && !opts.noHop) {
          hops++;
          const how = await unstuck(g, p);
          report(g, island, opts.label, stuckAt, how);
          stuckAt = null;
          sideSteps = 0;
          if (how === 'gave up') return false;
        } else {
          await g.release();
          if (!opts.noHop) {
            g.report.fail(island, `walk to ${opts.label}: stuck at ${where(p)} after ${hops} Unstuck hops`);
            await g.shot(`stuck-${opts.label}`);
          }
          report(g, island, opts.label, p, 'gave up');
          return false;
        }
        best = Infinity;
        bestAt = Date.now();
        continue;
      }
      await steer(g, p, dist, within, !!opts.walk);
    }
  } finally {
    await g.release();
  }
}

function where(p: Spot): string {
  return `(${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
}

function report(g: Game, island: string, target: string, at: Spot, how: string): void {
  g.report.stuck({ island, target, x: at.x, y: at.y, z: at.z, how });
}

/** One tick: the camera turned toward the next waypoint, W held (Shift on a long leg), short steps near the end. */
async function steer(g: Game, p: WalkProbe, dist: number, within: number, careful: boolean): Promise<void> {
  const leg = p.leg!;
  const want = Math.atan2(leg.x - p.x, leg.z - p.z);
  const err = wrap(want - p.yaw);
  if (Math.abs(err) > TURN_STOP) await g.keyUp('KeyW');
  if (Math.abs(err) > TURN_SLOP) await g.look(want);
  const near = dist < Math.max(2.5, within + 1.2);
  if (near) {
    await g.keyUp('ShiftLeft');
    await g.keyUp('KeyW');
    await g.hold(['KeyW'], dist < 1.2 ? 110 : 200);
    await g.wait(60);
    return;
  }
  if (!careful && dist > 8) await g.keyDown('ShiftLeft');
  else await g.keyUp('ShiftLeft');
  await g.keyDown('KeyW');
  await g.wait(TICK);
}

/**
 * Something round between here and there (a lighthouse's lamp room from its gallery): back off a
 * step, then go round it by a point to one side (`side` ±1), halfway.
 */
async function round(
  g: Game,
  island: string,
  opts: WalkOptions,
  p: Spot,
  t: Spot,
  side: number,
): Promise<void> {
  await g.release();
  await g.hold(['KeyS'], 700);
  const cx = (p.x + t.x) / 2,
    cz = (p.z + t.z) / 2;
  const r = Math.hypot(p.x - cx, p.z - cz) + 0.6;
  const a = Math.atan2(p.x - cx, p.z - cz) + (side * Math.PI) / 2;
  await walk(g, island, {
    label: `${opts.label} (round)`,
    to: { x: cx + Math.sin(a) * r, y: t.y, z: cz + Math.cos(a) * r },
    within: 0.8,
    noHop: true,
    ms: 15_000,
    busy: opts.busy,
  });
}

/**
 * Follows whatever's in the way to one side (W and A or D, the camera kept on the target, so it
 * slides round a tower or along a wall) until it's clearly nearer, or it stops moving.
 */
async function around(g: Game, to: Spot | 'compass', side: string, from: number): Promise<void> {
  for (let i = 0; i < 10; i++) {
    const p = await probe(g, to);
    if (!p.leg || p.busy || p.mode !== 'walk') return;
    if (p.leg.length < from - 1.5) return;
    await g.look(Math.atan2(p.leg.x - p.x, p.leg.z - p.z));
    await g.hold(['KeyW', side], 700);
    await g.wait(50);
    const q = await probe(g, to);
    if (Math.hypot(q.x - p.x, q.z - p.z) < 0.15) return;
  }
}

/** E at a ride's prompt, then waits until it has carried you a level (or 20 s). */
async function ride(g: Game, p: WalkProbe): Promise<void> {
  await g.release();
  g.act('ride', { prompt: p.prompt.replace(/^E/, '') });
  await g.tap('KeyE');
  for (let i = 0; i < 100; i++) {
    await g.wait(200);
    const q = await probe(g, p);
    if (q.mode === 'walk' && Math.abs(q.y - p.y) > 2) break;
  }
  await g.wait(400);
}

/** The nearest ride that goes the right way (up for `climb` > 0), walked to until its prompt shows. */
async function rideNear(g: Game, island: string, label: string, climb: number): Promise<boolean> {
  const here = await g.state();
  type Near = { id: string; label: string; x: number; y: number; z: number; on: boolean };
  const near = (await g.D<Near[]>(`d.near(${here.x}, ${here.z}, 30)`)).filter(
    (n) => n.on && RIDE.test(n.label) && /down/i.test(n.label) === climb < 0 && Math.abs(n.y - here.y) < 2.5,
  );
  const r = near[0];
  if (!r) return false;
  g.act('find-ride', { id: r.id, for: label });
  return walk(g, island, {
    label: `${r.label} (for ${label})`,
    to: r,
    until: (p) => RIDE.test(p.prompt),
    noHop: true,
    ms: 30_000,
  });
}

/**
 * Unstuck as a player takes it: push on for the game's offer (its prompt takes the E), then E; with no
 * offer, the pause menu's Unstuck.
 */
async function unstuck(g: Game, p: WalkProbe): Promise<string> {
  await g.keyUp('ShiftLeft');
  await g.keyDown('KeyW');
  const t0 = Date.now();
  let offered = false;
  while (Date.now() - t0 < PUSH_MS) {
    const now = await probe(g, { x: p.x, y: p.y, z: p.z });
    if (now.focus === 'unstuck') {
      offered = true;
      break;
    }
    await g.wait(200);
  }
  await g.release();
  const before = await probe(g, { x: p.x, y: p.y, z: p.z });
  if (offered) {
    g.act('unstuck', { how: 'offer' });
    await g.tap('KeyE');
  } else {
    g.act('unstuck', { how: 'menu' });
    await g.tap('Escape');
    const button = g.page.getByRole('button', { name: /Unstuck/ });
    try {
      await button.first().click({ timeout: 4000 });
    } catch {
      // Escape toggles the menu: close it only while it's showing, so it isn't left open.
      const paused = g.page.getByText('Paused', { exact: true });
      for (let i = 0; i < 4 && (await paused.isVisible().catch(() => false)); i++) {
        await g.tap('Escape');
        await g.wait(500);
      }
      return 'gave up';
    }
  }
  // The hop fades out and in.
  for (let i = 0; i < 30; i++) {
    await g.wait(200);
    const after = await probe(g, { x: p.x, y: p.y, z: p.z });
    if (after.mode === 'walk' && Math.hypot(after.x - before.x, after.z - before.z) > 0.5)
      return offered ? 'unstuck' : 'unstuck (pause menu)';
  }
  return offered ? 'unstuck (no hop)' : 'unstuck (pause menu, no hop)';
}

/**
 * Walks toward a thing until `ok` holds (its focus, its prompt). If it arrives without it, it backs
 * off round the thing and comes at it again from each side, facing it. L2 only.
 */
export async function approach(
  g: Game,
  island: string,
  label: string,
  at: Spot,
  ok: (p: WalkProbe) => boolean | Promise<boolean>,
  opts: { busy?: () => Promise<void>; reach?: number } = {},
): Promise<boolean> {
  if (await walk(g, island, { label, to: at, until: ok, busy: opts.busy })) return true;
  // Walled off from where the route came in: round it, a side at a time (nearest sides first), and
  // in toward it in short steps from each.
  const reach = opts.reach ?? 1.3;
  const p0 = await probe(g, at);
  if (await ok(p0)) return true;
  const from = Math.atan2(p0.x - at.x, p0.z - at.z);
  for (const k of [1, -1, 2, -2, 3, -3, 4]) {
    const a = from + (k * Math.PI) / 4;
    const side = { x: at.x + Math.sin(a) * reach, y: at.y, z: at.z + Math.cos(a) * reach };
    await walk(g, island, {
      label: `${label} (side ${k})`,
      to: side,
      within: 0.4,
      walk: true,
      noHop: true,
      ms: 12_000,
      busy: opts.busy,
    });
    let last = await probe(g, at);
    for (let i = 0; i < 8; i++) {
      if (await ok(last)) return true;
      await g.look(Math.atan2(at.x - last.x, at.z - last.z));
      await g.hold(['KeyW'], 130);
      await g.wait(140);
      const q = await probe(g, at);
      const moved = Math.hypot(q.x - last.x, q.z - last.z);
      last = q;
      if (moved < 0.03 && i > 1) break;
    }
    if (await ok(last)) return true;
  }
  return !!(await ok(await probe(g, at)));
}

/**
 * Stands at a spot facing `heading` (a solver's place to work from). L1 teleports; L2 walks to a
 * point a step behind it, turns to the heading and steps in.
 */
export async function goTo(
  g: Game,
  island: string,
  x: number,
  z: number,
  heading?: number,
  y?: number,
  label = 'a spot',
  focus?: (id: string | null) => boolean,
): Promise<boolean> {
  if (!g.real) {
    await g.teleport(x, z, heading, y);
    return true;
  }
  const here = await g.state();
  const at = { x, y: y ?? here.y, z };
  // A thing to use there: walk at it until it takes the focus, as a player does.
  if (focus && (await approach(g, island, label, at, (p) => focus(p.focus)))) return true;
  if (heading === undefined) {
    const ok = await walk(g, island, { label, to: at, within: 0.4, walk: true });
    return focus ? focus((await probe(g, at)).focus) : ok;
  }
  // From a step behind the spot, facing the heading, in short steps.
  const back = { x: x - Math.sin(heading) * 1.1, y: at.y, z: z - Math.cos(heading) * 1.1 };
  const ok = await walk(g, island, { label, to: back, within: 0.45 });
  await g.look(heading);
  for (let i = 0; i < 12; i++) {
    const p = await probe(g, at);
    if (focus?.(p.focus)) return true;
    const ahead = (at.x - p.x) * Math.sin(heading) + (at.z - p.z) * Math.cos(heading);
    if (ahead < 0.15) break;
    await g.hold(['KeyW'], 110);
    await g.wait(80);
  }
  return focus ? focus((await probe(g, at)).focus) : ok;
}
