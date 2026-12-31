import type { Document } from './projects';

export function slug(title: string) {
  return (
    title
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^[^a-z]+/, '')
      .slice(0, 50)
      .replace(/-$/, '') || 'course'
  );
}

export function titledCourse(doc: Document, title: string, duplicate: boolean) {
  const copy = structuredClone(doc);
  const meta = duplicate ? { title, id: slug(title), version: 1 } : { title };
  if (duplicate) delete copy.reviewed;
  Object.assign(copy.brief, meta);
  if (copy.draft) Object.assign(copy.draft.brief, meta);
  return copy;
}

export function keepReviewed(prev: Document, next: Document) {
  if (!next.reviewed?.length) return;
  next.reviewed = next.reviewed.filter((id) => {
    const i = next.draft?.lessons.findIndex((l) => l.island === id) ?? -1;
    return (
      i >= 0 &&
      JSON.stringify([next.brief.route[i], next.draft?.lessons[i], i === 0 && next.draft?.briefing]) ===
        JSON.stringify([prev.brief.route[i], prev.draft?.lessons[i], i === 0 && prev.draft?.briefing])
    );
  });
}
