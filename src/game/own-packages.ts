import { STORAGE_PREFIX } from './storage-rename';

/**
 * The course packages a player added by URL ("Add a course", docs/specs/COURSE-PACKS.md §8). The
 * browser keeps only the URLs: the packages' files stay on their hosts and load from there each visit.
 * It reads only storage, so boot can ask before the course catalog loads.
 */
export const OWN_PACKAGES_KEY = `${STORAGE_PREFIX}packages.v1`;

/** As many as a site's catalog lists. */
export const OWN_PACKAGES_MAX = 16;

interface UrlStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

/** The kept URLs, in the order they were added; anything unreadable is dropped. */
export function readOwnPackageUrls(storage: UrlStorage | null): string[] {
  try {
    const raw: unknown = JSON.parse(storage?.getItem(OWN_PACKAGES_KEY) ?? '[]');
    if (!Array.isArray(raw)) return [];
    const urls = raw.filter((u): u is string => typeof u === 'string' && u.length > 0);
    return [...new Set(urls)].slice(0, OWN_PACKAGES_MAX);
  } catch {
    return [];
  }
}

/** Keeps the URLs (none: the key is removed). False when the browser won't keep them (private mode). */
export function writeOwnPackageUrls(storage: UrlStorage | null, urls: readonly string[]): boolean {
  if (!storage) return false;
  try {
    const kept = [...new Set(urls)].slice(0, OWN_PACKAGES_MAX);
    if (kept.length) storage.setItem(OWN_PACKAGES_KEY, JSON.stringify(kept));
    else storage.removeItem(OWN_PACKAGES_KEY);
    return true;
  } catch {
    return false;
  }
}
