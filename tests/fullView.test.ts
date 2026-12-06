import { describe, expect, it } from 'vitest';
import { cameraModeLabel, fullViewConstraints, nativeAspect } from '../packages/motion/cameraMode';
import { inputSize } from '../packages/pose-engine/index';
import { RootEstimator } from '../packages/body-tracking/root';
import { renderPerson } from '../packages/body-tracking/synthetic3d';

describe('full camera view (Mirror plan phase 1)', () => {
  const wide = { width: { max: 1920 }, height: { max: 1080 } };
  const square = { width: { max: 640 }, height: { max: 480 } };

  it('re-applies the native 16:9 mode when the browser cropped the sensor to 4:3', () => {
    expect(nativeAspect(wide)).toBeCloseTo(16 / 9);
    const c = fullViewConstraints(wide, { width: 640, height: 480 });
    expect(c).not.toBeNull();
    expect(c!.width.ideal / c!.height.ideal).toBeCloseTo(16 / 9, 2);
    expect(c!.height.ideal).toBe(360);
  });

  it('leaves a full-view frame alone and never forces 16:9 on a 4:3 sensor', () => {
    expect(fullViewConstraints(wide, { width: 1280, height: 720 })).toBeNull();
    expect(fullViewConstraints(square, { width: 640, height: 480 })).toBeNull();
    expect(fullViewConstraints(square, { width: 640, height: 360 })!.height.ideal).toBe(480);
    expect(fullViewConstraints(undefined, { width: 640, height: 480 })).toBeNull();
    // Portrait phone: the capabilities report the landscape sensor; the upright mode is kept.
    expect(fullViewConstraints(wide, { width: 480, height: 640 })).toBeNull();
  });

  it('labels the delivered mode and flags a crop', () => {
    expect(cameraModeLabel({ width: 640, height: 360, frameRate: 30 }, wide)).toBe('640x360 30 fps (16:9, full view)');
    expect(cameraModeLabel({ width: 640, height: 480 }, wide)).toContain('CROPPED');
  });

  it('keeps the model input rows for wide frames (the player is not smaller to the model)', () => {
    expect(inputSize(320, 640, 480)).toEqual({ resizeWidth: 320, resizeHeight: 240 });
    expect(inputSize(320, 1280, 720)).toEqual({ resizeWidth: 427, resizeHeight: 240 });
    const portrait = inputSize(320, 480, 640);
    expect(portrait.resizeWidth).toBe(320);
    expect(portrait.resizeHeight).toBe(427);
  });

  it('root tracking reads the same metres from a 16:9 frame as from a 4:3 frame', () => {
    const run = (aspect: number) => {
      const r = new RootEstimator();
      let t = 0, last = null as ReturnType<RootEstimator['update']>;
      for (let i = 0; i < 20; i++) last = r.update(renderPerson(t += 33, { x: 0, z: 3 }, { aspect }));
      for (let i = 0; i < 40; i++) last = r.update(renderPerson(t += 33, { x: 0.4, z: 3 }, { aspect }));
      return last!;
    };
    const a = run(4 / 3), b = run(16 / 9);
    expect(Math.abs(a.pelvis.x)).toBeGreaterThan(0.3);
    expect(b.pelvis.x).toBeCloseTo(a.pelvis.x, 2);
    expect(b.pelvis.z).toBeCloseTo(a.pelvis.z, 2);
  });
});
