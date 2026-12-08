/**
 * Choose the tool (docs/specs/PLAYTESTS.md §6.4): the ship's two fittings (say it at the right one,
 * the wrong one first for a persona that tries it), and the three helms at sea (sail to each buoy,
 * hear its order, pick the helm, steer the legs, review the run). Every move is a key or a click on
 * the puzzle's own card; the ship is set near a buoy the way a walker is set near a thing.
 */
import { board, quiet, targetsFor, use } from '../act';
import type { Game } from '../game';
import { askHints, followThrough, force, hooksOf, standBy, stillOwned, tick } from './common';
import type { SolveContext, Solver } from './types';
import { CLOSE_HAULED, sail, WIND_FROM } from '../helm';
import { TAKE_RANGE } from '../../../../src/world/sites/helms-logic';

type Spot = { x: number; y: number; z: number };
type WordsState = { running: boolean; job: number; right: 'tube' | 'hatch' };

/** Says it at one fitting: uses it where it stands, else stands round its spot, else the hook (a fail). */
async function speakAt(ctx: SolveContext, which: 'tube' | 'hatch'): Promise<void> {
  const { g, isle, puzzle, runtimeId: id } = ctx;
  const target = `pipe:${which}`;
  const t = (await targetsFor(g, [target])).find((x) => x.on);
  let used = !!t && (await use(g, isle.id, t, { quiet: true }));
  if (!used) {
    const spot = (await g.puzzle<Record<'tube' | 'hatch', Spot>>(id, 'spots'))?.[which];
    if (spot && (await standBy(g, spot.x, spot.z, (f) => f === target, { y: spot.y }))) {
      g.act('use', { id: target });
      await g.tap('KeyE');
      used = true;
    }
  }
  if (!used) {
    g.report.fail(isle.id, `${puzzle.name}: ${target} never takes focus`);
    await g.puzzle(id, 'speak', which);
  }
  await g.wait(400);
  await g.waitFor(`!${hooksOf(id)}?.state().running`, 30_000);
  await ctx.d.run(`${puzzle.name} ${which}`, quiet, 30_000);
}

/**
 * First Words: Juno's jobs (a command for the hatch), then the course's prompt (the tube). Each is
 * sent at the fitting the puzzle names as right; a persona that tries the wrong one first does,
 * once per job.
 */
export const firstWords: Solver = async (ctx) => {
  const { g, mode, runtimeId: id } = ctx;
  if (mode === 'hint') await askHints(g, 2);
  const wrongDone = new Set<number>();
  for (let n = 0; n < 8 && (await stillOwned(ctx)); n++) {
    tick(ctx);
    if ((await g.puzzle<WordsState>(id, 'state'))?.running)
      await g.waitFor(`!${hooksOf(id)}?.state().running`, 30_000);
    const s = await g.puzzle<WordsState>(id, 'state');
    if (!s) break;
    const wrong = s.right === 'tube' ? 'hatch' : 'tube';
    if (mode === 'wrongFirst' && !wrongDone.has(s.job)) {
      wrongDone.add(s.job);
      await speakAt(ctx, wrong);
      continue;
    }
    await speakAt(ctx, s.right);
  }
  await followThrough(ctx);
  return 'played';
};

type Choice = { kind: string; busy: boolean; options: string[]; message: string };
type HelmRun = { mode: string; phase: string; leg: number };
type HelmsState = { done: string[]; solved: boolean; run: HelmRun | null; choice: Choice | null };

const HELMS_MS = 6 * 60_000;
/** How near the buoy the ship is set: inside the puzzle's reach (34 m), short of the buoy itself. */
const NEAR_BUOY = 18;

/** Picks a card's option with its number key, or clicks its button when the key didn't take. */
async function pick(g: Game, id: string, c: Choice, option: string): Promise<void> {
  const i = c.options.indexOf(option);
  if (i < 0) return;
  g.act('choose', { kind: c.kind, option });
  await g.tap(`Digit${i + 1}`);
  await g.wait(700);
  const after = await g.puzzle<HelmsState>(id, 'state');
  if (
    after?.choice &&
    after.choice.kind === c.kind &&
    after.choice.message === c.message &&
    !after.choice.busy
  ) {
    g.act('click', { choice: option });
    await g.page
      .click(`.ci-sc-options button[data-choice="${option}"]`, { timeout: 3000 })
      .catch(() => undefined);
    await g.wait(700);
  }
}

/** The next buoy and how far the ship is from it. */
async function buoy(g: Game): Promise<{ x: number; z: number; dx: number; dz: number; far: number } | null> {
  const mark = (await g.compass()).mark;
  if (!mark) return null;
  const s = await g.D<{ ship: { x: number; z: number } }>('d.state()');
  const dx = s.ship.x - mark.x;
  const dz = s.ship.z - mark.z;
  return { x: mark.x, z: mark.z, dx, dz, far: Math.hypot(dx, dz) };
}

/** True when the ship is in the buoy's reach and its prompt shows (E there hears the order, never docks). */
async function atBuoy(g: Game): Promise<boolean> {
  const b = await buoy(g);
  return !!b && b.far <= TAKE_RANGE && !!(await g.prompt());
}

