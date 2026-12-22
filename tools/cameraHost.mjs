// Loopback production preview. A generated clip supplies the only video input.
import {chromium, devices, expect} from '@playwright/test';
import {accessSync} from 'node:fs';
import {resolve} from 'node:path';

const file = resolve('test-results/motion/avatar.y4m');
accessSync(file);
const base = new URL(process.env.CRICKET_E2E_URL ?? 'http://127.0.0.1:45288');
if (!['127.0.0.1','localhost'].includes(base.hostname)) throw Error('Use a loopback preview');
const browser = await chromium.launch({channel:'chrome',args:[
  '--enable-unsafe-swiftshader','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream',
  '--use-file-for-fake-video-capture='+file,
]});
try {
  for (const profile of ['iPhone 13','Pixel 5 landscape']) {
    const page = await browser.newPage({...devices[profile],deviceScaleFactor:1});
    const errors = [];
    page.on('pageerror',e=>errors.push(e.message));
    page.setDefaultTimeout(120000);
    await page.goto(new URL('/?seed=2026&gfx=performance&probe=1',base).href);
    if (profile === 'iPhone 13') {
      await expect(page.locator('.rotate-notice')).toBeVisible();
      await page.setViewportSize(devices['iPhone 13 landscape'].viewport);
    }
    await expect(page.locator('.rotate-notice')).toBeHidden();
    await page.getByRole('button',{name:/Quick match/}).click();
    console.log(profile,'lobby passed');
    page.setDefaultTimeout(20000);
    await page.getByLabel('Control mode').selectOption('camera');
    await page.getByRole('combobox',{name:'Session'}).selectOption('free');
    await page.getByRole('button',{name:/Set up camera/}).click();
    await page.getByRole('checkbox',{name:/Start automatically/}).uncheck();
    await page.getByRole('button',{name:'Enable camera'}).click();
    console.log(profile,'enabled generated stream');
    const enter = page.getByRole('button',{name:/Face the first ball/});
    await expect(enter).toBeEnabled({timeout:120000});
    await expect(page.getByRole('button',{name:/Use phone as bat/})).toBeVisible();
    await page.evaluate(()=>{
      window.testTrack = document.querySelector('.camera-preview video').srcObject.getVideoTracks()[0];
    });
    await enter.click();
    await page.waitForFunction(()=>!!(window.__arena?.liveBody && window.__arena.liveBat));
    const metrics = await page.evaluate(()=>({
      width:innerWidth, height:innerHeight, overflow:document.documentElement.scrollWidth-innerWidth,
      track:window.testTrack.readyState, controller:!!document.querySelector('.phone-badge'),
    }));
    console.log(profile,metrics);
    expect(metrics.track).toBe('live');
    expect(metrics.controller).toBe(false);
    expect(metrics.overflow).toBeLessThanOrEqual(1);
    await page.locator('.wordmark').click();
    await page.waitForFunction(()=>window.testTrack.readyState==='ended',null,{timeout:10000});
    expect(errors).toEqual([]);
    await page.close();
  }
} finally { await browser.close(); }
