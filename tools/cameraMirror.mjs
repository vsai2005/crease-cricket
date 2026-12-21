// Run against a local Vite preview. Drive the stadium pose and gaze passes
// synchronously so the game's animation loop cannot replace the generated pose.
import { chromium, expect } from '@playwright/test';

const browser = await chromium.launch({
  channel: 'chrome', args: ['--enable-unsafe-swiftshader', '--use-fake-device-for-media-stream'],
});
try {
  const page = await browser.newPage({ viewport: { width: 900, height: 600 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async () => { throw Error('Camera disabled by test'); };
  });
  const port = Number(process.env.PORT || 4173);
  await page.goto(`http://127.0.0.1:${port}/?gfx=performance&probe=1`);
  await page.getByRole('button', { name: /Quick match/i }).first().click({ timeout: 120000 });
  await page.waitForFunction(() => !!window.__arena?.batter?.rig, null, { timeout: 90000 });
  const results = await page.evaluate(() => {
    const arena = window.__arena, rig = arena.batter.rig;
    const ready = window.__engine.current.getSnapshot();
    const rest = () => rig.restRootQuat('Head').clone();
    arena.setLiveBat({ grip: { x: -.35, y: 1, z: 9.18 }, tip: { x: -.45, y: .2, z: 9 } });
    arena.lastDt = 1 / 30;
    arena.ball.position.set(-1, .8, 6);
    return [ready, { ...ready, stage: 'delivery', phase: 'bowling' }].flatMap(snapshot =>
      ['tracked', 'estimated', 'lost', 'tracked'].map(headState => {
        arena.setLiveBody({
          root: { x: 0, y: 0, z: 0 }, wrists: [null, null], feet: [null, null],
          hipsTurn: -.9, shouldersTurn: -.7, leanFwd: .15, leanSide: 0, drop: .08,
          headYaw: .35, headPitch: 0, headRoll: 0, headState,
        });
        for (let i = 0; i < 35; i++) {
          arena.poseAll('straight', 0, snapshot);
          arena.aimPlayers(snapshot, 1 / 30);
        }
        const desired = rig.toWorldQuat(rest().setFromAxisAngle({ x: 0, y: 1, z: 0 }, .35).multiply(rest()));
        const errorRad = rig.b('Head').getWorldQuaternion(rest()).angleTo(desired);
        return { stage: snapshot.stage, headState, errorRad };
      }));
  });
  console.table(results);
  const shifts = await page.evaluate(() => {
    const arena = window.__arena, rig = arena.batter.rig;
    const snapshot = window.__engine.current.getSnapshot();
    arena.setLiveBat({ grip: { x: -.65, y: 1.24, z: 9.2 }, tip: { x: -.65, y: .5, z: 9.2 } });
    const sample = weight => {
      arena.setLiveBody({
        root: { x: 0, y: 0, z: 0 }, wrists: [null, null],
        feet: [{ x: -.22, y: 0, z: 0 }, { x: .22, y: 0, z: 0 }], planted: [true, true], weight,
        hipsTurn: 0, shouldersTurn: 0, leanFwd: .08, leanSide: 0, drop: .12,
        headYaw: 0, headPitch: 0, headRoll: 0, headState: 'tracked',
      });
      for (let i = 0; i < 30; i++) arena.poseAll('straight', 0, snapshot);
      const pos = name => rig.b(name).getWorldPosition(rig.root.position.clone());
      return { hip: pos('pelvis'), left: pos('foot_l'), right: pos('foot_r'), bat: arena.batPivot.position.clone() };
    };
    const base = sample(.5);
    return [0, 1, .5].map(weight => {
      const pose = sample(weight);
      return { weight, shift: pose.hip.x - base.hip.x, bat: pose.bat.distanceTo(base.bat),
        slide: Math.max(pose.left.distanceTo(base.left), pose.right.distanceTo(base.right)) };
    });
  });
  console.table(shifts);
  for (const { weight, shift, bat, slide } of shifts) {
    expect(shift).toBeCloseTo((2 * weight - 1) * .03, 3);
    expect(bat).toBeLessThan(.0001);
    expect(slide).toBeLessThan(.001);
  }
  // First 5 cm of a released step, still inside the ordinary foot-lock
  // hysteresis radius. The live tracker has already decided to lift.
  const step = await page.evaluate(() => {
    const arena = window.__arena, rig = arena.batter.rig;
    const snapshot = window.__engine.current.getSnapshot();
    const pos = name => rig.b(name).getWorldPosition(rig.root.position.clone());
    const before = pos('foot_l'), other = pos('foot_r');
    arena.setLiveBody({ ...arena.liveBody, planted: [false, true], feet: [
      { x: -.27, y: .035, z: 0 }, { x: .22, y: 0, z: 0 },
    ] });
    arena.poseAll('straight', 0, snapshot);
    const after = pos('foot_l');
    return { travel: before.x-after.x, lift: after.y-before.y, drift: pos('foot_r').distanceTo(other) };
  });
  console.log('First step',step);
  expect(step.travel).toBeCloseTo(.05, 3);
  expect(step.lift).toBeCloseTo(.035, 3);
  expect(step.drift).toBeLessThan(.001);
  expect(errors).toEqual([]);
  for (const { headState, errorRad } of results) {
    if (headState === 'lost') expect(errorRad).toBeGreaterThan(.1);
    else expect(errorRad).toBeLessThan(.001);
  }
} finally {
  await browser.close();
}
