import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { CricketGame, createCricketGame, type Shot, type Difficulty } from '../../../packages/cricket';
import { FreeMotionController } from '../../../packages/motion/free';
import { batToWorld, type BatPose, type ControlMode } from '../../../packages/bat-tracking';
import { TO_CLASSIC } from '../../../packages/bat-tracking/swing';
import { Stadium } from './stadium';
import './style.css';
const AssetViewer=React.lazy(()=>import('./AssetViewer').then(module=>({default:module.AssetViewer})));
import { useSettingsStore, type GraphicsQuality } from '../../../packages/ui';
import { createLocalTelemetry } from '../../../packages/telemetry';
import { canProgress, pausesPlay, shouldAutoResume } from './gating';
import { MotionDiag, type LastSwing } from './MotionDiag';
import { PositionGuide } from './PositionGuide';
import { CameraOverlay } from './CameraOverlay';
import type { PoseFrame } from '../../../packages/motion-sdk/index';
import { logEvent, recording } from './motionLog';

type Screen='lobby'|'setup'|'camera'|'play'|'results';
const shots:Shot[]=['straight','cover','pull','sweep','defend','loft'];
function App(){
 const host=useRef<HTMLDivElement>(null), video=useRef<HTMLVideoElement>(null);
 const arena=useRef<Stadium|null>(null), engine=useRef(new CricketGame({seed:2026,difficulty:'practice',target:18}));
 const motion=useRef<FreeMotionController|null>(null), screenRef=useRef<Screen>('lobby'), auto=useRef(0), soundRef=useRef(true), audio=useRef<AudioContext|null>(null);
 const [screen,setScreen]=useState<Screen>('lobby'),[loaded,setLoaded]=useState(false),[error,setError]=useState('');
 const [snap,setSnap]=useState(engine.current.getSnapshot()),[difficulty,setDifficulty]=useState<Difficulty>('practice'),[hand,setHand]=useState<'right'|'left'>('right'),[mode,setMode]=useState<'compact'|'full'>('compact'),[input,setInput]=useState<'manual'|'camera'>('manual');
 const [shot,setShot]=useState<Shot>('straight'),shotRef=useRef<Shot>('straight');
 const [status,setStatus]=useState({state:'stopped',message:'Camera is off',confidence:0,calibration:0});
 const [settings,setSettings]=useState(false),[fps,setFps]=useState(0);
 const {sound,quality,large,autoBowl,setSound,setQuality,setLarge,setAutoBowl}=useSettingsStore();
 const telemetry=useRef(createLocalTelemetry());
 const [lastSwing,setLastSwing]=useState<LastSwing>(null),intendedRef=useRef('none');
 const trackPaused=useRef(false),[resumeIn,setResumeIn]=useState<number|null>(null);
 const poseCount=useRef(0),frameRef=useRef<PoseFrame|null>(null),[autoStart,setAutoStart]=useState(true),[autoCount,setAutoCount]=useState<number|null>(null);
 const [control,setControl]=useState<ControlMode>('easy'),[sensitivity,setSensitivity]=useState(1),[session,setSession]=useState<'match'|'free'>('match');
 const batPoseRef=useRef<BatPose|null>(null),liveOpts=useRef({hand:'right' as 'left'|'right',control:'easy' as ControlMode,movement:'compact' as 'compact'|'full',sensitivity:1}),sessionRef=useRef<'match'|'free'>('match');
 useEffect(()=>{liveOpts.current={hand,control,movement:mode,sensitivity};motion.current?.setSensitivity(sensitivity);},[hand,control,mode,sensitivity]);
 useEffect(()=>{sessionRef.current=session;},[session]);
 const showDiag=useRef(new URLSearchParams(location.search).get('diag')!=='0').current;
 const autoRef=useRef(true),inputRef=useRef(input),readyRef=useRef(false);
 useEffect(()=>{screenRef.current=screen;},[screen]);
 useEffect(()=>{soundRef.current=sound;},[sound]);
 useEffect(()=>{inputRef.current=input;},[input]);
 useEffect(()=>{autoRef.current=autoBowl;},[autoBowl]);
 function cue(runs:number){if(!soundRef.current)return;try{audio.current??=new AudioContext();const ctx=audio.current;void ctx.resume();const osc=ctx.createOscillator(),gain=ctx.createGain();osc.type='sine';osc.frequency.setValueAtTime(runs>=4?660:220,ctx.currentTime);osc.frequency.exponentialRampToValueAtTime(runs>=4?990:100,ctx.currentTime+.18);gain.gain.setValueAtTime(.1,ctx.currentTime);gain.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+.35);osc.connect(gain).connect(ctx.destination);osc.start();osc.stop(ctx.currentTime+.36);}catch{}}
 function canBowl(){if(freeBat())return false;return canProgress(inputRef.current,readyRef.current?'ready':'calibrating');}
 function navigate(s:Screen){screenRef.current=s;setScreen(s);}
 const freeBat=()=>sessionRef.current==='free'&&inputRef.current==='camera';
 /** Free-bat practice (camera only): the bat follows you, but no delivery is bowled. */
 function enterPlay(){navigate('play');if(!freeBat())engine.current.start();}
 function swing(){if(screenRef.current==='play')engine.current.swing(shotRef.current,.8);}
 function pause(){trackPaused.current=false;engine.current.pause();setSnap(engine.current.getSnapshot());}
 function resume(){if(!canBowl())return;trackPaused.current=false;engine.current.resume();setSnap(engine.current.getSnapshot());}
 function leave(){motion.current?.stop();readyRef.current=false;engine.current.reset();navigate('lobby');}
 useEffect(()=>{
   if(!host.current)return;
   let alive=true,id=0,last=performance.now(),ui=0,balls=0,camAcc=0;
   const budgetOn=new URLSearchParams(location.search).get('budget')!=='0';
   try{arena.current=new Stadium(host.current);if(import.meta.env.DEV)(window as unknown as {__arena:Stadium}).__arena=arena.current;arena.current.ready.then(()=>{if(alive)setLoaded(true);}).catch(e=>setError(`3D asset load failed: ${e.message}`));}catch(e){setError(`WebGL is unavailable: ${String(e)}`);return;}
   createCricketGame({seed:2026,difficulty:'practice',target:18}).then(g=>{if(alive&&screenRef.current==='lobby')engine.current=g;}).catch(e=>setError(`Physics initialization failed: ${String(e)}`));
   const frame=(now:number)=>{if(!alive)return;telemetry.current.recordFrame(now-last);const dt=Math.min((now-last)/1000,.05);last=now;
    engine.current.update(dt);const s=engine.current.getSnapshot();
    if(s.balls!==balls){balls=s.balls;if(s.lastResult)cue(s.lastResult.runs);}
    if(screenRef.current==='play'&&s.phase==='ready'&&autoRef.current&&canBowl()){auto.current+=dt;if(auto.current>1.6){engine.current.start();auto.current=0;}}else auto.current=0;
    if(inputRef.current==='camera'&&motion.current){
      // Render-rate bat: bounded extrapolation of the latest tracked pose, mapped with the same transform as the physics bat.
      const pose=motion.current.sampleBat(now),o=liveOpts.current;
      arena.current?.setLiveBat(pose&&(screenRef.current==='play'||screenRef.current==='camera')?batToWorld(pose,{hand:o.hand,mode:o.control,movement:o.movement,sensitivity:o.sensitivity,neutral:motion.current.neutral}):null);
      motion.current.setFrozen(s.phase==='bowling'||s.phase==='flight');
    }else arena.current?.setLiveBat(null);
    if(screenRef.current==='play'&&s.phase==='complete'){navigate('results');motion.current?.stop();saveResult(s.score,s.wickets);}
    // Camera setup: the stadium is only a backdrop, so draw it ~8 fps and leave the CPU/GPU to pose detection.
    // Camera play shares the GPU with pose detection: cap 3D at ~30 fps and reduce resolution (measured: pose rate is GPU-bound).
    const camPlay=inputRef.current==='camera'&&screenRef.current==='play'&&budgetOn;
    arena.current?.setCameraBudget(camPlay);
    if(screenRef.current==='camera'){camAcc+=dt;if(camAcc>=.125){arena.current?.draw(s,camAcc,true);camAcc=0;}}
    else if(camPlay){camAcc+=dt;if(camAcc>=1/31){arena.current?.draw(s,camAcc,false);camAcc=0;}}
    else arena.current?.draw(s,dt,screenRef.current!=='play'&&screenRef.current!=='results');
    ui+=dt;if(ui>.08){setSnap(s);setFps(arena.current?.fps??0);ui=0;}id=requestAnimationFrame(frame);
   };id=requestAnimationFrame(frame);
   const key=(e:KeyboardEvent)=>{if(e.target instanceof HTMLElement&&e.target.matches('input,select,button'))return;if(e.code==='Space'){e.preventDefault();if(screenRef.current==='play'){const s=engine.current.getSnapshot();if(s.phase==='ready'){if(canBowl())engine.current.start();}else if(s.phase==='paused')resume();else if(inputRef.current==='manual')swing();}}if(e.code==='Escape'&&screenRef.current==='play'){const s=engine.current.getSnapshot();s.phase==='paused'?resume():pause();}if(/^Digit[1-6]$/.test(e.code)){const next=shots[Number(e.code.slice(-1))-1];shotRef.current=next;setShot(next);}};
   const visibility=()=>{if(document.hidden){engine.current.pause();if(inputRef.current==='camera'){motion.current?.stop();readyRef.current=false;setStatus({state:'stopped',message:'Camera stopped while tab was hidden. Reconnect to continue.',confidence:0,calibration:0});}}};
   document.addEventListener('keydown',key);document.addEventListener('visibilitychange',visibility);
   return()=>{alive=false;cancelAnimationFrame(id);arena.current?.dispose();motion.current?.stop();document.removeEventListener('keydown',key);document.removeEventListener('visibilitychange',visibility);};
 },[]);
 useEffect(()=>{arena.current?.setQuality(quality);},[quality]);
 useEffect(()=>{arena.current?.setHandedness(hand);},[hand,loaded]);
 async function begin(){try{const live=input==='camera';engine.current=await createCricketGame({seed:2026,difficulty,handedness:hand,target:difficulty==='practice'?18:difficulty==='club'?24:30,batControl:live?'live':'classic',assist:live&&control==='easy'?0.12:0,swingAssist:live&&control==='easy'});auto.current=0;if(input==='camera')navigate('camera');else{enterPlay();}}catch(e){setError(`Physics initialization failed: ${String(e)}`);}}
 async function connect(){
  if(!video.current)return;
  motion.current?.stop();
  const m=new FreeMotionController({
   onDiagnostic:d=>{poseCount.current++;frameRef.current=d.frame;if(import.meta.env.DEV)(window as unknown as {__lastPose:unknown}).__lastPose={frame:d.frame,stale:!!d.stale,age:d.frameAgeMs};telemetry.current.recordInference(d);if(recording.on&&d.frame.landmarks.length)logEvent({type:'pose',capture:Math.round(d.frame.timestamp),age:Math.round(d.frameAgeMs),lm:Array.from(d.frame.landmarks,v=>Math.round(v*1000)/1000)});},
   onBat:(pose,ageMs)=>{
    batPoseRef.current=pose;
    // Physics gets every real pose at its capture time (latency compensated); untrusted poses cannot create contact.
    if(screenRef.current==='play'){const o=liveOpts.current;const w=batToWorld(pose,{hand:o.hand,mode:o.control,movement:o.movement,sensitivity:o.sensitivity,neutral:m.neutral});engine.current.batSample(w.grip,w.tip,ageMs/1000,pose.trusted);}
   },
   onSwing:e=>{
    const accepted=screenRef.current==='play'&&readyRef.current;
    logEvent({type:'swing',shot:e.shot,confidence:e.confidence,power:+e.power.toFixed(2),peakSpeed:+e.peakSpeed.toFixed(2),excursion:+(e.excursion??0).toFixed(2),dur:Math.round(e.endTime-e.startTime),intended:intendedRef.current,screen:screenRef.current,accepted});
    setLastSwing({shot:e.shot,power:e.power,direction:e.delta.x,at:Date.now(),confidence:e.confidence});
    if(!accepted)return;
    const classic=TO_CLASSIC[e.shot];shotRef.current=classic;setShot(classic);engine.current.liveShot=classic;
    // Easy mode only: if the tracked bat narrowly missed, the recognised swing may still play (bounded assistance).
    if(liveOpts.current.control==='easy'&&!engine.current.getSnapshot().liveContact)engine.current.swing(classic,e.power,Math.max(0,(performance.now()-e.peakTime)/1000));
   },
   onStatus:s=>{logEvent({type:'status',state:s.state,message:s.message,confidence:+s.confidence.toFixed(2)});readyRef.current=s.state==='ready';setStatus(s);if(pausesPlay(s.state)&&screenRef.current==='play'&&sessionRef.current!=='free'){const ph=engine.current.getSnapshot().phase;if(ph!=='paused'&&ph!=='complete'){engine.current.pause();trackPaused.current=true;}}},
  },{handedness:hand,mode,control,sensitivity});
  motion.current=m;
  try{await m.start(video.current);}catch(e){setError(String(e));}
 }
 useEffect(()=>{
   // Auto-start: once calibration completes on the camera screen, count 3-2-1 and bowl the first ball. Any loss of "ready" cancels it.
   if(!(screen==='camera'&&status.state==='ready'&&autoStart)){setAutoCount(null);return;}
   let n=3;setAutoCount(n);
   const id=setInterval(()=>{n--;if(n<=0){clearInterval(id);setAutoCount(null);enterPlay();}else setAutoCount(n);},1000);
   return()=>clearInterval(id);
 },[screen,status.state,autoStart]);
 useEffect(()=>{
   // Paused because tracking dropped: once the player is back in stance and tracking is ready, count 3-2-1 and resume.
   if(!(screen==='play'&&shouldAutoResume(input,trackPaused.current,status.state as never,snap.phase))){setResumeIn(null);return;}
   let n=3;setResumeIn(n);
   const id=setInterval(()=>{n--;if(n<=0){clearInterval(id);setResumeIn(null);if(readyRef.current&&engine.current.getSnapshot().phase==='paused'){trackPaused.current=false;engine.current.resume();setSnap(engine.current.getSnapshot());}}else setResumeIn(n);},1000);
   return()=>clearInterval(id);
 },[screen,input,status.state,snap.phase]);
 const playing=screen==='play',paused=snap.phase==='paused';
 const progress=snap.phase==='bowling'?Math.max(0,Math.min(1,snap.time/snap.contactTime)):0;
 return <main className={`${large?'large-type':''} ${playing?'is-playing':''}`}>
  <div className="world" ref={host}/><div className="world-shade"/><output hidden id="game-state" data-phase={snap.phase} data-time={snap.time} data-contact={snap.contactTime} data-frame-p95={telemetry.current.snapshot().frame.p95Ms} data-frame-samples={telemetry.current.snapshot().frame.samples}/>
  <header className="masthead"><a className="wordmark" href="#" onClick={e=>{e.preventDefault();leave();}}><span className="brand-icon">C</span>CREASE<span className="brand-dot">.</span></a><span className="edition">MOTION CRICKET <i/> FIRST INNINGS / 01</span><div className="header-actions"><span className="local-indicator"><i/> LOCAL PLAY</span><button className="icon-button" aria-label="Open settings" onClick={()=>{if(playing)pause();setSettings(true);}}>⚙</button></div></header>
  {error&&<div role="alert" className="error-banner">{error}<button onClick={()=>setError('')}>Dismiss</button></div>}
  {screen==='lobby'&&<section className="lobby panel-enter"><div className="eyebrow"><span/> THE GAME MOVES WITH YOU</div><h1>Your movement.<br/>Your <em>moment.</em></h1><p className="intro">Step up. Find your timing. Own the over.<br/>Cricket, played with your whole body.</p><div className="lobby-actions"><button className="primary" disabled={!loaded} onClick={()=>navigate('setup')}>{loaded?'Quick match':'Preparing the stadium…'} <span>↗</span></button><button className="text-button" onClick={()=>{setDifficulty('practice');navigate('setup');}}>Practice mode <span>→</span></button></div><div className="lobby-detail"><span>01 <b>One over. Six opportunities.</b></span><span>02 <b>No controller required.</b></span><span>03 <b>Your camera stays private.</b></span></div></section>}
  {screen==='lobby'&&<aside className="ground-tag"><span className="eyebrow">YOUR HOME GROUND</span><h2>Horizon Oval</h2><p>Fictional ground · Evening session</p><div className="ground-line"/><span className="tiny">ORIGINAL STADIUM / PROCEDURAL ATHLETES</span></aside>}
  {screen==='setup'&&<section className="menu-card panel-enter"><div className="eyebrow">PREPARE YOUR INNINGS</div><h2>Make it your game.</h2><p>Six deliveries. A clear target. A fresh start.</p><div className="form-grid"><label>Difficulty<select value={difficulty} onChange={e=>setDifficulty(e.target.value as Difficulty)}><option value="practice">Practice · generous timing</option><option value="club">Quick match · Club</option><option value="pro">Quick match · Pro</option></select></label><label>Batting hand<select value={hand} onChange={e=>setHand(e.target.value as 'left'|'right')}><option value="right">Right-handed</option><option value="left">Left-handed</option></select></label><label>Control mode<select value={input} onChange={e=>setInput(e.target.value as 'manual'|'camera')}><option value="manual">Keyboard / pointer · manual</option><option value="camera">Camera · air batting</option></select></label><label>Movement<select value={mode} onChange={e=>setMode(e.target.value as 'compact'|'full')}><option value="compact">Compact / seated</option><option value="full">Full body</option></select></label>{input==='camera'&&<><label>Bat control<select value={control} onChange={e=>setControl(e.target.value as ControlMode)}><option value="easy">Easy · forgiving, small movements</option><option value="natural">Natural · your real bat path</option></select></label><label>Session<select value={session} onChange={e=>setSession(e.target.value as 'match'|'free')}><option value="match">Play deliveries</option><option value="free">Free bat · practise, no ball</option></select></label></>}</div><div className="notice">{input==='manual'?'Press SPACE or tap the pitch to swing. Use 1–6 to choose a shot. Watch the ball; contact is near the gold marker.':'Use gentle air swings in a clear space. No physical bat is needed. Camera inference runs on this device.'}</div><button className="primary" onClick={()=>void begin()}> {input==='camera'?'Set up camera':'Start the over'} <span>→</span></button><button className="text-button" onClick={()=>navigate('lobby')}>← Back to ground</button></section>}
  <div className={`camera-preview ${screen==='camera'?'camera-setup':input==='camera'&&playing?'camera-mini':'hidden'}`}><video ref={video} muted autoPlay playsInline/><CameraOverlay frameRef={frameRef} batRef={batPoseRef} video={video}/><span>{status.message}</span></div>
  {screen==='camera'&&<section className="menu-card camera-card panel-enter"><div className="eyebrow">CAMERA CHECK</div><h2>Get in view.</h2><p>Stand comfortably with your hands visible. Any stance, facing any way. Then swing naturally.</p><div className="calibration"><div style={{width:`${status.calibration*100}%`}}/></div><p role="status">{status.message} · {Math.round(status.confidence*100)}% confidence</p><label className="check"><input type="checkbox" checked={autoStart} onChange={e=>setAutoStart(e.target.checked)}/> Start automatically when tracking is ready</label>{autoCount!==null&&<p className="auto-count" role="status">You are in position. Starting in {autoCount}…</p>}<button className="primary" onClick={()=>void connect()}>Enable camera <span>↗</span></button><button className="secondary" disabled={status.state!=='ready'} onClick={()=>{enterPlay();}}>Face the first ball →</button><button className="text-button" onClick={()=>{motion.current?.stop();navigate('setup');}}>← Change setup</button></section>}
  {playing&&<><div className="score-hud"><div className="team-mark">H</div><div><span className="tiny">HORIZON XI · BATTING</span><div className="score">{snap.score}<span> / {snap.wickets}</span></div></div><div className="score-separator"/><div><span className="tiny">OVER</span><strong>{Math.floor(snap.balls/6)}.{snap.balls%6}<small> / 1</small></strong></div><div className="target"><span className="tiny">TARGET</span><strong>{snap.target}<small> RUNS</small></strong></div><button className="icon-button" aria-label="Pause game" onClick={pause}>Ⅱ</button></div>
   <div className="tracking-chip" role="status" aria-live="polite"><i className={input==='camera'&&status.state!=='ready'?'warn':''}/>{input==='manual'?'MANUAL INPUT':status.state==='ready'?'TRACKING READY':'TRACKING PAUSED'}<span>{fps} FPS</span></div>
   <button className="pitch-input" aria-label="Swing bat" onPointerDown={()=>{if(input==='manual'&&!paused){if(snap.phase==='ready'){if(canBowl())engine.current.start();}else swing();}}}/>
   <div className="delivery-label" role="status" aria-live="polite" aria-atomic="true"><span className="eyebrow">{session==='free'&&input==='camera'?'FREE BAT · NO DELIVERIES':snap.phase==='bowling'?'WATCH THE RELEASE':snap.phase==='flight'?'FOLLOW THE BALL':snap.phase==='result'?'DELIVERY COMPLETE':'TAKE YOUR GUARD'}</span><h2>{snap.phase==='result'&&snap.lastResult?`${snap.lastResult.wicket?'WICKET':snap.lastResult.runs===0?'DOT BALL':`+${snap.lastResult.runs} RUNS`}`:snap.phase==='bowling'?'Find your moment.':snap.phase==='flight'?'Beautiful intent.':'Ready for the next?'}</h2><p>{snap.phase==='result'?snap.lastResult?.quality:input==='manual'?'SPACE / TAP TO SWING':(session==='free'?'MOVE THE BAT FREELY · NO BALL':'SWING NATURALLY · THE BAT FOLLOWS YOUR HANDS')}</p></div>
   <div className="bottom-hud"><div className="over-history"><span className="tiny">THIS OVER</span><div>{Array.from({length:6},(_,i)=><span key={i} className={i<snap.balls?'done':i===snap.balls?'current':''}>{snap.history[i]?(snap.history[i].wicket?'W':snap.history[i].runs):'·'}</span>)}</div></div><div className="timing"><div className="timing-label"><span>TIMING WINDOW</span><span>{snap.phase==='bowling'?`${Math.round(snap.deliverySpeed*3.6)} KM/H`:'BE PATIENT'}</span></div><div className="timing-track"><div className="sweetspot"/><i style={{left:`${Math.min(progress*88,98)}%`}}/></div></div><div className="shot-select"><label htmlFor="shot">{input==='manual'?'SHOT · KEYS 1–6':'LAST SWING'}</label>{input==='manual'?<select id="shot" value={shot} onChange={e=>{setShot(e.target.value as Shot);shotRef.current=e.target.value as Shot;}}>{shots.map((s,i)=><option key={s} value={s}>{i+1} · {s}</option>)}</select>:<strong>{lastSwing?`${lastSwing.shot.replace('-',' ').toUpperCase()} · ${Math.round((lastSwing.confidence??0)*100)}%`:'SWING FREELY'}</strong>}</div></div>
   {paused&&<div className="modal-backdrop"><section className="menu-card" role="dialog" aria-modal="true" aria-label="Innings paused"><div className="eyebrow">{trackPaused.current?'TRACKING PAUSED':'TAKE A BREATHER'}</div><h2>{resumeIn!==null?`Resuming in ${resumeIn}…`:trackPaused.current?'Get back in your stance.':'Innings paused.'}</h2><p>{input==='camera'?(trackPaused.current?'Follow the instruction at the top. When you are in position with your hands together at waist height, the game resumes by itself.':status.message):'Your delivery is saved. Resume when you are ready.'}</p><button className="primary" disabled={input==='camera'&&status.state!=='ready'} onClick={resume}>Resume innings →</button>{input==='camera'&&<button className="secondary" onClick={()=>void connect()}>Reconnect and calibrate</button>}<button className="text-button" onClick={leave}>End session</button></section></div>}
  </>}
  {screen==='results'&&<section className="menu-card results panel-enter"><div className="eyebrow">THE OVER IS YOURS</div><h2>{snap.score>=snap.target?'Target conquered.':'Every ball teaches.'}</h2><div className="result-score">{snap.score}<span> / {snap.wickets}</span></div><p>{snap.score>=snap.target?'A composed innings at Horizon Oval.':`${Math.max(0,snap.target-snap.score)} runs short. Find your rhythm in another over.`}</p><div className="result-stats"><div><span className="tiny">BALLS</span><strong>{snap.balls}</strong></div><div><span className="tiny">BOUNDARIES</span><strong>{snap.history.filter(x=>x.runs>=4).length}</strong></div><div><span className="tiny">TARGET</span><strong>{snap.target}</strong></div></div><div className="result-balls">{snap.history.map((r,i)=><span key={i}>{r.wicket?'W':r.runs}</span>)}</div><button className="primary" onClick={()=>void begin()}>Play another over <span>↗</span></button><button className="text-button" onClick={leave}>Return to ground</button></section>}
  {settings&&<div className="modal-backdrop"><section className="menu-card" role="dialog" aria-modal="true" aria-label="Settings"><div className="eyebrow">YOUR EXPERIENCE</div><h2>Settings.</h2><label className="check"><input type="checkbox" checked={sound} onChange={e=>setSound(e.target.checked)}/> Procedural sound effects</label><label className="check"><input type="checkbox" checked={large} onChange={e=>setLarge(e.target.checked)}/> Larger HUD text</label><label className="check"><input type="checkbox" checked={autoBowl} onChange={e=>setAutoBowl(e.target.checked)}/> Automatic next delivery</label><label>Motion sensitivity <b>{sensitivity.toFixed(1)}×</b><input type="range" min="0.6" max="1.8" step="0.1" value={sensitivity} onChange={e=>setSensitivity(Number(e.target.value))} aria-label="Motion sensitivity"/></label><label>Graphics<select value={quality} onChange={e=>setQuality(e.target.value as GraphicsQuality)}><option value="balanced">Balanced · soft shadows</option><option value="low">Low · integrated graphics</option></select></label><p className="tiny">Camera frames stay on this device. No account or server is needed for play. Motion recognition is an experimental arcade input.</p><button className="primary" onClick={()=>setSettings(false)}>Save settings <span>✓</span></button></section></div>}
  {!playing&&<footer><span>BUILT FOR THE LOVE OF THE GAME</span><span>LOCAL INFERENCE <i/> ZERO UPLOADS</span><a href="/apps/motion-lab/">Motion lab ↗</a></footer>}
 {input==='camera'&&(screen==='camera'||(playing&&status.state!=='ready'&&status.state!=='stopped'))&&<PositionGuide free frameRef={frameRef} video={video} mode={mode} state={status.state} calibration={status.calibration} voice={sound}/>}
 {showDiag&&input==='camera'&&(screen==='camera'||playing)&&<MotionDiag telemetry={telemetry.current} status={status} fps={fps} last={lastSwing} intendedRef={intendedRef} extra={{hand,mode,difficulty}} poseCount={poseCount} bat={batPoseRef} contact={snap.liveContact??null}/>}
 </main>;
}
function saveResult(score:number,wickets:number){const r=indexedDB.open('crease',1);r.onupgradeneeded=()=>r.result.createObjectStore('innings',{autoIncrement:true});r.onsuccess=()=>{const db=r.result;const tx=db.transaction('innings','readwrite');tx.objectStore('innings').add({score,wickets,date:Date.now()});tx.oncomplete=()=>db.close();};}
const asset=new URLSearchParams(location.search).get('asset');
createRoot(document.getElementById('root')!).render(asset?<React.Suspense fallback={<p>Loading asset…</p>}><AssetViewer name={asset}/></React.Suspense>:<App/>);
if('serviceWorker'in navigator&&import.meta.env.PROD)navigator.serviceWorker.register('/sw.js').catch(()=>undefined);
