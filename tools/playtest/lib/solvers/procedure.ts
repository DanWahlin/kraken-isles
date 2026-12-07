/**
 * Procedures (docs/specs/PLAYTESTS.md §6.4): the crane. The player tries the crane before the dry run
 * (it refuses), runs it dry, turns the capstan to their side, opens the mill's gate (another puzzle's
 * lever), hears the crew's brief and runs the crane for real.
 */
import { quiet, talk } from '../act';
import type { Game } from '../game';
import { courseStep, followThrough, force, hooksOf, npcFor, puzzleWith, stepNow, tick } from './common';
import type { SolveContext, Solver } from './types';
import { goTo } from '../walker';

type P = { x: number; z: number };
type Spots = { capstan: P; dry: P; yes: P; yours: string };
type Crane = { facing: string; complete: boolean; busy: boolean; running: boolean };
type Part = 'yes' | 'dry' | 'capstan';

const LOOK: Record<Part, number> = { yes: 0.35, dry: -0.35, capstan: 0 };

async function idle(g: Game, id: string): Promise<void> {
  const h = hooksOf(id);
  await g.waitFor(`(() => { const s = ${h}?.state(); return !!s && (s.busy || s.running); })()`, 1500);
  await g.waitFor(`(() => { const s = ${h}?.state(); return !s || (!s.busy && !s.running); })()`, 15_000);
}

/** Stands at one of the crane's parts and presses E. False (and a fail) when it never takes focus. */
async function at(ctx: SolveContext, spots: Spots, part: Part): Promise<boolean> {
  const { g, isle, puzzle } = ctx;
  tick(ctx);
  const p = spots[part];
  await goTo(
    g,
    isle.id,
    p.x,
    p.z,
    Math.PI,
    undefined,
    `the crane's ${part}`,
    (f) => !!f?.endsWith(`:${part}`),
  );
  await g.look(Math.PI + LOOK[part], 0.3);
  await g.wait(700);
  const focus = (await g.state()).focus;
  if (!focus?.endsWith(`:${part}`)) {
    g.report.fail(isle.id, `${puzzle.name}: ${part} has no focus (${focus})`);
    return false;
  }
  g.act('use', { id: focus });
  await g.tap('KeyE');
  return true;
}

export const crane: Solver = async (ctx) => {
  const { g, d, isle, puzzle, quest, runtimeId: id } = ctx;
  const spots = await g.puzzle<Spots>(id, 'spots');
  if (!spots) {
    g.report.fail(isle.id, `${puzzle.name}: no spots()`);
    return force(ctx);
  }
  const gate = courseStep(puzzle, 'gate');
  const brief = courseStep(puzzle, 'brief');
  const craneStep = courseStep(puzzle, 'crane');
  const state = () => g.puzzle<Crane>(id, 'state');
  const quietNow = (label: string) => d.run(`${puzzle.name} ${label}`, quiet, 30_000);

  if ((await stepNow(g, quest)) === gate) {
    // The crane before its dry run: it refuses. Then the dry run, and the real run (the gate is shut).
    if (!(await at(ctx, spots, 'yes'))) return force(ctx);
    await quietNow('refused');
    if (!(await at(ctx, spots, 'dry'))) return force(ctx);
    await idle(g, id);
    await quietNow('dry');
    if (!(await at(ctx, spots, 'yes'))) return force(ctx);
    await idle(g, id);
    await quietNow('yes');
    for (let i = 0; i < 4 && (await state())?.facing !== spots.yours; i++) {
      if (!(await at(ctx, spots, 'capstan'))) return force(ctx);
      await idle(g, id);
    }
    if ((await state())?.facing !== spots.yours)
      g.report.fail(isle.id, `${puzzle.name}: the capstan never turned to ${spots.yours}`);
    if (!(await at(ctx, spots, 'dry'))) return force(ctx);
    await idle(g, id);
    if (!(await at(ctx, spots, 'yes'))) return force(ctx);
    await idle(g, id);
    await quietNow('gate shut');
    // The gate's keeper, then the mill's lever.
    const keeper = npcFor(isle, quest, gate);
    if (keeper) {
      await talk(g, isle.id, keeper);
      await quietNow('keeper');
    }
    tick(ctx);
    const mill = await puzzleWith(g, 'lever', 'turnsLeft');
    const lever = mill ? (await g.puzzle<{ lever: P }>(mill, 'spots'))?.lever : null;
    if (!lever) {
      g.report.fail(isle.id, `${puzzle.name}: no lever to open the gate`);
      return force(ctx);
    }
    await goTo(
      g,
      isle.id,
      lever.x + 1.1,
      lever.z,
      -Math.PI / 2,
      undefined,
      'the lever',
      (f) => !!f?.endsWith(':lever'),
    );
    await g.look(-Math.PI / 2 + 0.5, 0.3);
    await g.wait(700);
    const focus = (await g.state()).focus;
    if (!focus?.endsWith(':lever')) {
      g.report.fail(isle.id, `${puzzle.name}: the lever has no focus (${focus})`);
      await g.puzzle(mill!, 'lever');
    } else {
      g.act('use', { id: focus });
      await g.tap('KeyE');
    }
    const s = await d.run(`${puzzle.name} lever`, (x) => x.quests[quest] !== gate && quiet(x), 60_000);
    if (s.quests[quest] === gate) {
      g.report.fail(isle.id, `${puzzle.name}: the lever left ${quest} at ${gate}`);
      return force(ctx);
    }
  }
  if ((await stepNow(g, quest)) === brief) {
    const crew = npcFor(isle, quest, brief);
    if (crew) await talk(g, isle.id, crew);
    const s = await d.run(`${puzzle.name} brief`, (x) => x.quests[quest] !== brief && quiet(x), 90_000);
    if (s.quests[quest] === brief) {
      g.report.fail(isle.id, `${puzzle.name}: ${quest} stays at ${brief}`);
      return force(ctx);
    }
  }
  if ((await stepNow(g, quest)) === craneStep) {
    if (!(await at(ctx, spots, 'dry'))) return force(ctx);
    await idle(g, id);
    await quietNow('last dry run');
    if (!(await at(ctx, spots, 'yes'))) return force(ctx);
    await g.wait(2500);
    const s = await d.run(`${puzzle.name} run`, (x) => x.quests[quest] !== craneStep && quiet(x), 90_000);
    if (s.quests[quest] === craneStep) {
      g.report.fail(isle.id, `${puzzle.name}: the real run left ${quest} at ${craneStep}`);
      return force(ctx);
    }
  }
  await followThrough(ctx);
  return 'played';
};
