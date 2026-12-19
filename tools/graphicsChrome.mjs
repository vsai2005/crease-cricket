import { chromium } from '@playwright/test';

// Some older Intel Macs expose Metal to macOS but cannot create a Metal WebGL2 context.
export async function graphicsChrome(extra = [], software = false) {
  if (software) return chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader', ...extra] });
  const backends = process.platform === 'darwin' ? ['metal', 'gl'] : process.platform === 'win32' ? ['d3d11'] : ['default'];
  for (const backend of backends) {
    const browser = await chromium.launch({
      channel: 'chrome', ignoreDefaultArgs: ['--enable-unsafe-swiftshader'],
      args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-gl=angle', '--use-angle=' + backend, ...extra],
    });
    try {
      const page = await browser.newPage();
      const renderer = await page.evaluate(() => {
        const gl = document.createElement('canvas').getContext('webgl2');
        const ext = gl?.getExtension('WEBGL_debug_renderer_info');
        return ext && gl.getParameter(ext.UNMASKED_RENDERER_WEBGL);
      });
      await page.close();
      console.error('[WebGL2]', backend, renderer || 'unavailable');
      if (renderer && !/swiftshader|llvmpipe|softpipe|software|basic render|warp\b/i.test(renderer)) return browser;
    } catch (error) {
      console.error(backend, error.message);
    }
    await browser.close();
  }
  throw new Error('No hardware WebGL2 renderer available. Cannot record GPU measurements.');
}
