/**
 * A playtest's report (docs/specs/PLAYTESTS.md §7): everything a run did goes to one folder,
 * `playtest-results/<stamp>/`: `trace.jsonl` (every action and check, in order), `console.log` (the
 * page's errors), the shots, and at the end `summary.json` and `junit.xml` (one test case per island
 * and persona, for a CI's test view).
 */
import { appendFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Failure {
  at: string;
  message: string;
}

export interface CaseResult {
  name: string;
  island: string;
  persona: string;
  ms: number;
  failures: Failure[];
  notes: string[];
  /** Quest steps the run saw reached, `<quest>:<step>`. */
  steps: string[];
  /** Puzzles the run played, by the course's file name. */
  puzzles: string[];
  /** Where the walker got stuck (L2), and how it got going again. */
  stuck: StuckPlace[];
}

/** A place the walker stopped getting anywhere (§16's map of stuck places). */
export interface StuckPlace {
  island: string;
  /** What it was walking to. */
  target: string;
  x: number;
  y: number;
  z: number;
  /** How it got going again: `side step`, `unstuck` (the game's hop), or `gave up`. */
  how: string;
}

export class Report {
  readonly dir: string;
  readonly cases: CaseResult[] = [];
  private current: CaseResult | null = null;
  private started = 0;
  private shots = 0;
  private readonly t0 = Date.now();

  constructor(root: string, stamp = new Date().toISOString().replace(/[:.]/g, '-')) {
    this.dir = join(root, stamp);
    mkdirSync(join(this.dir, 'shots'), { recursive: true });
  }

  begin(island: string, persona: string): void {
    this.current = {
      name: `${island} · ${persona}`,
      island,
      persona,
      ms: 0,
      failures: [],
      notes: [],
      steps: [],
      puzzles: [],
      stuck: [],
    };
    this.started = Date.now();
    this.cases.push(this.current);
    this.trace('case', { island, persona });
  }

  end(): CaseResult | null {
    const c = this.current;
    if (c) {
      c.ms = Date.now() - this.started;
      this.trace('case-end', { name: c.name, failures: c.failures.length, ms: c.ms });
    }
    this.current = null;
    return c;
  }

  trace(kind: string, data: Record<string, unknown> = {}): void {
    appendFileSync(
      join(this.dir, 'trace.jsonl'),
      `${JSON.stringify({ t: Date.now() - this.t0, kind, ...data })}\n`,
    );
  }

  fail(at: string, message: string): void {
    const f = { at, message };
    (this.current ?? this.orphan()).failures.push(f);
    this.trace('fail', f);
    console.log(`  ✗ ${at}: ${message}`);
  }

  note(message: string): void {
    this.current?.notes.push(message);
    this.trace('note', { message });
  }

  reached(quest: string, step: string): void {
    const key = `${quest}:${step}`;
    if (this.current && !this.current.steps.includes(key)) this.current.steps.push(key);
  }

  /** The island of the case under way (for a failure's `at`). */
  get at(): string {
    return this.current?.island ?? 'setup';
  }

  stuck(place: StuckPlace): void {
    (this.current ?? this.orphan()).stuck.push(place);
    this.trace('stuck', { ...place });
    console.log(
      `  ↯ stuck by ${place.target} at (${place.x.toFixed(1)}, ${place.y.toFixed(1)}, ${place.z.toFixed(1)}) on ${place.island}: ${place.how}`,
    );
  }

  played(puzzle: string): void {
    if (this.current && !this.current.puzzles.includes(puzzle)) this.current.puzzles.push(puzzle);
  }

  hasPlayed(puzzle: string): boolean {
    return !!this.current?.puzzles.includes(puzzle);
  }

  shotPath(name: string): string {
    const safe = name.replace(/[^\w.-]+/g, '_').slice(0, 60);
    return join(this.dir, 'shots', `${String(++this.shots).padStart(3, '0')}-${safe}.png`);
  }

  log(line: string): void {
    appendFileSync(join(this.dir, 'console.log'), `${line}\n`);
  }

  get failed(): boolean {
    return this.cases.some((c) => c.failures.length > 0);
  }

  /** Writes `summary.json` and `junit.xml`; `extra` goes into the summary as it is. */
  finish(extra: Record<string, unknown>): void {
    const summary = {
      ms: Date.now() - this.t0,
      passed: !this.failed,
      cases: this.cases,
      ...extra,
    };
    writeFileSync(join(this.dir, 'summary.json'), `${JSON.stringify(summary, null, 2)}\n`);
    writeFileSync(join(this.dir, 'junit.xml'), junit(this.cases));
  }

  private orphan(): CaseResult {
    this.begin('setup', 'runner');
    return this.current!;
  }
}

const xml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function junit(cases: readonly CaseResult[]): string {
  const failures = cases.filter((c) => c.failures.length).length;
  const body = cases
    .map((c) => {
      const open = `  <testcase classname="playtest.${xml(c.island)}" name="${xml(c.name)}" time="${(c.ms / 1000).toFixed(1)}"`;
      if (!c.failures.length) return `${open}/>`;
      const text = c.failures.map((f) => `${f.at}: ${f.message}`).join('\n');
      return `${open}>\n    <failure message="${xml(c.failures[0]!.message)}">${xml(text)}</failure>\n  </testcase>`;
    })
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<testsuite name="playtest" tests="${cases.length}" failures="${failures}">\n${body}\n</testsuite>\n`;
}
