/**
 * A passage between two islands (docs/specs/PLAYTESTS.md §8 Battles, Sailing): from a fixture where
 * the first island is done (its islands before and its own quests, as L3's saves will be), the captain
 * walks to the gangway and boards, sails the sea lanes with the helm toward the next island's berth,
 * plays the battle that waits on the way by a plan, and docks. All of it with real input (keys or the
 * scripted pad); only the fixture writes state.
 */
import { arrive, board } from './act';
import { playBattle, type BattlePlan, type BattleResult } from './battle';
import type { BattleModel, CourseModel, IslandModel } from './course-model';
import type { Driver } from './drive';
import type { Game } from './game';
import { berthOf, sail } from './helm';

/** The islands a battle sails between: the one of its chapter, and the next in voyage order. */
export function battleIslands(model: CourseModel, b: BattleModel): [IslandModel, IslandModel] | null {
  const i = model.islands.findIndex((x) => x.chapter === b.chapter);
  const to = model.islands[i + 1];
  return i >= 0 && to ? [model.islands[i]!, to] : null;
}

export async function passage(
  g: Game,
  model: CourseModel,
  from: IslandModel,
  to: IslandModel,
  plan: BattlePlan,
  d: Driver,
): Promise<BattleResult | null> {
  await arrive(g, model, from, d);
  g.report.trace('fixture', { done: from.id });
  await g.D(`(${JSON.stringify(from.quests.map((q) => q.id))}).forEach((id) => d.quest(id, 'done'))`);
  await g.wait(800);
  await d.settle(`${from.id} done`, 60_000);
  if (!(await board(g, from.id))) return null;
  let result: BattleResult | null = null;
  const docked = await sail(g, from.id, {
    label: `${to.id}'s berth`,
    to: await berthOf(g, to.id),
    battle: async () => {
      result = await playBattle(g, from.id, result ? 'win' : plan);
    },
    busy: async () => void (await d.settle('at sea')),
  });
  if (!result) g.report.fail(from.id, `no battle on the passage to ${to.id}`);
  if (!docked || (await g.island()) !== to.id) g.report.fail(to.id, `the passage didn't dock at ${to.id}`);
  else await g.shot(`docked-${to.id}`);
  return result;
}
