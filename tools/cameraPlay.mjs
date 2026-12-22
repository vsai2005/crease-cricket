// Development only. Both the camera and controller are simulated. No physical device access.
import {chromium,expect} from '@playwright/test';
import {resolve} from 'node:path';
import {accessSync} from 'node:fs';
const base=process.env.CRICKET_E2E_URL ?? 'http://127.0.0.1:45286';
const file=resolve('test-results/motion/avatar.y4m');
accessSync(file);
const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--use-file-for-fake-video-capture='+file]});
try{
  const game=await b.newPage({viewport:{width:1280,height:720}});
  const errors=[];
  game.on('pageerror',e=>errors.push(e.message));
  await game.goto(base+'/?seed=2026&gfx=performance&delegate=cpu');
  await game.getByRole('button',{name:/Quick match/}).click({timeout:120000});
  await game.getByLabel('Control mode').selectOption('camera');
  await game.getByRole('combobox',{name:'Session'}).selectOption('free');
  await game.getByRole('button',{name:/Set up camera/}).click({timeout:120000});
  await game.getByRole('button',{name:/Use phone as bat/}).click();
  const card=game.locator('.phone-pair');
  await expect(card).toContainText('waiting for the phone',{timeout:15000});
  const room=/room (\d{4})/.exec(await card.innerText())[1];
  const phone=await b.newPage();
  phone.on('pageerror',e=>errors.push(e.message));
  await phone.goto(base+'/phone.html?room='+room);
  await phone.click('#start');
  await phone.evaluate(()=>{
    window.active=true;
    window.beta=0;
    setInterval(()=>{
      if(!window.active) return;
      window.dispatchEvent(new DeviceOrientationEvent('deviceorientation',{alpha:0,beta:window.beta,gamma:0}));
      window.dispatchEvent(new DeviceMotionEvent('devicemotion',{rotationRate:{alpha:0,beta:0,gamma:0},interval:16}));
    },16);
  });
  await phone.click('#cal');
  await expect(card).toContainText('calibrated ·',{timeout:15000});
  await phone.evaluate(()=>{window.beta=-55;});
  await game.getByRole('button',{name:'Enable camera'}).click();
  const badge=game.locator('.phone-badge');
  await expect(badge).toContainText('Phone bat',{timeout:90000});
  const sample=()=>game.evaluate(()=>{
    const pose=window.__playoutBat;
    return {trusted:window.__motion?.quality?.trusted?.count??0,body:!!window.__arena?.liveBody,bat:!!pose,
      dy:pose?+(pose.tip.y-pose.grip.y).toFixed(2):null};
  });
  await expect.poll(sample,{timeout:30000}).toMatchObject({body:true,bat:true});
  const first=await sample();
  await phone.evaluate(()=>{window.active=false;});
  await expect(badge).toContainText('camera bat',{timeout:15000});
  await expect.poll(async()=>(await sample()).trusted,{timeout:30000}).toBeGreaterThan(first.trusted+4);
  const camera=await sample();
  await phone.evaluate(()=>{window.beta=20;window.active=true;});
  await expect(badge).toContainText('Phone bat',{timeout:15000});
  await expect.poll(async()=>(await sample()).dy,{timeout:30000}).toBeGreaterThan(.1);
  const resumed=await sample();
  console.log(JSON.stringify({first,camera,resumed,errors}));
  expect(errors).toEqual([]);
} finally {await b.close();}
