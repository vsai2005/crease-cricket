import { test, expect } from '@playwright/test';
import { matchTarget } from '../../apps/web/src/matchLength';
import { MANUAL_WIND_UP_MS } from '../../packages/cricket/timing';

test('stadium loads; a manual six-ball over completes and resets',async({page},testInfo)=>{
 // An over takes longer since the batters really run and a wicket is celebrated: on software rendering, where the game's
 // clock is slower than the wall's, it took 115 to 120 s.
 test.setTimeout(300000);
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 await page.goto('/?seed=2026&gfx=performance');
 await expect(page.getByRole('button',{name:'Quick match'})).toBeEnabled({timeout:60000});
 await page.screenshot({path:testInfo.outputPath('lobby-desktop.png')});
 // Keep the six-ball test bounded on software rendering by using the game's own settings.
 await page.getByRole('button',{name:'Open settings'}).click();
 await page.getByLabel('Time between balls').selectOption('quick');
 await page.getByLabel('Replays of boundaries and wickets').uncheck();
 await page.getByRole('button',{name:'Save settings'}).click();
 await page.getByRole('button',{name:'Quick match'}).click();
 // Ten overs is the default now (deliberate); this test is about one complete over.
 await expect(page.getByLabel('Match length')).toHaveValue('10');
 await page.getByLabel('Match length').selectOption('1');
 await page.getByRole('button',{name:'Start the over'}).click();
 await expect(page.locator('.score-hud')).toBeVisible();
 await page.getByRole('button',{name:'Pause game'}).click();
 await expect(page.getByRole('heading',{name:'Innings paused.'})).toBeVisible();
 await page.getByRole('button',{name:'Resume innings'}).click();
 // Follow the live manual timing prediction and toggle loft separately for each delivery.
 await page.evaluate(windUp=>{
  let played=false;
  const timer=setInterval(()=>{
   const state=document.getElementById('game-state')?.dataset;
   if(!state)return;
   if(state.phase==='complete'){clearInterval(timer);return;}
   if(state.stage==='runup')played=false;
   if(!played&&state.stage==='delivery'&&Number(state.time)>=Number(state.contact)-windUp/1000){
    played=true;
    document.dispatchEvent(new KeyboardEvent('keydown',{code:'ShiftLeft',bubbles:true}));
    document.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyW',bubbles:true}));
   }
  },15);
 },MANUAL_WIND_UP_MS);
 await expect(page.locator('.verdict-flash')).toHaveText(/Perfect|Good|Early|Late/,{timeout:30000});
 await expect(page.locator('.results')).toBeVisible({timeout:220000});
 // The innings ends after six legal balls (extras add deliveries) or as soon as the target is reached.
 const deliveries=await page.locator('.result-balls>span').count();
 const score=Number((await page.locator('.result-score').innerText()).split('/')[0].trim());
 expect(Number.isFinite(score)&&score>=0).toBe(true);
 expect(deliveries>=6||score>=matchTarget(1,'practice','bat')).toBe(true);
 await page.screenshot({path:testInfo.outputPath('results-desktop.png')});
 await page.getByRole('button',{name:'Play another over'}).click();
 await expect(page.locator('.score')).toHaveText(/^0\s*\/\s*0$/);
 expect(errors).toEqual([]);
});

test('mobile setup and settings stay usable',async({page})=>{
 await page.setViewportSize({width:390,height:844});await page.goto('/?seed=2026');
 await expect(page.getByRole('button',{name:'Quick match'})).toBeEnabled({timeout:60000});
 await page.getByRole('button',{name:'Open settings'}).click();
 await page.getByLabel('Larger HUD text').check();await page.getByRole('button',{name:'Save settings'}).click();
 await page.getByRole('button',{name:'Quick match'}).click();
 await expect(page.getByRole('heading',{name:'Make it your game.'})).toBeVisible();
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await page.screenshot({path:'docs/evidence/setup-mobile.png'});
});

test('camera permission failure has an explicit recoverable status',async({page})=>{
 await page.addInitScript(()=>{Object.defineProperty(navigator.mediaDevices,'getUserMedia',{value:()=>Promise.reject(new DOMException('Test denial','NotAllowedError'))});});
 await page.goto('/?seed=2026');await expect(page.getByRole('button',{name:'Quick match'})).toBeEnabled({timeout:60000});
 await page.getByRole('button',{name:'Quick match'}).click();
 await page.getByLabel('Control mode').selectOption('camera');await page.getByRole('button',{name:'Set up camera'}).click();
 await page.getByRole('button',{name:'Enable camera'}).click();
 await expect(page.getByRole('status').filter({hasText:/denied|permission/i}).first()).toBeVisible();
 await expect(page.getByRole('button',{name:'Face the first ball'})).toBeDisabled();
});
