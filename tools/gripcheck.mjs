// Geometry checks for the drawn grip. Requires the dev server on :45173 and the rebuilt batter asset.
import { chromium } from '@playwright/test';

const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
try {
  const page = await browser.newPage({ viewport: { width: 640, height: 360 } });
  await page.goto('http://127.0.0.1:45173/?seed=2026');
  await page.waitForFunction(() => window.__arena?.batter && window.__snap, null, { timeout: 120000 });
  const { rows, failures } = await page.evaluate(async () => {
    const { BATTING_GRIP: grip, gripFrame } = await import('/apps/web/src/battingGrip.ts');
    const { BATTING_CONTACT_PROGRESS } = await import('/packages/animation/index.ts');
    const a = window.__arena, { rig, root } = a.batter, bp = a.batPivot;
    const V = root.position.constructor, Q = root.quaternion.constructor;
    const p = name => rig.b(name).getWorldPosition(new V());
    const deg = r => r * 180 / Math.PI;
    const rows = [], failures = [];
    const range = (value, lo, hi) => value >= lo - 1e-5 && value <= hi + 1e-5;
    const worldPoint = v => ({ x: v.x, y: v.y, z: v.z });
    const snapshot = { ...window.__snap, phase: 'ready', stage: 'ready', runners: undefined };

    function inspect(label, hand, trackedGrip) {
      const q = bp.getWorldQuaternion(new Q()), origin = bp.getWorldPosition(new V());
      const up = new V(0, 1, 0).applyQuaternion(q);
      const spine = new V(0, 0, -1).applyQuaternion(q);
      const outside = new V(hand === 'right' ? -1 : 1, 0, 0).applyQuaternion(q);
      const topSide = hand === 'right' ? 'l' : 'r', botSide = topSide === 'l' ? 'r' : 'l';
      const radial = v => v.addScaledVector(up, -v.dot(up));
      const grab = side => p(side === 'l' ? 'Socket_BatGrip_L' : 'Socket_BatGrip');
      const top = grab(topSide), bot = grab(botSide);
      const axial = top.clone().sub(bot).dot(up);
      const topGlove = Math.max(...['thumb_01', 'thumb_02', 'thumb_03', 'index_01', 'index_02', 'index_03', 'pinky_01']
        .map(joint => p(`${joint}_${topSide}`).sub(origin).dot(up))) + grip.glovePadding;
      const clearance = grip.handleEnd - topGlove;
      const opposition = deg(radial(rig.palmNormal(topSide)).angleTo(radial(rig.palmNormal(botSide))));
      // The hand frame gives the cross-section heading of the thumb/index web. CMC opposition is checked independently.
      const measure = (side, point, isTop) => {
        const v = radial(rig.palmNormal(side)).multiplyScalar(isTop ? 1 : -1);
        const thumb = rig.b(`thumb_01_${side}`);
        const rest = rig.restRootQuat(`hand_${side}`).clone().invert().multiply(rig.restRootQuat(thumb.name));
        const wrap = deg(rest.angleTo(thumb.quaternion));
        const wanted = origin.clone().add(gripFrame(q, topSide, isTop).offset);
        return {
          radial: radial(point.clone().sub(origin)).length(),
          v: deg(Math.atan2(v.dot(outside), v.dot(spine))),
          wrap, thumbReach: radial(p(`thumb_03_${side}`).sub(origin)).length(), seat: point.distanceTo(wanted),
        };
      };
      const upper = measure(topSide, top, true), lower = measure(botSide, bot, false);
      const batError = trackedGrip ? trackedGrip.distanceTo(origin.clone().addScaledVector(up, grip.physicsGripY)) : 0;
      const entry = { label, hand, axial, opposition, clearance, upper, lower, batError };
      rows.push(entry);
      if (!range(axial, .08, .10) || !range(opposition, 140, 180) || !range(clearance, .01, .03)
          || !range(upper.v, 15, 45) || !range(lower.v, 5, 35) || batError > .0001
          || [upper, lower].some(x => x.radial > .025 || x.wrap < deg(grip.thumbOppositionMin) || x.thumbReach > .035 || x.seat > .01)) failures.push(entry);
    }

    if (!a.batActions.has('Stance')) failures.push('Missing rebuilt Stance clip');
    for (const hand of ['right', 'left']) {
      const h = hand === 'right' ? 1 : -1;
      a.setHandedness(hand);
      a.poseAll('straight', 0, snapshot);
      inspect('stance', hand);
      for (const shot of ['straight', 'cover', 'pull', 'sweep', 'defend', 'loft']) {
        if (hand === 'right' && !a.batActions.has(shot)) failures.push(`Missing Shot_${shot}`);
        a.poseAll(shot, BATTING_CONTACT_PROGRESS, snapshot);
        inspect(`Shot_${shot} contact`, hand);
      }
      const tracked = new V(-.29 * h, 1.10, 9.15);
      const tip = tracked.clone().add(new V(.12 * h, -.81, -.12));
      a.setLiveBat({ grip: worldPoint(tracked), tip: worldPoint(tip) });
      a.poseAll('straight', 0, snapshot);
      inspect('live', hand, tracked);
      a.setLiveBody({
        root: { x: 0, y: 0, z: 0 }, hipsTurn: -.9 * h, shouldersTurn: -1.1 * h, drop: .1,
        leanFwd: .2, leanSide: 0, headYaw: 0, headPitch: 0, headRoll: 0, feet: [null, null], wrists: [null, null],
      });
      a.poseAll('straight', 0, snapshot);
      inspect('body', hand, tracked);
      a.setLiveBat(null);
      a.setLiveBody(null);
    }
    return { rows, failures };
  });
  console.log(JSON.stringify({ rows, failures }, null, 2));
  if (failures.length) process.exitCode = 1;
} finally {
  await browser.close();
}
