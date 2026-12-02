import { describe, expect, it } from 'vitest';
import { createEventLog } from './event-log';

describe('session event log', () => {
  it('records nothing when debug is off', () => {
    const log = createEventLog({ enabled: false, now: () => 1 });
    log.note('quest', 'home', 'a', 'start');
    expect(log.list()).toEqual([]);
  });

  it('keeps every event in order, and the ones after a seq', () => {
    let t = 0;
    const log = createEventLog({ enabled: true, now: () => ++t });
    log.note('quest', 'home', 'a', 'start');
    log.note('quest', 'home', 'a', 'done');
    log.note('island', 'home', 'next');
    expect(log.list().map((e) => [e.seq, e.id, e.step])).toEqual([
      [1, 'a', 'start'],
      [2, 'a', 'done'],
      [3, 'next', undefined],
    ]);
    expect(log.list(2)).toEqual([{ seq: 3, t: 3, kind: 'island', island: 'home', id: 'next' }]);
  });

  it('drops the oldest past its size, and hands out copies', () => {
    const log = createEventLog({ enabled: true, now: () => 0, size: 2 });
    for (const id of ['a', 'b', 'c']) log.note('quest', 'home', id, 'done');
    const list = log.list();
    expect(list.map((e) => e.id)).toEqual(['b', 'c']);
    list[0]!.id = 'x';
    expect(log.list()[0]!.id).toBe('b');
  });
});
