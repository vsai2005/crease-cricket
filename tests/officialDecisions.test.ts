import {describe,expect,it} from 'vitest';
import {CricketGame, STEP} from '../packages/cricket';
import {creaseZ} from '../packages/cricket/running';

describe('on-field decisions',()=>{
  it('shows a fresh ball and signals an interrupted approach without consuming it',()=>{
    const game=new CricketGame({seed:5});
    game.start();
    expect(game.getSnapshot().officialDecision).toBe('NewBall');
    game.update(.1);
    expect(game.holdBowler()).toBe(true);
    expect(game.getSnapshot().officialDecision).toBe('DeadBall');
    game.update(1.5);
    expect(game.getSnapshot().officialDecision).toBeUndefined();
    expect(game.getSnapshot().balls).toBe(0);
  });
  it('checks a broken wicket and revokes an illegal dismissal once',()=>{
    const game=new CricketGame({seed:6});
    game.start();
    const w=game['world'];
    w.noBall=true;
    game['wicketBroken']('striker','bowled',.7);
    game['finishDelivery']();
    expect(game.getSnapshot().officialDecision).toBe('TV');
    game.update(1.4);
    expect(game.getSnapshot().officialDecision).toBe('Cancel');
    expect(game.getSnapshot()).toMatchObject({wickets:0,score:1,balls:0});
    expect(game.getSnapshot().history).toHaveLength(1);
  });
  it('refers a run-out and then leaves the out signal to the scorer',()=>{
    const game=new CricketGame({seed:7});
    game.start();
    game['world'].runners[0].ground=0;
    game['wicketBroken']('striker','ball',.7);
    game['finishDelivery']();
    expect(game.getSnapshot().officialDecision).toBe('TV');
    game.update(1.4);
    expect(game.getSnapshot()).toMatchObject({phase:'result',wickets:1,officialDecision:undefined});
  });
  it('detects a rushed second call, discounts the short leg and preserves the physical ends',()=>{
    const game=new CricketGame({seed:8,autoRun:false});
    game.start();
    const w=game['world'];
    w.stage='in-play';w.batTouched=true;w.runActive=true;
    const [a,b]=w.runners;
    Object.assign(a,{state:'running',target:'bowler',z:creaseZ('bowler')+1.15,v:-3});
    Object.assign(b,{state:'running',target:'striker',z:creaseZ('striker')-.9,v:3});
    game.callRun('run');
    game['stepRunning'](STEP);
    expect(w.shortRuns).toBe(1);
    for(let i=0;i<6/STEP&&w.runActive;i++)game['stepRunning'](STEP);
    expect(w.runsCompleted).toBe(1);
    game['finishDelivery']();
    expect(game.getSnapshot()).toMatchObject({score:1,officialDecision:'ShortRun'});
    expect(game['innings'].striker).toBe(0);
  });
});
