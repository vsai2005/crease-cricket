import { test, expect } from '@playwright/test';

test('stadium loads; a manual six-ball over completes and resets',async({page})=>{
 test.setTimeout(180000);
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/');
 await expect(page.getByRole('button',{name:'Step onto the pitch'})).toBeEnabled({timeout:60000});
 await page.screenshot({path:'docs/evidence/lobby-desktop.png'});
 await page.getByRole('button',{name:'Step onto the pitch'}).click();
 await page.getByRole('button',{name:'Start the over'}).click();
 await expect(page.locator('.score-hud')).toBeVisible();
 await page.getByRole('button',{name:'Pause game'}).click();
 await expect(page.getByRole('heading',{name:'Innings paused.'})).toBeVisible();
 await page.getByRole('button',{name:'Resume innings'}).click();
 // Six real deliveries advance through fixed-step engine and scoring. Trigger
 // manual input in the UI timing window; this is not motion accuracy evidence.
 await page.evaluate(()=>{
  const timer=setInterval(()=>{
   const node=document.getElementById('game-state');if(!node)return;
   if(node.dataset.phase==='complete'){clearInterval(timer);return;}
   if(node.dataset.phase==='bowling'&&Number(node.dataset.time)>=Number(node.dataset.contact)-.04){
    document.dispatchEvent(new KeyboardEvent('keydown',{code:'Space',bubbles:true}));
   }
  },15);
 });
 await expect(page.locator('.results')).toBeVisible({timeout:120000});
 await expect(page.locator('.result-balls>span')).toHaveCount(6);
 expect(Number((await page.locator('.result-score').innerText()).split('/')[0].trim())).toBeGreaterThan(0);
 await page.screenshot({path:'docs/evidence/results-desktop.png'});
 await page.getByRole('button',{name:'Play another over'}).click();
 await expect(page.locator('.score')).toHaveText('0 / 0');
 expect(errors).toEqual([]);
});

test('mobile setup and settings stay usable',async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.goto('/');
 await expect(page.getByRole('button',{name:'Step onto the pitch'})).toBeEnabled({timeout:60000});
 await page.getByRole('button',{name:'Open settings'}).click();
 await page.getByLabel('Larger HUD text').check();await page.getByRole('button',{name:'Save settings'}).click();
 await page.getByRole('button',{name:'Step onto the pitch'}).click();
 await expect(page.getByRole('heading',{name:'Make it your game.'})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:'docs/evidence/setup-mobile.png'});
});

test('camera permission failure has an explicit recoverable status',async({page})=>{
 await page.addInitScript(()=>{Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:()=>Promise.reject(new DOMException('Test denial','NotAllowedError'))});});
 await page.goto('/');await expect(page.getByRole('button',{name:'Step onto the pitch'})).toBeEnabled({timeout:60000});
 await page.getByRole('button',{name:'Step onto the pitch'}).click();
 await page.getByLabel('Control mode').selectOption('camera');await page.getByRole('button',{name:'Set up camera'}).click();
 await page.getByRole('button',{name:'Enable camera'}).click();
 await expect(page.getByRole('status')).toContainText(/denied|permission|camera/i);
 await expect(page.getByRole('button',{name:'Face the first ball'})).toBeDisabled();
});
