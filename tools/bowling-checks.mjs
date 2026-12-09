// The same exact-frame checks serve the strip and release probes.
export async function checkBowling(page, procedural = false) {
  return page.evaluate(async procedural => {
    const { BOWLERS, bowlingTimeline, bowlerApproach, releasePoint, BOWL_CLIP_RELEASE } =
      await import('/packages/cricket/bowling.ts');
    const { default: frames } = await import('/tools/cricket/bowling_timing.json');
    const a = window.__arena, { rig, root } = a.bowler;
    const V = root.position.constructor, Q = root.quaternion.constructor;
    const p = name => rig.b(name).getWorldPosition(new V());
    const degrees = x => x * 180 / Math.PI;
    const bend = (n1, n2, n3) => degrees(p(n1).sub(p(n2)).angleTo(p(n3).sub(p(n2))));
    const orientation = name => root.getWorldQuaternion(new Q()).invert()
      .multiply(rig.b(name).getWorldQuaternion(new Q())).multiply(rig.restRootQuat(name).clone().invert());
    const heading = name => {
      const v = new V(0, 0, 1).applyQuaternion(orientation(name));
      return degrees(Math.atan2(v.x, v.z));
    };
    const groundGap = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    const rows = [], failures = [];
    for (const key of ['swing', 'express', 'offspin', 'legspin']) {
      const bowler = BOWLERS[key], { style } = bowler, tl = bowlingTimeline(bowler), release = releasePoint(bowler);
      const isPace = style === 'pace', clip = isPace ? 'Bowl' : 'Bowl_Spin';
      if (!procedural && !a.bowlActions.has(clip)) failures.push(`Missing ${clip}`);
      const bfc = (isPace ? frames.fastBfc : frames.spinBfc) / frames.fps;
      const ffc = (isPace ? frames.fastFfc : frames.spinFfc) / frames.fps;
      a.calibrateBowler(release.y, style);
      const rootAtRelease = new V(release.x - a.bowlerOffset.x, 0, release.z - a.bowlerOffset.z);
      const sample = (t, pin) => {
        root.position.copy(rootAtRelease);
        root.position.z += bowlerApproach(tl, tl.runup + t / BOWL_CLIP_RELEASE * tl.action).offset;
        root.rotation.set(0, 0, 0);
        root.updateMatrixWorld(true);
        a.poseBowlerAt(t, style);
        if (pin) a.pinBowlerFoot(t, style, rootAtRelease);
        root.updateMatrixWorld(true);
      };
      sample(ffc, false);
      const bakedPlant = p('foot_l');
      sample(ffc, true);
      const renderedPlant = p('foot_l');
      const kneeAtPlant = bend('thigh_l', 'calf_l', 'foot_l');
      const separation = heading('pelvis') - heading('spine_03');
      let rawDrift = 0, drift = 0, extension = 0, horizontal = null, previous = null, head = 0, knee = 0;
      const times = [...new Set([ffc, BOWL_CLIP_RELEASE,
        ...Array.from({ length: 1 + Math.floor((BOWL_CLIP_RELEASE - bfc) * 240) }, (_, i) => bfc + i / 240)])]
        .filter(t => t <= BOWL_CLIP_RELEASE).sort((a, b) => a - b);
      for (const t of times) {
        sample(t, false);
        if (t >= ffc) {
          rawDrift = Math.max(rawDrift, groundGap(p('foot_l'), bakedPlant));
          a.pinBowlerFoot(t, style, rootAtRelease);
          drift = Math.max(drift, groundGap(p('foot_l'), renderedPlant));
          knee = Math.max(knee, Math.abs(bend('thigh_l', 'calf_l', 'foot_l') - kneeAtPlant));
        }
        const above = p('lowerarm_r').y - p('upperarm_r').y;
        const angle = bend('upperarm_r', 'lowerarm_r', 'hand_r');
        if (horizontal === null && above >= 0) {
          const fraction = previous ? -previous.above / (above - previous.above) : 1;
          horizontal = previous ? previous.angle + (angle - previous.angle) * fraction : angle;
        }
        if (horizontal !== null) extension = Math.max(extension, angle - horizontal);
        previous = { above, angle };
        head = Math.max(head, degrees(orientation('Head').angleTo(new Q())));
      }
      sample(BOWL_CLIP_RELEASE, true);
      const hand = a.handBall.getWorldPosition(new V());
      const foot = p('foot_l');
      const row = {
        key, clip, ffc, extension, head, separation, knee, drift, rawDrift,
        heightError: hand.y - release.y, releaseXZError: Math.hypot(hand.x - release.x, hand.z - release.z),
        creaseError: foot.z - (release.z + .31), scale: root.scale.x,
      };
      rows.push(row);
      if (horizontal === null || extension > 15 || head >= 8 || drift >= .01
          || Math.abs(row.heightError) > .03 || row.releaseXZError > .001 || Math.abs(row.creaseError) > .01
          || (!procedural && (rawDrift >= .01 || knee > 15
            || separation < (isPace ? 25 : 20) || separation > (isPace ? 45 : 40)))) {
        failures.push(row);
      }
    }
    return { rows, failures };
  }, procedural);
}
