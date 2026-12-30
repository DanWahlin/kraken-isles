import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { UPRIGHT_PHONE } from './upright';

it('covers the page by the same rule that holds the game', () => {
  const page = readFileSync(new URL('../../index.html', import.meta.url), 'utf8').replace(/\s+/g, ' ');
  expect(page).toContain(`@media ${UPRIGHT_PHONE} { #turn {`);
});
