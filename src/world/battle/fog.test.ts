import { expect, it } from 'vitest';
import { TIERS } from '../../engine/quality';
import { FogBank } from './fog';

it('draws nothing until a bank forms, nor once it’s cleared', () => {
  const fog = new FogBank(TIERS.low);
  fog.update(0.016, 5, 0, 0);
  expect(fog.mesh.visible).toBe(false);
  fog.form(0, 0, 0, 200, 1, 5, () => 0.5);
  fog.update(0.016, 9, 0, 0);
  expect(fog.mesh.visible).toBe(true);
  fog.clear();
  fog.update(0.016, 9, 0, 0);
  expect(fog.mesh.visible).toBe(false);
  fog.release();
});