/** Sets the ship short of the next buoy, facing it (the sea's teleport), and waits for its prompt. */
async function nearBuoy(g: Game): Promise<boolean> {
  const mark = await buoy(g);
  if (!mark) return false;
  if (g.real) {
    // Dead upwind (mark 1 from the berth): a first-timer can't sail straight there, and tacking in
    // the harbour mouth gets her nowhere; the caller asks Wingman instead.
    const bearing = Math.atan2(-mark.dx, -mark.dz) - WIND_FROM;
    const off = Math.atan2(Math.sin(bearing), Math.cos(bearing));
    if (Math.abs(off) < CLOSE_HAULED) return false;
    // Sail up to it with the helm until its prompt shows.
    return sail(g, g.report.at, {
      label: 'the next buoy',
      to: { x: mark.x, z: mark.z },
      dock: false,
      until: (p) => !!p.prompt && Math.hypot(p.x - mark.x, p.z - mark.z) <= TAKE_RANGE,
      ms: 180_000,
      soft: true,
    });
  }
  const { dx, dz } = mark;
  const k = NEAR_BUOY / Math.max(1, mark.far);
  const x = mark.x + dx * k;
  const z = mark.z + dz * k;
  g.act('sailTo', { x: +x.toFixed(1), z: +z.toFixed(1) });
  g.shortcut('sailTo');
  await g.D(`d.sailTo(${x}, ${z}, ${Math.atan2(mark.x - x, mark.z - z)})`);
  return g.waitFor(`!!document.querySelector('.hud-prompt.show')`, 5000);
}

/** Asks the Wingman until the crew sails her up to the buoy (the third hint), then waits for it. */
async function hintToBuoy(ctx: SolveContext, id: string): Promise<boolean> {
  const { g } = ctx;
  for (let i = 0; i < 4; i++) {
    tick(ctx);
    if ((await g.puzzle<HelmsState>(id, 'state'))?.run?.phase === 'approach') break;
    g.act('key', { code: 'KeyQ', hint: i + 1 });
    await g.tap('KeyQ');
    await g.wait(600);
    // A line blocks the next hint: read it through.
    for (let n = 0; n < 12 && (await g.state()).dialogue; n++) {
      await g.tap('KeyE');
      await g.wait(500);
    }
  }
  if ((await g.puzzle<HelmsState>(id, 'state'))?.run?.phase !== 'approach') return false;
  return g.waitFor(`${hooksOf(id)}?.state().run === null`, 160_000);
}

export const helms: Solver = async (ctx) => {
  const { g, isle, puzzle, mode, runtimeId: id } = ctx;
  if ((await g.state()).mode !== 'sail' && !(await board(g, isle.id))) return force(ctx);
  const state = () => g.puzzle<HelmsState>(id, 'state');
  const wronged = new Set<string>();
  const t0 = Date.now();
  let hinted = false;
  /** The buoys (by how many runs were done) the crew was asked to sail her up to. */
  const crewTo = new Set<number>();
  for (;;) {
    tick(ctx);
    const s = await state();
    if (!s || s.solved) break;
    if (Date.now() - t0 > HELMS_MS) {
      g.report.fail(
        isle.id,
        `${puzzle.name}: not solved in ${HELMS_MS / 60_000} min (${s.run?.phase ?? 'no run'})`,
      );
      return force(ctx);
    }
    if ((await g.state()).dialogue) {
      await g.tap('KeyE');
      await g.wait(400);
      continue;
    }
    const c = s.choice;
    if (c && !c.busy) {
      const right = await g.puzzle<string>(id, 'right');
      if (!right) {
        await g.wait(400);
        continue;
      }
      const key = `${c.kind}:${s.run?.mode ?? ''}:${s.done.length}`;
      if (mode === 'wrongFirst' && c.kind === 'order' && !wronged.has(key)) {
        wronged.add(key);
        const wrong = c.options.find((o) => o !== right);
        if (wrong) {
          await pick(g, id, c, wrong);
          continue;
        }
      }
      await pick(g, id, c, right);
      continue;
    }
    if (!s.run) {
      if (mode === 'hint' && !hinted) {
        hinted = true;
        if (!(await hintToBuoy(ctx, id))) g.report.note(`${puzzle.name}: the third hint didn't sail her up`);
      }
      let there = (await atBuoy(g)) || (await nearBuoy(g));
      // Can't make it under sail (mark 1 lies upwind of the harbour mouth): ask Wingman, as a
      // stuck player would, until the crew sails her up.
      if (!there && g.real && !crewTo.has(s.done.length)) {
        crewTo.add(s.done.length);
        g.report.note(
          `${puzzle.name}: the buoy lies upwind or out of reach under sail; took Wingman's third hint`,
        );
        there = (await hintToBuoy(ctx, id)) && (await atBuoy(g));
      }
      if (!there) {
        g.report.fail(isle.id, `${puzzle.name}: no prompt at the next buoy`);
        return force(ctx);
      }
      g.act('use', { id: 'helm:buoy', prompt: await g.prompt() });
      await g.tap('KeyE');
      await g.wait(900);
      if ((await g.state()).mode !== 'sail')
        g.report.fail(isle.id, `${puzzle.name}: E at the buoy left the helm`);
      continue;
    }
    await g.wait(500);
  }
  await ctx.d.run(`${puzzle.name} done`, quiet, 60_000);
  await followThrough(ctx);
  return 'played';
};
