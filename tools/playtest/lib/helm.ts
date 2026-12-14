/**
 * The helm (docs/specs/PLAYTESTS.md §6.4): sails the ship the way a player does, W to raise the sails,
 * A and D to put the helm over, toward the next waypoint of the sea lanes (the compass's own route),
 * and E at the dock prompt. If she stalls head to wind it bears away for a while (a tack); if she's
 * stuck fast it takes the game's Unstuck. A battle that starts on the way is handed to `battle`.
 */
import type { Game } from './game';
import { windAt } from '../../../src/world/wind';

/** Where the wind comes from (a heading; the game's wind never changes direction). */
export const WIND_FROM = (() => {
  const w = windAt(0, 0, 0, [0, 0]);
  return Math.atan2(-w[0]!, -w[1]!);
})();
/** Close-hauled: the no-go zone's 40° (the sail model and the HUD's wedge) and a margin. */
export const CLOSE_HAULED = (55 * Math.PI) / 180;

export interface ShipProbe {
  mode: string;
  island: string;
  x: number;
  z: number;
  heading: number;
  speed: number;
  trim: number;
  leg: { x: number; z: number; length: number };
  prompt: string;
  /** A sea battle has the screen. */
  battle: boolean;
  /** A talk, a card or a quiz has the screen. */
  busy: boolean;
}

