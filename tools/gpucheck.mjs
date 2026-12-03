import { chromium } from '@playwright/test';
for (const args of [['--enable-unsafe-swiftshader'], ['--use-angle=d3d11','--enable-gpu','--ignore-gpu-blocklist']]) {
  const b=await chromium.launch({channel:'chrome',args});const p=await b.newPage();
  const r=await p.evaluate(()=>{const gl=document.createElement('canvas').getContext('webgl2');const e=gl?.getExtension('WEBGL_debug_renderer_info');return e?gl.getParameter(e.UNMASKED_RENDERER_WEBGL):'none';});
  console.log(args.join(' '),'=>',r);await b.close();}
