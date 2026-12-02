/**
 * Layer 0 of the playtests (docs/specs/PLAYTESTS.md §7): every course pack's play graph, checked
 * without a browser. The content checks (tools/content/check.ts) prove each id resolves; these prove a
 * player can get through: the compass always has somewhere to point, every quest that doesn't begin
 * at `start` is moved there by something, every puzzle plays on the island its quest is on, and every
 * battle sails a passage the course has.
 */
import { readdirSync, existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { SHIP_TARGET } from '../../src/game/compass-goals';
import { courseModel } from './lib/course-model';
import type { CourseConfig } from './lib/play-island';
import { namesStep, owns } from './lib/solvers/common';
import { MECHANICS_WITH_SOLVERS } from './lib/solvers/index';
import { readCoursePack, ROOT } from '../course-pack/read';

const COURSES = readdirSync(join(ROOT, 'courses')).filter((d) =>
  existsSync(join(ROOT, 'courses', d, 'course.json')),
);

describe.each(COURSES)('%s', (id) => {
  const m = courseModel(readCoursePack(id));

  test('every step the tracker shows has a compass target', () => {
    const missing = m
      .allSteps()
      .filter((s) => !s.target || s.target.ids.length === 0)
      .map((s) => `${s.island} ${s.quest}:${s.step}`);
    expect(missing).toEqual([]);
  });

  test('a quest that begins past `start` is moved there by a script or a puzzle', () => {
    const stranded: string[] = [];
    for (const i of m.islands) {
      for (const d of i.quests) {
        const first = m.steps(d)[0]!;
        if (first === 'start') continue;
        const byScript = i.scripted.some((s) => s.quest === d.id && s.step === first);
        const byPuzzle = m.puzzlesOn(i.id).some((p) => p.quest === d.id && p.steps.includes(first));
        if (!byScript && !byPuzzle) stranded.push(`${i.id} ${d.id}:${first}`);
      }
    }
    expect(stranded).toEqual([]);
  });

  test('each island’s main quests lead the compass from the first step to the ship', () => {
    for (const i of m.islands) {
      const q: Record<string, string> = {};
      const blank: string[] = [];
      for (let guard = 0; guard < 500; guard++) {
        const c = m.current(i.id, q);
        if (!c) break;
        const d = i.main.find((x) => x.id === c.id)!;
        const order = m.steps(d);
        // The game moves an unstarted quest to its first step (the check above proves something does).
        if (!(c.id in q) && order[0] !== 'start') q[c.id] = order[0]!;
        if (!m.mainTarget(i.id, q)) blank.push(`${c.id}:${q[c.id] ?? 'start'}`);
        q[c.id] = order[order.indexOf(q[c.id] ?? 'start') + 1]!;
      }
      expect(blank, i.id).toEqual([]);
      expect(m.mainTarget(i.id, q), i.id).toBe(SHIP_TARGET);
    }
  });

  test('every puzzle is on one of the course’s islands, with its quest on that island', () => {
    const wrong: string[] = [];
    const islands = new Set(m.islands.map((i) => i.id));
    for (const p of m.puzzles.filter((x) => !x.disabled)) {
      if (!p.island || !islands.has(p.island)) wrong.push(`${p.name}: on ${p.island ?? 'no island'}`);
      else if (p.quest && !m.island(p.island).quests.some((d) => d.id === p.quest))
        wrong.push(`${p.name}: ${p.quest} isn't a quest of ${p.island}`);
      for (const s of p.steps) {
        const d = p.quest ? m.island(p.island ?? '').quests.find((x) => x.id === p.quest) : undefined;
        if (d && !Object.hasOwn(d.steps, s)) wrong.push(`${p.name}: ${p.quest} has no step "${s}"`);
      }
    }
    expect(wrong).toEqual([]);
  });

  test('every battle sails between two of the course’s islands, one after the other', () => {
    const passages = m.islands.slice(1).map((to, k) => `passage-${m.islands[k]!.id}-${to.id}`);
    const wrong: string[] = [];
    for (const b of m.battles) {
      if (!passages.includes(b.name))
        wrong.push(`${b.name}: not a passage of the course (${passages.join(', ')})`);
      for (const w of b.waves)
        if (!(m.quizzes[b.chapter] ?? []).includes(w.quiz))
          wrong.push(`${b.name}: ${w.quiz} isn't in ${b.chapter}`);
    }
    expect(wrong).toEqual([]);
  });

  test('every app task belongs to a quest of the course', () => {
    const quests = new Set(m.islands.flatMap((i) => i.quests.map((d) => d.id)));
    expect(m.appTasks.filter((t) => t.quest !== null && !quests.has(t.quest)).map((t) => t.id)).toEqual([]);
  });

  test('every circuit lap plays in a step its quest has, on the puzzle’s island', () => {
    const wrong: string[] = [];
    for (const p of m.puzzles.filter((x) => x.circuit && !x.disabled)) {
      if (!p.laps.length) wrong.push(`${p.name}: no laps`);
      for (const l of p.laps) {
        const d = m.island(p.island ?? '').quests.find((x) => x.id === l.quest);
        if (!d) wrong.push(`${p.name} ${l.id}: ${l.quest} isn't a quest of ${p.island}`);
        else {
          for (const s of [l.step, l.solved])
            if (!Object.hasOwn(d.steps, s)) wrong.push(`${p.name} ${l.id}: ${l.quest} has no step "${s}"`);
          for (const s of Object.keys(d.steps))
            if (owns(p, l.quest, s) && !namesStep(p, l.quest, s))
              wrong.push(`${p.name} ${l.id}: owns ${l.quest}:${s}, a step it doesn't name`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  test('every lesson practice plays in a step its quest has, on the puzzle’s island', () => {
    const wrong: string[] = [];
    for (const p of m.puzzles.filter((x) => x.practices.length && !x.disabled)) {
      for (const pr of p.practices) {
        const d = m.island(p.island ?? '').quests.find((x) => x.id === pr.quest);
        if (!d) wrong.push(`${p.name}: ${pr.quest} isn't a quest of ${p.island}`);
        else
          for (const s of [pr.step, pr.done])
            if (s && !Object.hasOwn(d.steps, s)) wrong.push(`${p.name}: ${pr.quest} has no step "${s}"`);
        if (pr.done && owns(p, pr.quest, pr.done))
          wrong.push(`${p.name}: owns ${pr.quest}:${pr.done}, the teacher's step`);
      }
    }
    expect(wrong).toEqual([]);
  });

  test('every circuit station can be answered from its file', () => {
    const stuck: string[] = [];
    for (const s of m.stations) {
      const at = `${s.puzzle} ${s.lap}/${s.id}`;
      if ((s.kind === 'choose' || s.kind === 'seal') && !s.right.length) stuck.push(`${at}: no right option`);
      if (s.kind === 'dial' && s.positions.filter((p) => p.right).length !== 1)
        stuck.push(`${at}: no one right position`);
      if (s.kind === 'tiles' && !s.sticks.length) stuck.push(`${at}: no tile sticks`);
    }
    expect(stuck).toEqual([]);
  });

  test('every quest puzzle is of a mechanic the playtests can solve', () => {
    const unsolved = m.puzzles
      .filter(
        (p) => p.quest && !p.disabled && !(MECHANICS_WITH_SOLVERS as readonly string[]).includes(p.mechanic),
      )
      .map((p) => `${p.name}: ${p.mechanic}`);
    expect(unsolved).toEqual([]);
  });

  test('the course has a playtest config whose ids are the course’s', () => {
    const file = join(import.meta.dirname, 'courses', `${id}.json`);
    expect(existsSync(file), `tools/playtest/courses/${id}.json`).toBe(true);
    const cfg = JSON.parse(readFileSync(file, 'utf8')) as CourseConfig;
    const tasks = new Set(m.appTasks.map((t) => t.id));
    const quizzes = new Set(Object.values(m.quizzes).flat());
    expect(cfg.cardLater.filter((t) => !tasks.has(t))).toEqual([]);
    expect(cfg.wrongOnce.filter((q) => !quizzes.has(q))).toEqual([]);
    expect(cfg.fork.length).toBeGreaterThan(0);
  });
});
