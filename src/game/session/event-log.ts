/**
 * The session's event log for tests (docs/specs/PLAYTESTS.md §12): quest steps and island changes,
 * in order, so a playtest sees every step even when several pass between two of its polls. It records
 * only in dev builds or with `?debug` (`enabled`); otherwise `note` does nothing.
 */
export interface SessionEvent {
  /** Counts up from 1, so a reader can ask only for what came after the last one it saw. */
  seq: number;
  /** Milliseconds (`now`). */
  t: number;
  kind: 'quest' | 'island';
  /** The island the session was on. */
  island: string;
  /** The quest id, or the island id for `island`. */
  id: string;
  /** The quest's new step. */
  step?: string;
}

export interface EventLogHost {
  enabled: boolean;
  now(): number;
  /** The most events kept (the oldest go first). */
  size?: number;
}

export function createEventLog(host: EventLogHost) {
  const size = host.size ?? 200;
  const events: SessionEvent[] = [];
  let seq = 0;
  return {
    note(kind: SessionEvent['kind'], island: string, id: string, step?: string): void {
      if (!host.enabled) return;
      events.push({ seq: ++seq, t: host.now(), kind, island, id, ...(step === undefined ? {} : { step }) });
      if (events.length > size) events.shift();
    },
    /** Copies of the events after `since` (a `seq`), oldest first. */
    list(since = 0): SessionEvent[] {
      return events.filter((e) => e.seq > since).map((e) => ({ ...e }));
    },
  };
}
