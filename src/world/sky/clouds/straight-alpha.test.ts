import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { SKY_KEYS } from './BakedPanorama';
import { multipliesAlpha, opaqueWebp } from './straight-alpha';

describe('the clouds’ colours without their alpha', () => {
  it('are the same colours, bit for bit, in every baked sky', async () => {
    for (const { name } of SKY_KEYS) {
      const file = readFileSync(`public/sky/clouds-${name}.webp`);
      const opaque = opaqueWebp(new Uint8Array(file).buffer);
      const [a, b] = await Promise.all([
        sharp(file).removeAlpha().raw().toBuffer(),
        sharp(opaque).raw().toBuffer({ resolveWithObject: true }),
      ]);
      expect(b.info, name).toMatchObject({ width: 4096, height: 1024, channels: 3 });
      expect(a.equals(b.data), name).toBe(true);
    }
  });

  it('are wanted on every iOS browser and Safari, not on Chrome', () => {
    const ios =
      'Mozilla/5.0 (iPhone; CPU iPhone OS 27_3_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) ';
    expect(multipliesAlpha(`${ios}EdgiOS/159.0 Version/27.0 Mobile/15E148 Safari/604.1`)).toBe(true);
    expect(multipliesAlpha(`${ios}CriOS/140.0 Mobile/15E148 Safari/604.1`)).toBe(true);
    const mac = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/';
    expect(multipliesAlpha(`${mac}605.1.15 (KHTML, like Gecko) Version/27.0 Safari/605.1.15`)).toBe(true);
    expect(multipliesAlpha(`${mac}537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0`)).toBe(
      false,
    );
    expect(multipliesAlpha('Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0')).toBe(
      false,
    );
  });
});
