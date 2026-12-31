import type { Group } from './commands';

function index(key: string, size: number, insert = false) {
  const n = Number(key);
  if (!/^(0|[1-9]\d*)$/.test(key) || n > size || (!insert && n === size))
    throw new Error(`Invalid list position: ${key}`);
  return n;
}

/** Return the value at this step, not the value before earlier edits moved list entries. */
export function applyEdit(root: Record<string, unknown>, edit: Group['edits'][number]) {
  const keys = edit.path.split('/');
  if (
    keys.shift() !== '' ||
    !['brief', 'briefing', 'lessons', 'voices'].includes(keys[0]) ||
    keys.some((k) => !k || ['__proto__', 'prototype', 'constructor'].includes(k))
  )
    throw new Error(`Invalid field: ${edit.path}`);
  const key = keys.pop()!;
  let parent: unknown = root;
  for (const part of keys) {
    if (!parent || typeof parent !== 'object' || !Object.hasOwn(parent, part))
      throw new Error(`Missing field in ${edit.path}`);
    parent = Array.isArray(parent)
      ? parent[index(part, parent.length)]
      : (parent as Record<string, unknown>)[part];
  }
  if (Array.isArray(parent)) {
    const i = index(key, parent.length, edit.op === 'insert');
    const previous = parent[i];
    if (edit.op === 'insert') parent.splice(i, 0, structuredClone(edit.value));
    else if (edit.op === 'remove') parent.splice(i, 1);
    else if (edit.op === 'move') {
      index(String(edit.to), parent.length);
      parent.splice(edit.to, 0, parent.splice(i, 1)[0]);
    } else parent[i] = structuredClone(edit.value);
    return previous;
  }
  if (!parent || typeof parent !== 'object') throw new Error(`Missing parent at ${edit.path}`);
  const object = parent as Record<string, unknown>;
  const previous = Object.hasOwn(object, key) ? object[key] : undefined;
  if (edit.op === 'set') object[key] = structuredClone(edit.value);
  else if (edit.op === 'remove' && previous !== undefined) delete object[key];
  else throw new Error(`Expected a list or existing field at ${edit.path}`);
  return previous;
}
