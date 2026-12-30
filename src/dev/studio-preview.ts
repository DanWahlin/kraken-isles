import { coursePack, islandQuestList, islandQuests } from '../course/active';
import { COURSE } from '../course/catalog';
import { VOYAGE } from '../islands/open';
import type { LearnStore } from '../learn/store';
import type { GameSession } from '../game/session';

/** Seed the play page's in-memory voyage before the island creates its stations. */
export function studioPreview(params: URLSearchParams, learn: LearnStore) {
  const index = VOYAGE.findIndex((entry) => entry.id === params.get('island'));
  const island = VOYAGE[index];
  if (!island || COURSE.voyage !== 'route') throw new Error('Choose an island in the current draft.');
  const [kind, number] = (params.get('at') ?? 'arrival').split(':');
  const item = Number(number);
  const chapter = coursePack().chapters[index];
  const route = islandQuests(island.id);
  const quest = route.quests[item];
  const station = kind === 'practice' && !!quest?.challenge;
  const trial = chapter.trials[0];
  for (const prior of COURSE.islands.slice(0, index)) {
    if (prior.seal) learn.progress.add('seals', prior.seal);
    for (const q of islandQuestList(prior.island)) learn.progress.setQuest(q.id, 'done');
  }
  const ahead =
    kind === 'trial' ? route.quests.length - 1 : kind === 'talk' || kind === 'practice' ? item : 0;
  for (const q of route.quests.slice(0, ahead)) learn.progress.setQuest(q.id, 'done');
  if (quest && (kind === 'talk' || kind === 'practice'))
    learn.progress.setQuest(quest.id, station ? 'puzzle' : 'start');
  return {
    island,
    quiet: kind !== 'arrival',
    start(session: GameSession) {
      if (kind === 'arrival') return;
      if (kind === 'page' && chapter.pages[item]) {
        void learn.grantPage(chapter.pages[item].id);
        return;
      }
      if (kind === 'trial') {
        if (!number) void learn.runTrial(trial.id);
        else if (trial.items[item])
          void learn.ask(trial.items[item], {
            id: trial.id,
            title: trial.title,
            index: item,
            total: trial.items.length,
          });
        else throw new Error('That Trial question is missing.');
        return;
      }
      if (!quest) throw new Error('That objective is missing.');
      const ids = route.targets[`${quest.id}:${station ? 'puzzle' : 'start'}`]?.ids;
      const target = ids && session.debug.targets(ids).find((t) => t.on);
      if (!target)
        throw new Error('The selected interaction is unavailable. Check the instructor and station.');
      const actor = session.debug.cast(true).find((n) => `npc:${n.id}` === target.id);
      const angle = actor?.h ?? 0;
      const radius = Math.min(1.1, target.radius * 0.6);
      session.debug.teleport(
        target.x + Math.sin(angle) * radius,
        target.z + Math.cos(angle) * radius,
        angle + Math.PI,
        target.y + 0.3,
      );
      if (kind === 'practice' && !station) {
        const quiz = route.scripts[quest.id]?.find((step) => 'quiz' in step);
        if (!quiz || !('quiz' in quiz)) throw new Error('No practice question was found.');
        void learn.ask(quiz.quiz);
      } else if (!session.debug.interact(target.id))
        throw new Error('The selected interaction could not start.');
    },
  };
}
