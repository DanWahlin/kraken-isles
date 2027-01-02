// Shared command-line parts of course:improve and course:visuals.
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { checkDraft, type Draft } from '../topic';
import { project } from '../projects';

export const read = (path: string): unknown => JSON.parse(readFileSync(path, 'utf8'));

export const COURSE_OPTIONS = {
  topic: { type: 'string' },
  project: { type: 'string' },
  workspace: { type: 'string', default: 'tmp/studio' },
  benchmark: { type: 'string' },
  learners: { type: 'string', default: '3' },
  budget: { type: 'string', default: '6000000' },
  concurrency: { type: 'string', default: '6' },
  out: { type: 'string' },
} as const;

export function counter(values: Record<string, unknown>) {
  return (name: string, min: number, max: number) => {
    const n = Number(values[name]);
    if (!Number.isInteger(n) || n < min || n > max)
      throw new Error(`--${name} must be a whole number from ${min} to ${max}.`);
    return n;
  };
}

/** The course from --topic or --project, and its benchmark from --benchmark or the project's saved one. */
export function loadCourse(
  values: { topic?: string; project?: string; workspace?: string; benchmark?: string },
  usage: string,
  needBenchmark = true,
) {
  if (!values.topic === !values.project) throw new Error(usage);
  const workspace = resolve(values.workspace ?? 'tmp/studio');
  const course = values.project ? project(workspace, values.project) : null;
  const draft: unknown = course ? course.current().draft : read(values.topic!);
  if (!draft) throw new Error('This project has no lessons.');
  checkDraft(draft);
  const saved = course?.file('benchmark');
  const path = values.benchmark ?? (saved && existsSync(saved) ? saved : undefined);
  if (!path && needBenchmark)
    throw new Error('Supply --benchmark, or save one in the project with course_save_benchmark.');
  return { draft: draft as Draft, workspace, benchmark: path ? read(path) : null };
}

export const outFolder = (out: string | undefined, kind: string, draft: Draft) =>
  resolve(out ?? join('tmp', kind, `${draft.brief.id}-${new Date().toISOString().replace(/[:.]/g, '-')}`));
