/**
 * Full camera view (Mirror plan phase 1). Chrome crops and scales a camera to the size asked for: asking 640x480 (4:3)
 * from a 16:9 laptop webcam cuts off the left and right of the picture. So the camera is opened, its NATIVE aspect is
 * read from the capabilities (max width / height = the whole sensor), and a mode with that aspect is re-applied.
 * A 4:3 camera stays 4:3 (forcing 16:9 on it would cut off the top and bottom, i.e. the feet).
 */
export interface CameraRange { width?: { max?: number }; height?: { max?: number } }
export interface CameraSize { width?: number; height?: number }

/** Width asked for per native aspect: wide frames use 640x360 (the lowest common native 16:9 mode keeps 60 fps where a
 * webcam has it), 4:3 keeps 640x480. */
export const TARGET_HEIGHT = 360;

/** Native aspect of the sensor (null when the browser does not report it). */
export function nativeAspect(caps: CameraRange | undefined): number | null {
  const w = caps?.width?.max, h = caps?.height?.max;
  return w && h && w > 0 && h > 0 ? w / h : null;
}

/**
 * Constraints to re-apply so the delivered frame has the sensor's whole aspect, or null when the current frame already
 * matches it (within 3 %) or the aspect is unknown.
 */
export function fullViewConstraints(caps: CameraRange | undefined, current: CameraSize): { width: { ideal: number }; height: { ideal: number }; aspectRatio: { ideal: number } } | null {
  const a = nativeAspect(caps);
  if (!a || !current.width || !current.height) return null;
  // Portrait (phones held upright): the capabilities report the landscape sensor; leave the mode alone.
  if (current.height > current.width) return null;
  const now = current.width / current.height;
  if (Math.abs(now - a) / a < 0.03) return null;
  // 4:3 and narrower: 480 rows (as before); wider: 360 rows (640x360 for 16:9).
  const height = a > 1.45 ? TARGET_HEIGHT : 480;
  const width = Math.round(height * a);
  return { width: { ideal: width }, height: { ideal: height }, aspectRatio: { ideal: a } };
}

/** Short label for diagnostics, e.g. "640x360 30 fps (16:9, full view)". */
export function cameraModeLabel(s: CameraSize & { frameRate?: number }, caps: CameraRange | undefined): string {
  if (!s.width || !s.height) return 'camera mode unknown';
  const a = s.width / s.height, n = nativeAspect(caps);
  const name = Math.abs(a - 16 / 9) < 0.03 ? '16:9' : Math.abs(a - 4 / 3) < 0.03 ? '4:3' : a.toFixed(2);
  const full = n === null ? '' : Math.abs(a - n) / n < 0.03 ? ', full view' : ', CROPPED';
  return `${s.width}x${s.height}${s.frameRate ? ` ${Math.round(s.frameRate)} fps` : ''} (${name}${full})`;
}
