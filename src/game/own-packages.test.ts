import { describe, expect, it } from 'vitest';
import { OWN_PACKAGES_KEY, OWN_PACKAGES_MAX, readOwnPackageUrls, writeOwnPackageUrls } from './own-packages';

function memory() {
  const m = new Map<string, string>();
  return {
    m,
    getItem: (k: string) => m.get(k) ?? null,
    setItem: (k: string, v: string) => void m.set(k, v),
    removeItem: (k: string) => void m.delete(k),
  };
}

describe('the packages a player added (only their URLs)', () => {
  it('reads nothing from missing, broken or wrong-shaped storage', () => {
    const s = memory();
    expect(readOwnPackageUrls(null)).toEqual([]);
    expect(readOwnPackageUrls(s)).toEqual([]);
    s.m.set(OWN_PACKAGES_KEY, '{not json');
    expect(readOwnPackageUrls(s)).toEqual([]);
    s.m.set(OWN_PACKAGES_KEY, JSON.stringify({ url: 'https://a.test/' }));
    expect(readOwnPackageUrls(s)).toEqual([]);
  });

  it('keeps the URLs in order, without repeats, blanks or non-strings, up to the cap', () => {
    const s = memory();
    s.m.set(
      OWN_PACKAGES_KEY,
      JSON.stringify(['https://a.test/', 3, '', 'https://b.test/', 'https://a.test/']),
    );
    expect(readOwnPackageUrls(s)).toEqual(['https://a.test/', 'https://b.test/']);
    const many = Array.from({ length: OWN_PACKAGES_MAX + 4 }, (_, i) => `https://c${i}.test/`);
    expect(writeOwnPackageUrls(s, many)).toBe(true);
    expect(readOwnPackageUrls(s)).toEqual(many.slice(0, OWN_PACKAGES_MAX));
  });

  it('removes the key when the list is empty, and says when the browser won’t keep it', () => {
    const s = memory();
    writeOwnPackageUrls(s, ['https://a.test/']);
    expect(writeOwnPackageUrls(s, [])).toBe(true);
    expect(s.m.has(OWN_PACKAGES_KEY)).toBe(false);
    expect(writeOwnPackageUrls(null, ['https://a.test/'])).toBe(false);
    const full = {
      ...memory(),
      setItem: () => {
        throw new Error('QuotaExceededError');
      },
    };
    expect(writeOwnPackageUrls(full, ['https://a.test/'])).toBe(false);
  });
});
