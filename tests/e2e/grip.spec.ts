// Realistic players plan step 3: both hands on the handle every frame. The top hand carries the bat (zero error by
// construction); the bottom hand's grip socket must stay within 2 cm of its handle point through every batting clip.
// Run: npx playwright test tests/e2e/grip.spec.ts (dev server, see playwright.config).
import grip from '../../tools/cricket/batting_grip.json' with {type:'json'};
import { expect, test } from '@playwright/test';

test('bottom hand within 2 cm of the handle on every frame of every batting clip', async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto('/?seed=2026&gfx=performance&dscale=0');
  await page.waitForFunction(() => (window as any).__arena?.umpires?.length, null, { timeout: 180_000 });
  await page.evaluate(async () => { await (window as any).__arena.ready; });
  const worst: Record<string, number> = {};
  const right:number[][]=[];
  for (const hand of ['right','left'] as const) {
    await page.evaluate(h=>(window as any).__arena.setHandedness(h),hand);
    for (const shot of ['stance','straight', 'cover', 'pull', 'sweep', 'defend', 'loft', 'cut', 'backdefend', 'leave']) {
      let max = 0;
      for (let i = 0; i <= 30; i++) {
        await page.evaluate(([s, k]) => { (window as any).__arena.debug = { pos: [3, 1.5, 7], look: [-0.6, 1, 9.5], leaveT: s === 'leave' ? Number(k)*1.1 : undefined, shot: s==='stance'?'straight':s, progress: s==='stance'?0:k }; }, [shot, i / 30] as const);
        await page.evaluate(() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))));
        const sample=await page.evaluate(g => {
          const a=(window as any).__arena, pivot=a.batPivot, V=pivot.position.constructor;
          const socket=a.batter.rig.b('Socket_BatGrip').getWorldPosition(new V());
          const angle=g.bottomAngle*Math.PI/180;
          const y=g.handleEnd-g.gloveHalfWidth-g.gloveClearance-g.spacing;
          const target=pivot.localToWorld(new V(-g.palmRadius*Math.sin(angle),y,-g.palmRadius*Math.cos(angle)));
          const joints=['pelvis','spine_03','Head','foot_l','foot_r','hand_l','hand_r'].map(n=>a.batter.rig.b(n).getWorldPosition(new V()));
          joints.push(pivot.localToWorld(new V(0,-.78,0)));
          return {error:socket.distanceTo(target),pose:joints.flatMap(v=>[v.x,v.y,v.z]) as number[]};
        },grip);
        max=Math.max(max,sample.error);
        if(shot!=='stance'&&i>0&&!(shot==='leave'&&i===30)){
          if(hand==='right')right.push(sample.pose);
          else{
            const reference=right.shift()!;
            const error=Math.max(...sample.pose.map((v,j)=>Math.abs(v-(j%3===0?-1:1)*reference[j])));
            expect(error,shot+' mirrored joints and toe '+i).toBeLessThan(.0001);
          }
        }
      }
      worst[hand+' '+shot] = max;
    }
  }
  console.log(worst);
  test.info().annotations.push({ type: 'grip', description: JSON.stringify(worst) });
  for (const [shot, e] of Object.entries(worst)) expect(e, shot).toBeLessThan(0.02);
});
