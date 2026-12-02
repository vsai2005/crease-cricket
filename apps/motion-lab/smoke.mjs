import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const url = new URL(process.env.MOTION_SMOKE_URL ?? 'http://127.0.0.1:5173/apps/motion-lab/');
const browser = await chromium.launch({
  executablePath: process.env.MOTION_CHROME_PATH,
  args: ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'],
});

try {
  for (const [backend, disableWorker] of [['Worker', false], ['Browser thread', true]]) {
    const page = await browser.newPage({ viewport: { width: 375, height: 900 } });
    page.setDefaultTimeout(60000);
    if (disableWorker) {
      await page.addInitScript(() => { Object.defineProperty(window, 'Worker', { value: undefined }); });
    }
    const remoteRequests = [];
    const pageErrors = [];
    const localAssets = [];
    page.on('request', (request) => {
      const requestUrl = new URL(request.url());
      if (requestUrl.origin !== url.origin) remoteRequests.push(requestUrl.href);
    });
    page.on('response', (response) => {
      const path = new URL(response.url()).pathname;
      if (path.startsWith('/wasm/') || path.startsWith('/models/')) localAssets.push([response.status(), path]);
    });
    page.on('pageerror', (error) => pageErrors.push(error.message));

    await page.goto(url.href);
    assert.equal(await page.locator('#camera-light').textContent(), 'Camera off');
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
    await page.locator('#start').click();
    try {
      await page.waitForFunction((expected) => document.querySelector('#backend')?.textContent === expected, backend);
      await page.waitForFunction(() => document.querySelector('#inference')?.textContent?.endsWith(' ms'));
      await page.waitForFunction(() => document.querySelector('#state')?.textContent === 'Tracking lost');
    } catch (error) {
      console.error({ backend, localAssets, remoteRequests, pageErrors, message: await page.locator('#message').textContent() });
      throw error;
    }
    assert.equal(await page.locator('#timestamp').textContent(), '\u2014');
    await page.evaluate(() => {
      window.testCameraTracks = document.querySelector('video').srcObject.getTracks();
      if (!window.testCameraTracks.length) throw new Error('Expected at least one camera track.');
    });
    if (disableWorker) await page.locator('#stop').click();
    else await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide')));
    assert.equal(await page.evaluate(() => window.testCameraTracks.every((track) => track.readyState === 'ended')), true);
    assert.equal(await page.evaluate(() => document.querySelector('video').srcObject), null);
    assert.deepEqual(remoteRequests, []);
    assert.deepEqual(pageErrors, []);
    assert.ok(localAssets.some(([status, path]) => status === 200 && path === '/models/pose_landmarker_lite.task'));
    const wasmVariant = disableWorker ? 'vision_wasm_internal' : 'vision_wasm_module_internal';
    for (const extension of ['js', 'wasm']) {
      assert.ok(localAssets.some(([status, path]) => status === 200 && path === `/wasm/${wasmVariant}.${extension}`));
    }
    console.log(JSON.stringify({ backend, mode: 'synthetic browser camera', trackingLost: true, trackReleased: true, localAssets }));
    await page.close();
  }
} finally {
  await browser.close();
}
