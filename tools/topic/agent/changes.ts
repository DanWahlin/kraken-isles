import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
import { checkBrief, checkDraft } from '../topic';
import { editableDocument, problem, Refusal, save, type project, type Document } from '../projects';
import type { Group } from './commands';
import { keepReviewed } from '../document';
import { applyEdit } from './edit';

type Project = ReturnType<typeof project>;
export interface Proposal {
  id: string;
  base: string;
  changes: Group[];
}

export function pending(course: Project): Proposal | null {
  const path = course.file('agent-changes');
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
}

export function candidate(course: Project, base: string, groups: Group[]): Document {
  return applyGroups(course.guard(base), groups);
}

function applyGroups(current: ReturnType<Project['current']>, groups: Group[]): Document {
  if (!current.brief) throw new Refusal(404, 'Open a saved course first.');
  const before = current.draft;
  if (current.stale) throw new Refusal(409, 'Update the existing lessons in Studio first.');
  const next: Record<string, unknown> = structuredClone({ ...before, brief: current.brief });
  for (const group of groups) for (const edit of group.edits) applyEdit(next, edit);
  const draft = Object.keys(next).length === 1 && next.brief && !before ? null : next;
  const doc = editableDocument(next.brief, draft);
  // Don't turn a complete course into a recovery draft, even with partial acceptance.
  if (before && !problem(checkDraft, before)) checkDraft(doc.draft);
  else if (!problem(checkBrief, current.brief)) checkBrief(doc.brief);
  doc.reviewed = current.reviewed;
  keepReviewed({ brief: current.brief, draft: before }, doc);
  return doc;
}

export function stage(course: Project, base: string, changes: Group[]) {
  if (pending(course))
    throw new Refusal(409, 'A proposal is already waiting. Review or discard it in Studio first.');
  const current = course.guard(base);
  // Independent groups can be approved in any order. A change to list order affects every index.
  const used: string[] = [];
  for (const group of changes) {
    const affected = group.edits.map((e) =>
      e.op !== 'set' && /\/\d+$/.test(e.path) ? e.path.slice(0, e.path.lastIndexOf('/')) : e.path,
    );
    if (
      affected.some((path) =>
        used.some((other) => `${other}/`.startsWith(path + '/') || `${path}/`.startsWith(other + '/')),
      )
    )
      throw new Error('Put changes to the same field or reordered list in one group.');
    if (changes.length > 1) applyGroups(current, [group]);
    used.push(...affected);
  }
  const doc = applyGroups(current, changes);
  if (isDeepStrictEqual(current.brief, doc.brief) && isDeepStrictEqual(current.draft, doc.draft))
    throw new Error('No changes to propose.');
  const proposal = { id: randomUUID(), base, changes };
  save(course.file('agent-changes'), proposal);
  return proposal;
}

export function selection(course: Project, id: unknown, selected: unknown) {
  const proposal = pending(course);
  if (!proposal || proposal.id !== id)
    throw new Refusal(409, 'This proposal is no longer current. Refresh Studio.');
  if (!Array.isArray(selected) || selected.some((i) => !Number.isInteger(i) || !proposal.changes[i]))
    throw new Refusal(400, 'Choose changes from the current proposal.');
  const changes = proposal.changes.filter((_, i) => selected.includes(i));
  const remaining = proposal.changes.filter((_, i) => !selected.includes(i));
  return { proposal, doc: changes.length ? candidate(course, proposal.base, changes) : null, remaining };
}

/** Only the browser review route calls this. Partial acceptance must still produce an editable course. */
export function decide(course: Project, id: unknown, selected: unknown) {
  const { proposal, doc, remaining } = selection(course, id, selected);
  if (doc) {
    course.write(proposal.base, doc);
    if (remaining.length) {
      save(course.file('agent-changes'), {
        id: randomUUID(),
        base: course.current().stamp,
        changes: remaining,
      });
      return;
    }
  }
  unlinkSync(course.file('agent-changes'));
}
