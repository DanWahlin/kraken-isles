/**
 * The helm (docs/specs/PLAYTESTS.md §6.4): sails the ship the way a player does, W to raise the sails,
 * A and D to put the helm over, toward the next waypoint of the sea lanes (the compass's own route),
 * and E at the dock prompt. If she stalls head to wind it bears away for a while (a tack); if she's
 * stuck fast it takes the game's Unstuck. A battle that starts on the way is handed to `battle`.
 */
import type { Game } from './game';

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
  let tackUntil = 0;
  let tackSide = 1;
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
        g.report.fail(
          island,
          `sail to ${opts.label}: not there after ${Math.round(limit / 1000)} s (${p.leg.length.toFixed(0)} m to go at (${p.x.toFixed(0)}, ${p.z.toFixed(0)}))`,
        );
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
        continue;
      }
      if (p.leg.length < best - 2) {
        best = p.leg.length;
        bestAt = Date.now();
      }
      // Head to wind and stopped: bear away 60° off the course on one side (a stopped ship still turns,
      // slowly), sail that heading a while, then come back on course; the next tack takes the other side.
      if (p.speed < 0.8 && p.trim > 0.5) slowSince ||= Date.now();
      else slowSince = 0;
      const now = Date.now();
      const want = Math.atan2(p.leg.x - p.x, p.leg.z - p.z);
      if (
        now >= tackUntil &&
        ((slowSince && now - slowSince > 6000) || (now - bestAt > 25_000 && now > tackUntil + 10_000))
      ) {
        tackUntil = now + 20_000;
        tackSide = -tackSide;
        slowSince = 0;
        bestAt = now;
        g.act('tack', { side: tackSide });
      }
      const course = now < tackUntil ? want + tackSide * (Math.PI / 3) : want;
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
