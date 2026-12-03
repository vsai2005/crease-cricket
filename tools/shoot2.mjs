import { chromium } from '@playwright/test';
const b=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
const p=await b.newPage({viewport:{width:900,height:700}});
for(const n of process.argv.slice(2)){await p.goto('http://127.0.0.1:45173/?asset='+n);await p.waitForTimeout(6000);await p.screenshot({path:`test-results/shots/asset-${n}.png`});}
await b.close();
