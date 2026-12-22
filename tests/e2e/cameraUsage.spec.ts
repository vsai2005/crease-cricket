import { expect, test, type Page } from '@playwright/test';

test.use({
  viewport: { width: 1280, height: 720 },
  launchOptions: { args: ['--enable-unsafe-swiftshader', '--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] },
});

const poseResource = /(?:pose[._-]worker|pose_landmarker|mediapipe|vision_wasm|tasks[-_]vision)/i;
type CameraAudit = { calls: number; enumerations: number; streams: MediaStream[]; workers: string[] };
const audit = (page: Page) => page.evaluate(() => {
  const { calls, enumerations, streams, workers } = (window as Window & { cameraAudit?: CameraAudit }).cameraAudit!;
  return { calls, enumerations, workers, tracks: streams.flatMap(s => s.getTracks().map(t => t.readyState)) };
});

async function openGround(page: Page) {
  const resources = new Set<string>();
  page.context().on('request', request => { if (poseResource.test(request.url())) resources.add(new URL(request.url()).pathname); });
  await page.addInitScript(() => {
    const log: CameraAudit = { calls: 0, enumerations: 0, streams: [], workers: [] };
    Object.assign(window, { cameraAudit: log });
    const devices = navigator.mediaDevices;
    const getUserMedia = devices.getUserMedia.bind(devices);
    const enumerateDevices = devices.enumerateDevices.bind(devices);
    devices.getUserMedia = async constraints => {
      log.calls++;
      const stream = await getUserMedia(constraints);
      log.streams.push(stream);
      return stream;
    };
    devices.enumerateDevices = () => {
      log.enumerations++;
      return enumerateDevices();
    };
    const BrowserWorker = window.Worker;
    window.Worker = class extends BrowserWorker {
      constructor(url: string | URL, options?: WorkerOptions) {
        super(url, options);
        log.workers.push(String(url));
      }
    };
    localStorage.setItem('crease.ballGap.v2', 'quick');
    localStorage.setItem('crease-settings', JSON.stringify({ state: { sound: false, commentary: false }, version: 0 }));
  });
  await page.goto('/?seed=2026&gfx=performance');
  await expect(page.getByRole('button', { name: 'Quick match' })).toBeEnabled({ timeout: 120_000 });
  return resources;
}

test('manual play makes no media calls and loads no pose resources', async ({ page }, testInfo) => {
  test.setTimeout(180_000);
  const resources = await openGround(page);
  await page.getByRole('button', { name: 'Open settings' }).click();
  await page.getByLabel('Replays of boundaries and wickets').uncheck();
  await page.getByRole('button', { name: 'Save settings' }).click();
  await page.getByRole('button', { name: 'Quick match' }).click();
  await page.getByRole('button', { name: /Start the (over|match)/ }).click();
  await expect.poll(() => page.locator('.over-history .done').count(), { timeout: 80_000 }).toBeGreaterThanOrEqual(3);
  await expect(page.locator('video')).toHaveCount(0);
  const summary = await audit(page);
  console.log('[camera-audit] manual', JSON.stringify({ ...summary, resources: [...resources] }));
  await testInfo.attach('manual camera audit', { body: JSON.stringify({ ...summary, resources: [...resources] }), contentType: 'application/json' });
  expect(summary).toMatchObject({ calls: 0, enumerations: 0, tracks: [] });
  expect(summary.workers.filter(url => poseResource.test(url))).toEqual([]);
  expect([...resources]).toEqual([]);
});

for (const exit of ['lobby', 'settings', 'hidden tab', 'pagehide'] as const) {
  test(`camera tracks end on exit through ${exit}`, async ({ page }, testInfo) => {
    test.setTimeout(180_000);
    const resources = await openGround(page);
    await page.getByRole('button', { name: 'Quick match' }).click();
    await page.getByLabel('Control mode').selectOption('camera');
    await page.getByRole('button', { name: 'Set up camera' }).click();
    expect((await audit(page)).calls).toBe(0);
    expect([...resources]).toEqual([]);
    await page.getByRole('button', { name: 'Enable camera' }).click();
    await expect.poll(async () => (await audit(page)).tracks, { timeout: 30_000 }).toEqual(['live']);
    await expect.poll(() => [...resources].some(url => url.includes('pose_landmarker')), { timeout: 45_000 }).toBe(true);

    const preview = await page.locator('video').elementHandle();
    if (exit === 'pagehide') {
      await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
    } else if (exit === 'settings') {
      await page.getByRole('button', { name: 'Open settings' }).click();
      await page.getByRole('dialog', { name: 'Settings' }).getByLabel('Control mode').selectOption('manual', { timeout: 10_000 });
    } else if (exit === 'hidden tab') {
      // Headless Chromium does not reliably occlude one tab by bringing another to the front.
      await page.evaluate(() => {
        Object.defineProperty(document, 'hidden', { configurable: true, value: true });
        document.dispatchEvent(new Event('visibilitychange'));
      });
    } else {
      await page.getByRole('link', { name: /crease/i }).click();
    }
    await expect.poll(async () => (await audit(page)).tracks).toEqual(['ended']);

    expect(await preview!.evaluate(v => (v as HTMLVideoElement).srcObject === null && (v as HTMLVideoElement).paused)).toBe(true);
    expect(await page.evaluate(() => '__motion' in window)).toBe(false);
    if (exit === 'settings') {
      await page.getByRole('button', { name: 'Save settings' }).click();
    } else {
      if (exit === 'hidden tab' || exit === 'pagehide') {
        await page.evaluate(() => {
          Reflect.deleteProperty(document, 'hidden');
          document.dispatchEvent(new Event('visibilitychange'));
        });
        await page.getByRole('button', { name: /change setup/i }).click();
      } else {
        await page.getByRole('button', { name: 'Quick match' }).click();
      }
      await page.getByLabel('Control mode').selectOption('manual');
    }
    await page.getByRole('button', { name: /Start the (over|match)/ }).click();
    await expect(page.locator('.score-hud')).toBeVisible();
    const summary = await audit(page);
    console.log(`[camera-audit] ${exit}`, JSON.stringify({ ...summary, resources: [...resources] }));
    await testInfo.attach('camera exit audit', { body: JSON.stringify({ ...summary, resources: [...resources] }), contentType: 'application/json' });
    expect(summary).toMatchObject({ calls: 1, enumerations: 0, tracks: ['ended'] });
  });
}
