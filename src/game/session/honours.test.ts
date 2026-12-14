import { describe, expect, it, vi } from 'vitest';
import { COURSE } from '../../course/catalog';
import { Progress } from '../../learn/progress';
import { chartedIslands, LearnStore } from '../../learn/store';
import { ISLAND_LIST } from '../../islands/registry';
import { createHonours } from './honours';

describe('the marks a captain leaves behind', () => {
  it('restores the flag in voyage order, even when the Seals were earned out of order', () => {
    const learn = new LearnStore(new Progress(null));
    const ship = { setHonours: vi.fn() };
    for (const port of chartedIslands().reverse()) learn.progress.add('seals', port.seal!);
    const honours = createHonours(learn, { sites: {}, islands: {}, ship });
    expect(ship.setHonours).toHaveBeenCalledWith(ISLAND_LIST.map((i) => i.sealPath));
    learn.newGame();
    expect(ship.setHonours).toHaveBeenLastCalledWith([]);
    honours.dispose();
  });
  it('uses the actual Trial reward for every chart mark and return greeting', () => {
    const learn = new LearnStore(new Progress(null));
    const honours = createHonours(learn, { sites: {}, islands: {}, ship: { setHonours: vi.fn() } });
    const awards = chartedIslands();
    for (const port of ISLAND_LIST) {
      const seal = awards.find((a) => a.island === port.id)!.seal!;
      expect(COURSE.islands.find((i) => i.island === port.id)?.seal).toBe(seal);
      const visit = () => honours.returnTo(port.id, port.quay, []);
      expect(visit()).toBeNull();
      learn.progress.add('arrivals', port.id);
      expect(visit()).toBeNull();
      learn.progress.add('seals', seal);
      expect(visit()).toContain('Welcome back');
    }
    honours.dispose();
  });

  it('stamps the live board when earned and the new board after a reload, not the old one', () => {
    const learn = new LearnStore(new Progress(null));
    const first = vi.fn();
    const next = vi.fn();
    const cove = { sites: {}, islands: { meridian: { stampBoard: first } }, ship: { setHonours: vi.fn() } };
    const honours = createHonours(learn, cove);
    honours.stamp('meridian');
    expect(first).not.toHaveBeenCalled();
    const seal = chartedIslands().find((i) => i.island === 'meridian')!.seal!;
    learn.progress.add('seals', seal);
    void learn.showBanner(seal, '');
    learn.closeBanner();
    expect(first).toHaveBeenCalledTimes(1);
    expect(cove.ship.setHonours).toHaveBeenCalledTimes(1);
    expect(cove.ship.setHonours).toHaveBeenCalledWith([first.mock.calls[0]![0]]);
    cove.islands.meridian = { stampBoard: next };
    honours.stamp('meridian');
    expect(next).toHaveBeenCalledWith(first.mock.calls[0]![0]);
    honours.dispose();
    learn.newGame();
    honours.stamp('meridian');
    expect(next).toHaveBeenCalledTimes(1);
  });
});