export interface SailOptions {
  label: string;
  /** Where to sail: a point on the water, by the sea lanes (a berth docks only at its own prompt). */
  to: { x: number; z: number; dockLabel?: string };
  /** Done when this holds (a puzzle's mark reached); without it, done when she's docked ashore. */
  until?: (p: ShipProbe) => boolean;
  /** Dock with E when the dock prompt shows (default true when there's no `until`). */
  dock?: boolean;
  /** Plays a battle that starts on the way. */
  battle?: () => Promise<void>;
  /** Plays out a talk or a card that takes the screen. */
  busy?: () => Promise<void>;
  ms?: number;
  /** A time-out is a note, not a failure (the caller has another way there). */
  soft?: boolean;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function probeExpr(to: { x: number; z: number }): string {
  return `(() => {
    const s = window.__dev.session();
    const d = s.debug;
    const st = d.state();
    const l = window.__dev.learn?.getState?.() ?? {};
    const run = d.battleRun();
    return {
      mode: st.mode,
      island: s.island,
      x: st.ship.x, z: st.ship.z, heading: st.ship.heading, speed: st.ship.speed, trim: st.trim,
      leg: d.seaRoute(${to.x}, ${to.z}),
      prompt: document.querySelector('.hud-prompt.show')?.textContent ?? '',
      battle: !!(run && run.started && !['won', 'skipped', 'lost'].includes(run.battle.snapshot({ bears: [0, 0], stores: {} }).phase)),
      busy: !!(st.dialogue || l.quiz || l.reveal || l.banner || l.appTask || l.reflection || l.badge),
    };
  })()`;
}

export function shipProbe(g: Game, to: { x: number; z: number }): Promise<ShipProbe> {
  return g.js<ShipProbe>(probeExpr(to));
}

/** A berth's mooring and its dock prompt (the game's own island data). */
export function berthOf(
  g: Game,
  island: string,
): Promise<{ x: number; z: number; heading: number; dockLabel: string }> {
  return g.js(
    `import('/src/game/islands.ts').then((m) => { const b = m.ISLANDS[${JSON.stringify(island)}]; return { ...b.mooring, dockLabel: b.dockLabel }; })`,
  );
}

/** Raises the sails (W) until they're at least `to` full. */
export async function trimUp(g: Game, to = 0.9): Promise<void> {
  for (let i = 0; i < 12; i++) {
    const t = await g.js<number>('window.__dev.state().trim');
    if (t >= to) return;
    await g.hold(['KeyW'], 500);
  }
}

/**
 * Sails to `to` along the sea lanes. True when `until` held, or (without it) when she docked and
 * the captain's ashore.
 */
export async function sail(g: Game, island: string, opts: SailOptions): Promise<boolean> {
  const dock = opts.dock ?? !opts.until;
  const t0 = Date.now();
  let limit = opts.ms ?? 0;
  let key: string | null = null;
  let slowSince = 0;
  let recoverUntil = 0;
  let tackAt = 0;
  let tackSide = 0;
  let best = Infinity;
  let bestAt = Date.now();
  let docking = 0;
  const steer = async (next: string | null) => {
    if (next === key) return;
    if (key) await g.keyUp(key);
    if (next) await g.keyDown(next);
    key = next;
  };
  g.act('sail', { to: opts.label });
  try {
    await trimUp(g);
    for (;;) {
      const p = await shipProbe(g, opts.to);
      if (opts.until?.(p)) return true;
      if (p.mode === 'walk') {
        await steer(null);
        return !opts.until;
      }
      if (p.battle) {
        await steer(null);
        await g.release();
        if (!opts.battle) {
          g.report.fail(island, `sail to ${opts.label}: a battle started and nothing plays it`);
          return false;
        }
        await opts.battle();
        await trimUp(g);
        best = Infinity;
        bestAt = Date.now();
        continue;
      }
      if (p.busy) {
        await steer(null);
        await (opts.busy ? opts.busy() : g.onBusy ? g.onBusy() : g.tap('KeyE'));
        await g.wait(300);
        continue;
      }
      if (!limit) limit = Math.max(90_000, (p.leg.length / 4) * 1000 * 2 + 60_000);
      if (Date.now() - t0 > limit) {
        const why = `sail to ${opts.label}: not there after ${Math.round(limit / 1000)} s (${p.leg.length.toFixed(0)} m to go at (${p.x.toFixed(0)}, ${p.z.toFixed(0)}))`;
        if (opts.soft) g.report.note(why);
        else g.report.fail(island, why);
        await g.shot(`adrift-${opts.label}`);
        return false;
      }
      if (p.mode === 'docking') {
        await steer(null);
        await g.wait(400);
        continue;
      }
      if (dock && p.prompt.includes(opts.to.dockLabel ?? 'Dock') && Date.now() - docking > 4000) {
        await steer(null);
        g.act('dock', { prompt: p.prompt });
        await g.tap('KeyE');
        docking = Date.now();
        await g.wait(800);
        continue;
      }
      if (/Unstuck/.test(p.prompt)) {
        g.report.stuck({ island, target: opts.label, x: p.x, y: 0, z: p.z, how: 'unstuck (at sea)' });
        await steer(null);
        await g.tap('KeyE');
        await g.wait(2500);
        // Keep the tack the crew set until we have steerage. Don't immediately turn back
        // into the same shore because a recovery turn from before the warp is still active.
        recoverUntil = 0;
        slowSince = 0;
        best = Infinity;
        const after = await shipProbe(g, opts.to);
        tackSide = wrap(after.heading - WIND_FROM) >= 0 ? 1 : -1;
        continue;
      }
      if (p.leg.length < best - 2) {
        best = p.leg.length;
        bestAt = Date.now();
      }
      // Upwind (the course inside the no-go zone and a margin), sail close-hauled on the tack nearest
      // the course, and go about when that tack stops gaining. Stopped (in irons, or against
      // something), bear away to a beam reach for a while to get her moving again.
      if (p.speed < 0.8 && p.trim > 0.5) slowSince ||= Date.now();
      else slowSince = 0;
      const now = Date.now();
      const want = Math.atan2(p.leg.x - p.x, p.leg.z - p.z);
      const off = wrap(want - WIND_FROM);
      const upwind = Math.abs(off) < CLOSE_HAULED;
      if (!upwind || !tackSide) tackSide = off >= 0 ? 1 : -1;
      const stalled = slowSince && now - slowSince > 6000;
      const stale = now - bestAt > 25_000;
      if (now >= recoverUntil && (stalled || (stale && !upwind))) {
        recoverUntil = now + 12_000;
        slowSince = 0;
        bestAt = now;
        g.act('bear away', { side: tackSide });
      } else if (upwind && stale && now - tackAt > 20_000) {
        tackSide = -tackSide;
        tackAt = now;
        bestAt = now;
        g.act('tack', { side: tackSide });
      }
      let course = upwind ? WIND_FROM + tackSide * CLOSE_HAULED : want;
      if (now < recoverUntil) course = WIND_FROM + tackSide * (Math.PI / 2);
      const d = wrap(course - p.heading);
      await steer(Math.abs(d) < 0.08 ? null : d > 0 ? 'KeyA' : 'KeyD');
      if (p.trim < 0.6) await trimUp(g);
      await g.wait(150);
    }
  } finally {
    await steer(null);
    await g.release();
  }
}
