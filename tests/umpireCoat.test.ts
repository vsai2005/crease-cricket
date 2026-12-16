import {expect,it} from 'vitest';
import {coatPhase,UmpireCoat} from '../apps/web/src/render/umpireCoat';

it('uses a separate open panel and transfers it only after the offer',()=>{
  const {mesh}=new UmpireCoat();
  expect(mesh.name).toBe('Umpire_Jacket');
  expect(mesh.geometry.index!.count/3).toBeLessThan(2200);
  expect(coatPhase(0).remove).toBe(0);
  expect(coatPhase(1.6)).toMatchObject({remove:1,offer:0,transfer:0});
  expect(coatPhase(2.45)).toMatchObject({offer:1,transfer:0});
  expect(coatPhase(3.5)).toMatchObject({transfer:1,lower:1});
});
