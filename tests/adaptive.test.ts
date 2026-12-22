import { describe, expect, it } from 'vitest';
import { CameraCadence, PoseWindow, usefulMinimum, distantFieldDetail, backgroundFielder, ADAPT, ADAPT_SWING, AdaptiveRender, SCALE_FLOOR, TIERS } from '../apps/web/src/adaptive';

describe('hardware-adaptive render tier', () => {
  it('steps decorative cost down under sustained low pose rate, one tier per window, scale before shadows before crowd', () => {
    const a = new AdaptiveRender(); let t = 0; const names: string[] = [];
    for (let i = 0; i < 20; i++) { t += 1000; const r = a.update({ posesPerSec: 9, ageP95Ms: 210 }, t); if (r) names.push(r.name); }
    expect(names).toEqual(['lean', 'minimal']);
    // The crowd is one draw call of flat pictures now, so an empty stadium no longer buys anything until the last step.
    expect(TIERS.map(t => t.crowd)).toEqual([true, true, true, false]);
    expect(TIERS[1].shadows).toBe(true); expect(TIERS[2].shadows).toBe(false);
    // Playability V4: the last tier saves by the frame cap, not by resolution (scale floor, see the next test).
    expect(TIERS[3].scale).toBe(TIERS[2].scale); expect(TIERS[3].fps).toBeLessThan(TIERS[2].fps);
  });
  it('keeps the picture at a pose rate that is still enough to recognise a swing', () => {
    const a = new AdaptiveRender(), b = new AdaptiveRender(); a.limits = ADAPT_SWING;
    for (let t = 1000; t < 30000; t += 1000) { a.update({ posesPerSec: 11, ageP95Ms: 190 }, t); b.update({ posesPerSec: 11, ageP95Ms: 190 }, t); }
    expect(a.tier.crowd).toBe(true); expect(b.tier.name).toBe('minimal');
    for (let t = 31000; t < 60000; t += 1000) a.update({ posesPerSec: 6, ageP95Ms: 300 }, t);
    expect(a.tier.name).toBe('minimal');
  });
  it('never renders camera play below the scale floor, however long the pose rate stays low (the ball must stay visible)', () => {
    expect(SCALE_FLOOR).toBeGreaterThanOrEqual(0.6);
    for (const t of TIERS) expect(t.scale).toBeGreaterThanOrEqual(SCALE_FLOOR);
    const a = new AdaptiveRender(); let t = 0;
    for (let i = 0; i < 120; i++) { a.update({ posesPerSec: 6, ageP95Ms: 400 }, (t += 1000)); expect(a.tier.scale).toBeGreaterThanOrEqual(SCALE_FLOOR); }
  });
  it('does not react to a single bad second, and steps back up only after sustained headroom', () => {
    const a = new AdaptiveRender();
    expect(a.update({ posesPerSec: 5, ageP95Ms: 300 }, 1000)).toBeNull();
    expect(a.update({ posesPerSec: 18, ageP95Ms: 150 }, 2000)).toBeNull();
    expect(a.tier.name).toBe('balanced');
    let up = null; for (let t = 3000; t <= 3000 + ADAPT.upAfterMs + 1000 && !up; t += 1000) up = a.update({ posesPerSec: 24, ageP95Ms: 120 }, t);
    expect(up?.name).toBe('full');
  });
  it('the graphics setting is a ceiling: Performance never renders above lean, Ultra may reach full; both still step down', () => {
    const a = new AdaptiveRender();
    expect(a.setCeiling(2)?.name).toBe('lean');
    let t = 0; for (let i = 0; i < 40; i++) a.update({ posesPerSec: 25, ageP95Ms: 100 }, (t += 1000));
    expect(a.tier.name).toBe('lean');
    for (let i = 0; i < 6; i++) a.update({ posesPerSec: 8, ageP95Ms: 260 }, (t += 1000));
    expect(a.tier.name).toBe('minimal');
    const u = new AdaptiveRender(); u.setCeiling(0); t = 0;
    for (let i = 0; i < 40; i++) u.update({ posesPerSec: 25, ageP95Ms: 100 }, (t += 1000));
    expect(u.tier.name).toBe('full');
  });
});

it('keeps nearby fielders, keeper and active plays at full cadence',()=>{
  expect(backgroundFielder(1,'ready',false,400)).toBe(true);
  expect(backgroundFielder(0,'ready',false,400)).toBe(false);
  expect(backgroundFielder(1,'ready',true,400)).toBe(false);
  expect(backgroundFielder(1,'ready',false,144)).toBe(false);
  for(const action of ['intercept','catch','chase','collect','throw','dive','walk-in'])
    expect(backgroundFielder(1,action,false,400)).toBe(false);
});

it('measures real elapsed time across slow motion and forgets paused windows',()=>{
  const w=new PoseWindow(),s={results:10,framesSeen:30,ages:[400,80,90]};
  expect(w.sample(s,100)).toBeNull();
  s.results+=2;s.framesSeen+=45;
  expect(w.sample(s,2100)).toEqual({posesPerSec:1,ageP95Ms:90});
  expect(w.sample(s,3100)).toBeNull();
  s.framesSeen++;
  expect(w.sample(s,4100)?.posesPerSec).toBe(0);
  w.reset();
  expect(w.sample(s,10000)).toBeNull();
});
it('does not spend a tier change on an identical buffer size',()=>{
  expect(usefulMinimum(.6,.6)).toBe(1);
  expect(usefulMinimum(.6,.7)).toBe(.85);
  expect(usefulMinimum(.6,.8)).toBe(.75);
  expect(usefulMinimum(.7,1)).toBe(.7);
});

it('cannot promote graphics when fast inference returns too few trusted poses',()=>{
  const w=new PoseWindow(),s={results:10,framesSeen:30,ages:Array(24).fill(90)};
  expect(w.sample(s,100,6)).toBeNull();
  s.results+=24;s.framesSeen+=30;
  expect(w.sample(s,1100,14)).toEqual({posesPerSec:8,ageP95Ms:90});
  expect(w.sample(s,2100,0)).toBeNull();
});

it('only trims distant outfield joint work before the live play',()=>{
  for(const state of ['ready','walk-in','split']){
    expect(distantFieldDetail(1,state,false,289)).toBe(true);
    expect(distantFieldDetail(1,state,false,256)).toBe(false);
    expect(distantFieldDetail(0,state,false,400)).toBe(false);
    expect(distantFieldDetail(1,state,true,400)).toBe(false);
  }
  for(const state of ['catch','dive','collect','intercept','throw','chase'])
    expect(distantFieldDetail(1,state,false,900)).toBe(false);
});

it('requires sustained rendering and tracking headroom for 60 Hz, then backs off',()=>{
  const c=new CameraCadence();
  const feed=(time:number,poses=26,cost=6)=>{
    const fps=c.fps;
    for(let i=0;i<fps;i++)c.draw(cost,1000/fps);
    c.sample({posesPerSec:poses,ageP95Ms:90},time);
  };
  for(let i=1;i<=3;i++)feed(i*1000);
  expect(c.fps).toBe(30);
  feed(4000);
  expect(c.fps).toBe(60);
  feed(5000,13);
  expect(c.fps).toBe(30);
  for(let i=6;i<35;i++)feed(i*1000);
  expect(c.fps).toBe(30);
  for(let i=35;i<=38;i++)feed(i*1000);
  expect(c.fps).toBe(60);
  feed(39000,27,16);
  expect(c.fps).toBe(30);
  c.reset();
  expect(c.fps).toBe(30);
});
