// Exercise both phone transports through the local relay. Browser profiles and motion events are simulated.
// Usage: CRICKET_E2E_URL=http://127.0.0.1:45184 node tools/iphoneprobe.mjs
import { chromium, devices, expect } from '@playwright/test';

const base = process.env.CRICKET_E2E_URL ?? 'http://127.0.0.1:45173';
const browser = await chromium.launch({channel:'chrome', headless:!process.env.HEADED, args:['--enable-unsafe-swiftshader']});
const errors = [];
try {
  const game = await browser.newPage({viewport:{width:1280,height:720}});
  game.setDefaultTimeout(30000);
  game.on('pageerror', e => errors.push(e.message));
  await game.goto(base + '/?seed=2026&gfx=performance');
  await game.getByRole('button',{name:/Quick match/}).click({timeout:120000});
  await game.getByLabel('Control mode').selectOption('camera');
  await expect(game.getByRole('combobox',{name:'Movement'})).toHaveValue('full');
  await expect(game.getByRole('combobox',{name:'Bat control'})).toHaveValue('easy');
  await game.getByRole('button',{name:/Set up camera/}).click({timeout:120000});
  // Vite-only test hook. Exercise the real sender and relay without a delivery or physical sensors.
  await game.evaluate(async()=>{
    const {PhoneBatLink}=await import('/apps/web/src/phoneBat.ts');
    const original=PhoneBatLink.prototype.connect;
    PhoneBatLink.prototype.connect=function(){
      window.testLink=this;
      window.testImpact=edge=>this.buzz(edge?60:35,edge);
      return original.call(this);
    };
  });
  const card = game.locator('.phone-pair');
  for (const [profile,transport] of [['iPhone 13','HTTPS'],['Pixel 5','WebSocket']]) {
    await game.getByRole('button',{name:/Use phone as bat/}).click();
    await expect(card).toContainText('waiting for the phone',{timeout:15000});
    const room = /room (\d{4})/.exec(await card.innerText())?.[1];
    expect(room).toBeTruthy();
    const phone = await browser.newPage(devices[profile]);
    phone.on('pageerror', e => errors.push(e.message));
    await phone.addInitScript(isAndroid=>{
      window.pulses=[];
      Object.defineProperty(navigator,'vibrate',{value:isAndroid ? pattern=>{window.pulses.push(pattern);return true;} : undefined});
      window.contacts=[];
      new MutationObserver(()=>{
        const label=document.getElementById('impact')?.textContent;
        if(label && label!==window.contacts.at(-1)) window.contacts.push(label);
      }).observe(document,{subtree:true,childList:true});
    },profile==='Pixel 5');
    await phone.goto(base + '/phone.html?room=' + room);
    for(let pass=0;pass<2;pass++) {
      if(pass) await phone.reload();
      await phone.click('#start');
      await expect(phone.locator('#cal')).toBeDisabled();
      await phone.evaluate(() => setInterval(() => {
        window.dispatchEvent(new DeviceOrientationEvent('deviceorientation',{alpha:15,beta:window.testPitch??0,gamma:0}));
        window.dispatchEvent(new DeviceMotionEvent('devicemotion',{rotationRate:{alpha:5,beta:0,gamma:0},interval:16}));
      },16));
      const status = phone.locator('#status');
      await expect(card).toContainText('phone connected',{timeout:15000});
      await expect(status).toContainText('Connected to room ' + room + ' (' + transport + ')');
      await phone.click('#cal');
      await expect(card).toContainText('calibrated ·',{timeout:15000});
      await expect(status).toContainText('Calibrated. Play!');
      console.log(profile,pass ? 'reload and recalibration passed' : 'initial pairing passed');
    }
    // Known pitch relative to the level calibration. Read the direction
    // received by the game after sensor conversion and relay transport.
    for(const pitch of [-60,-30,0,30,60,0]){
      await phone.evaluate(value=>{window.testPitch=value;},pitch);
      const angle=pitch*Math.PI/180;
      await expect.poll(()=>game.evaluate(({y,z})=>{
        const link=window.testLink, d=link.recent.at(-1)?.dir;
        if(!link.active || !d)return 180;
        const dot=Math.min(1,Math.max(-1,d.y*y+d.z*z));
        return Math.acos(dot)*180/Math.PI;
      },{y:Math.sin(angle),z:-Math.cos(angle)}),{timeout:10000}).toBeLessThan(.1);
    }
    console.log(profile,'six simulated pitch targets passed');
    await phone.evaluate(()=>{window.pulses=[];});
    for(const edge of [false,true]){
      await game.evaluate(value=>window.testImpact(value),edge);
      await expect.poll(()=>phone.evaluate(()=>window.contacts.at(-1))).toBe(edge?'Edge':'Contact');
    }
    expect(await phone.evaluate(()=>window.pulses)).toEqual(profile==='Pixel 5'?[[35],[14,22,18]]:[]);
    console.log(profile,'impact signals passed');
    await phone.click('#disconnect');
    await expect(phone.locator('#cal')).toBeDisabled();
    await expect(phone.locator('#room')).toBeEnabled();
    await phone.close();
    await expect(card).toContainText('waiting for fresh phone motion');
    await game.getByRole('button',{name:'Stop phone'}).click();
    await expect(card).toHaveCount(0);
  }
  expect(errors).toEqual([]);
} finally { await browser.close(); }
