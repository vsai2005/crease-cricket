import React, { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { bowlingAttack, CricketGame, createCricketGame, MAX_FRAME_DT, type GameSnapshot, type Difficulty } from '../../../packages/cricket';
import type { FreeMotionController } from '../../../packages/motion/free';
import { BAT_LENGTH_M, batToWorld, type BatPose, type ControlMode } from '../../../packages/bat-tracking';
import type { BowlLine, BowlRequest } from '../../../packages/cricket';
import { CameraGrip, newRoom, PhoneBatLink, PHONE_STALE_MS, SWEET_LEVER_M, type PhoneLinkState } from './phoneBat';
import { cameraShape, guideShape, phoneShape } from './swingShape';
import { warpBat } from './contactWarp';
import { PhonePair } from './PhonePair';
import { cameraShot, phoneShot } from './input/motionShot';
import { MANUAL_WIND_UP_MS } from '../../../packages/cricket/timing';
import type { PhoneStroke } from '../../../packages/phone-link/stroke';
import { BowlPanel, type FieldKind } from './BowlPanel';
import { BallTracking, scoreBug } from './BallTracking';
import { WagonWheel } from './WagonWheel';
import { autoFoot, mapStroke, type BattingDirection } from '../../../packages/cricket/manualStroke';
import { BattingInput, eventPressTime, swipeDirection, type BattingAction, type ControlStyle } from './input/battingInput';
import { GearIcon, HandIcon, PauseIcon, PhoneIcon } from './icons';
import { BattingControls, BattingLayoutEditor, BattingMeters, battingMeter, keyHint, pressMoment, stepToward } from './BattingControls';
import { fieldMap, type MapDot } from './input/fieldMap';
import { FieldRadar, type Radar } from './FieldRadar';
import { BattingSettings, type TimingRing } from './BattingSettings';
import { battingStorage, loadBattingLayout, loadControlStyle, saveBattingLayout, saveControlStyle, type BattingLayout } from './input/battingLayout';
import { clampInputOffset, learnOffset, loadInputOffset, saveInputOffset } from './input/battingCalibration';
import { impactFeel, shudder } from './impactFeel';
import type { PhoneSwing, Vec3 as PhoneVec } from '../../../packages/phone-link/protocol';
import { TO_CLASSIC } from '../../../packages/bat-tracking/swing';
import type { Strike } from '../../../packages/bat-tracking/strike';
import { beatTimes, estimateOffset, loadOffset, saveOffset, BEAT_MS, LEAD_IN, SWING_BEATS } from './swingCalibration';
import { climb, LADDER_START, type Ladder } from './paceLadder';
import { cameraHint } from './missReason';
import { autoOffset, CAMERA_LATE_MS, ringSize, ringView, slowMoScale, swingTime, swingWait, WAIT, type WaitStart } from './assistTime';
import { Stadium } from './stadium';
import type { BallVisibilityMode } from './ballVisibility';
import type { BallView, BattingView } from './cameraDirector';
import { timingBar } from './timingBar';
import './style.css';
import './battingControls.css';
import './playHud.css';
/** Developer page, not part of the players' build. */
const AssetViewer=import.meta.env.DEV?React.lazy(()=>import('./AssetViewer').then(module=>({default:module.AssetViewer}))):null;
import { useSettingsStore, type GraphicsPreference, type GraphicsQuality } from '../../../packages/ui';
import { createLocalTelemetry } from '../../../packages/telemetry';
import { cameraSetupReady, framingHint, canProgress, pausesPlay, shouldAutoResume } from './gating';
import { MotionDiag, type LastSwing } from './MotionDiag';
import { PositionGuide } from './PositionGuide';
import { CameraOverlay, type LabView } from './CameraOverlay';
import type { PoseFrame } from '../../../packages/motion-sdk/index';
import { logEvent, recording } from './motionLog';
import { GameAudio } from './audio';
import { Commentator } from './commentary';
import { ADAPT, ADAPT_SWING, AdaptiveRender, CameraCadence, FrameScaler, PoseWindow, usefulMinimum } from './adaptive';
import { EngineClock } from './engineClock';
import { bowlerIn } from '../../../packages/cricket/teams';
import { battingSide, bestBatter, playerName, playerNumber, roleNow, targetNow, teamOf, type FullMatch, type InningsLine, type Side } from './fullMatch';
import { BreakCard, FullResult, TossCard } from './MatchScreens';
import { ReviewPanel } from './ReviewPanel';
import { cutaway, cutawayAfter, milestone, MILESTONE_SECONDS, milestoneShot, reviewPicture, walkPicture, WALK_SECONDS, type Cutaway, type ReviewSetting } from './render/scenes';
import { pitchedAt } from './render/reviewScene';
import { currentOver, DEFAULT_OVERS, MATCH_OVERS, matchTarget, oversLabel, overTotals, type MatchOvers } from './matchLength';
import { matchSeed } from './matchSeed';
import { clearMatch, matchOptions, matchScore, readMatch, writeMatch, type CameraControl, type MatchSetup, type SavedMatch } from './savedMatch';
import { BackButton } from './backButton';
import { CrashGuard, CrashScreen, planReload, planSwitch, ScreenAwake, takeResume } from './recovery';
import { MATCH_TIME_KEY, matchTime, type MatchTime } from './matchTime';
import { bowlerFigures, bowlerType, figuresText } from './bowlers';
import { AutoGraphics, autoPicture, graphicsChoice, PHONE_START_SCALE, PhoneRate, RefreshPacer } from './render/graphics';
import { DeliveryTiming } from './deliveryTiming';
import { PerfOverlay } from './perfOverlay';
import { keepLoadedFiles, loadedFiles, startAppUpdates, type AppUpdates } from './appUpdate';

/** Most game time one rendered frame may simulate: six 1/120 s physics steps. */
const MAX_PLAY_DT=0.05;
import { BatPlayout } from '../../../packages/cricket/playout';
import { verdictLabel, type BatVerdict } from '../../../packages/cricket';
import { frameAt, ReplayRecorder, ReplayPlayer, type ReplayFrame } from './replay';
import { PARTY_SECONDS } from './render/wicketParty';
import { GestureRecognizer, type GestureState } from '../../../packages/gestures';
import { RELEASE_TIME, CricketGame as Engine } from '../../../packages/cricket';
import type { BodyMode, WorldBody } from '../../../packages/body-tracking';
/** The sweep between the live picture and a replay covers the whole screen after this many seconds (playHud.css, .tv-wipe). */
const WIPE_COVERS=.27;

type MarkerSetting='auto'|'on'|'off';
type BallGap='quick'|'normal'|'relaxed';
/** Settle time after the bowler is back at the mark, before the next automatic delivery (s). Preliminary values. */
const BALL_GAP:Record<BallGap,number>={quick:.8,normal:1.8,relaxed:3.5};
const stored=<T extends string>(key:string,fallback:T,allowed:readonly T[]):T=>{try{const v=localStorage.getItem(key) as T|null;return v&&allowed.includes(v)?v:fallback;}catch{return fallback;}};
const store=(key:string,v:string)=>{try{localStorage.setItem(key,v);}catch{/* private mode */}};
const urlBody=new URLSearchParams(location.search).get('body');
const coarsePointer=typeof matchMedia==='function'&&matchMedia('(pointer: coarse)').matches;
/** Engine striker body from the tracked body (stance spot + root; crease = rearmost tracked foot, else pelvis + 0.3 m). */
function engineBody(b:WorldBody|null,hand:'left'|'right'){if(!b)return undefined;const h=hand==='left'?-1:1,feet=b.feet.filter(Boolean) as {z:number}[];
 return {x:-.65*h+b.root.x,z:9.5+b.root.z,ground:feet.length?9.5+Math.max(...feet.map(f=>f.z))+.12:9.5+b.root.z+.3};}

/** What the motion pipeline is asked for: seeing a swing needs the most forgiving detection. */
const tracked=(c:CameraControl):ControlMode=>c==='swing'?'beginner':c;
type Screen='lobby'|'setup'|'phone'|'toss'|'camera'|'play'|'break'|'results';
function standardGamepad(){
 try{
  for(const pad of navigator.getGamepads?.()??[])if(pad?.connected&&pad.mapping==='standard')return pad;
  return null;
 }
 catch{return null;}
}

const Scoreboard=React.memo(function Scoreboard(snap:Pick<GameSnapshot,'score'|'wickets'|'balls'|'target'|'overs'>&{side:Side;pair:string}){
 const b=scoreBug(snap.score,snap.balls,snap.target,(snap.overs??1)*6),ov=snap.overs??1;
     // Menu & scoreboard polish: a compact broadcast score bar (team, score, overs, target / need, run rate).
     return <div className="score-hud" role="group" aria-label="Scoreboard"><div className={`team-mark ${snap.side}`} aria-hidden>{teamOf(snap.side).name[0]}</div>
      <div className="sb-team"><span className="tiny">{teamOf(snap.side).name}</span><div className="score" aria-label={`${snap.score} for ${snap.wickets}`}><b key={'r'+snap.score} className="pop">{snap.score}</b><span key={'w'+snap.wickets} className={snap.wickets?'pop wkts':'wkts'}>/{snap.wickets}</span></div></div>
      <div className="sb-cell"><span className="tiny">OVERS</span><strong>{Math.floor(snap.balls/6)}.{snap.balls%6}<small> of {ov}</small></strong></div>
      {snap.target>0&&<div className="sb-cell target"><span className="tiny">TARGET</span><strong>{snap.target}</strong></div>}
      <div className="sb-cell sb-chase">{b.need!==null&&b.need>0&&b.left!==null?<><span className="tiny">TO WIN</span><strong>{b.need}<small> off {b.left}</small></strong><small>RR {b.crr.toFixed(2)} · REQ {Number.isFinite(b.rrr!)?b.rrr!.toFixed(1):'–'}</small></>:<><span className="tiny">RUN RATE</span><strong>{b.crr.toFixed(2)}</strong></>}</div>{snap.pair&&<div className="sb-pair" aria-label="At the wicket">{snap.pair.split('|').map((name,i)=><span key={i} className={i===0?'on':''}>{name}</span>)}</div>}</div>;
});

function App(){
 const host=useRef<HTMLDivElement>(null), video=useRef<HTMLVideoElement>(null), timingMarker=useRef<HTMLElement>(null), ringEl=useRef<HTMLDivElement>(null),radar=useRef<Radar>(null), timingErrs=useRef<number[]>([]);
  // Mirror plan phase 1: the preview follows the camera's own aspect (a 4:3 box with object-fit: cover cropped a 16:9 picture).
  const [videoAspect,setVideoAspect]=useState(4/3);const fitPreview=()=>{const v=video.current;if(v&&v.videoWidth&&v.videoHeight)setVideoAspect(v.videoWidth/v.videoHeight);};
 const arena=useRef<Stadium|null>(null), engine=useRef<CricketGame>(null!);
 engine.current??=new CricketGame({seed:2026,difficulty:'practice',target:18});
 const engineRequest=useRef(0), engineMounted=useRef(false);
 function replaceEngine(game:CricketGame){engine.current.dispose();engine.current=game;}
 /** Set-up of the match being played, for the save after each ball (keepMatch). */
 const matchNow=useRef<MatchSetup|null>(null);
 const deliveryTiming=useRef<DeliveryTiming|null>(null);
 const motion=useRef<FreeMotionController|null>(null), cameraRequest=useRef(0), screenRef=useRef<Screen>('lobby'), auto=useRef(0), soundRef=useRef(true), audio=useRef<AudioContext|null>(null);
 const [screen,setScreen]=useState<Screen>('lobby'),[loaded,setLoaded]=useState(false),[progress,setProgress]=useState(0),[drawn,setDrawn]=useState(false),[crowdIn,setCrowdIn]=useState(false),[error,setError]=useState('');
 /** The game cannot go on: shown instead of it (recovery.tsx). */
 const [crash,setCrash]=useState<{title?:string;text:string}|null>(null);
 const [snap,setSnap]=useState(()=>engine.current.getSnapshot()),[difficulty,setDifficulty]=useState<Difficulty>('practice'),[hand,setHand]=useState<'right'|'left'>('right'),[mode,setMode]=useState<'compact'|'full'>('full'),[input,setInput]=useState<'manual'|'camera'>('manual');
 // Round 3 player bowling: the player bowls to an AI batter (keyboard / pointer).
 const [role,setRole]=useState<'bat'|'bowl'>('bat'),roleRef=useRef<'bat'|'bowl'>('bat');roleRef.current=role;
 /** A whole match (toss, both sides bat) instead of one innings. */
 const [full,setFull]=useState(false),[tossSeed,setTossSeed]=useState(0),[between,setBetween]=useState<MatchSetup|null>(null),[second,setSecond]=useState<InningsLine|null>(null);
 const [bowlField,setBowlField]=useState<FieldKind>('auto');
 const [bowlPick,setBowlPick]=useState<BowlRequest>({length:'good',line:'off'}),bowlPickRef=useRef<BowlRequest>(bowlPick);bowlPickRef.current=bowlPick;
 function startBall(){
  if(roleRef.current==='bowl')engine.current.requestDelivery(bowlPickRef.current);
  if(engine.current.getSnapshot().phase!=='ready')return;
  // Every ball reuses the same engine timestamps. Retire the previous
  // contact before that timestamp can be reached again.
  clearImpact();
  engine.current.start();
  if(manualBatter()){engineClock.current.reset();engineClock.current.record(performance.now(),0);}
 }
 const [status,setStatus]=useState({state:'stopped',message:'Camera is off',confidence:0,calibration:0});
 const [settings,setSettings]=useState(false),[fps,setFps]=useState(0);
 const [editingLayout,setEditingLayout]=useState(false),settingsRef=useRef(false);
 settingsRef.current=settings;
 const {sound,quality,batterySaver,large,autoBowl,commentary:commentaryOn,autoRun,setSound,setQuality,setBatterySaver,setLarge,setAutoBowl,setCommentary,setAutoRun}=useSettingsStore();
 const [graphics]=useState(()=>new AutoGraphics(matchMedia('(pointer: coarse)').matches));
 const [autoQuality,setAutoQuality]=useState(graphics.tier);
 const choice=graphicsChoice(new URLSearchParams(location.search).get('gfx'),quality);
 const preference=useRef(choice);
 preference.current=choice;
 const effectiveQuality=choice==='auto'?autoQuality:choice;
 const qualityRef=useRef(effectiveQuality),batterySaverRef=useRef(batterySaver);
 batterySaverRef.current=batterySaver;
 const autoRunRef=useRef(autoRun);
 useEffect(()=>{autoRunRef.current=autoRun;engine.current.setAutoRun(autoRun);},[autoRun]);
 /** Spoken commentary from confirmed events (browser speech synthesis; null when unavailable). */
 const commentary=useRef<Commentator|null>(null);
 useEffect(()=>{commentary.current??=Commentator.browser()??new Commentator(()=>{},()=>{});if(commentary.current){commentary.current.enabled=commentaryOn;if(!commentaryOn){commentary.current.stop();setCaption(null);}}},[commentaryOn]);
 useEffect(()=>{const c=commentary.current;if(!c)return;let timer:ReturnType<typeof setTimeout>|undefined;c.onLine=text=>{setCaption({id:Date.now(),text});clearTimeout(timer);timer=setTimeout(()=>setCaption(null),Math.min(5000,1800+text.length*60));};return()=>{clearTimeout(timer);c.onLine=undefined;};},[commentaryOn]);
 /** Brief batting verdict flash (from the engine's verdict event only). */
 const [flash,setFlash]=useState<{text:string;kind:BatVerdict;id:number}|null>(null),flashId=useRef(0);
 function showFlash(text:string,kind:BatVerdict){const id=++flashId.current;setFlash({text,kind,id});setTimeout(()=>setFlash(f=>f&&f.id===id?null:f),1700);}
 const telemetry=useRef(createLocalTelemetry());
 const [lastSwing,setLastSwing]=useState<LastSwing>(null),intendedRef=useRef('none');
 const trackPaused=useRef(false),[resumeIn,setResumeIn]=useState<number|null>(null);
 const poseCount=useRef(0),frameRef=useRef<PoseFrame|null>(null),[autoStart,setAutoStart]=useState(true),[autoCount,setAutoCount]=useState<number|null>(null);
 const [calib,setCalib]=useState<null|{beat:number}|{offset:number|null}>(null),calibRef=useRef<null|{beats:number[];peaks:number[]}>(null),swingOffset=useRef(loadOffset());
 const ladder=useRef<Ladder>(LADDER_START),[hitGlow,setHitGlow]=useState(0);
 const [control,setControl]=useState<CameraControl>('swing'),[sensitivity,setSensitivity]=useState(1),[session,setSession]=useState<'match'|'free'>('match');
 const lastWorldBat=useRef<{grip:{x:number;y:number;z:number};tip:{x:number;y:number;z:number}}|null>(null);
 const batPoseRef=useRef<BatPose|null>(null),liveOpts=useRef({hand:'right' as 'left'|'right',control:'easy' as ControlMode,movement:'full' as 'compact'|'full',sensitivity:1}),sessionRef=useRef<'match'|'free'>('match');
 useEffect(()=>{liveOpts.current={hand,control:tracked(control),movement:mode,sensitivity};motion.current?.setSensitivity(sensitivity);gestures.current.setHandedness(hand);},[hand,control,mode,sensitivity]);
 useEffect(()=>{sessionRef.current=session;},[session]);
 // The tracking figures are for finding faults: ?diag=1 on the website, always there while developing.
 const showDiag=useRef((new URLSearchParams(location.search).get('diag')??(import.meta.env.DEV?'1':'0'))!=='0').current;
 const physDiag=useRef(new URLSearchParams(location.search).get('physdiag')==='1').current;
 const gameAudio=useRef(new GameAudio()),recorder=useRef(new ReplayRecorder()),player=useRef(new ReplayPlayer());
 const heldRef=useRef(false),[held,setHeld]=useState(false),[inspect,setInspect]=useState<number|null>(null),inspectRef=useRef<number|null>(null);
 const [timingMeter,setTimingMeterState]=useState(()=>stored('crease.timingMeter','off',['on','off'] as const)==='on');
 const setTimingMeter=(on:boolean)=>{setTimingMeterState(on);store('crease.timingMeter',on?'on':'off');};
 // What is shown live before the replay: the fielding side celebrating a wicket, or the ball crossing the rope.
 const show=useRef<{left:number;party:boolean;clip:ReplayFrame[]|null;contact:number|null}|null>(null);
 const [wicketCard,setWicketCard]=useState<{who:string;how:string;bowler:string;score:string}|null>(null);
 /** The bowlers of bowling.ts are the other side's; when the player's side bowls they go by its names. */
 const nameOf=(bowler:string)=>bowlerIn(teamOf(roleRef.current==='bowl'?'you':'them'),bowler);
 /** The batter who was out last, with his runs. */
 function outName(){const c=engine.current.battingCard.batters,out=engine.current.lastOut;return out===null||!c[out]?'':`${playerName(roleRef.current==='bowl'?'them':'you',out)} ${c[out].runs} (${c[out].balls})`;}
 function endShow(){show.current=null;setWicketCard(null);}
 /** The third umpire's pictures come from what was recorded of the ball, up to the moment somebody asked. */
 const reviewing=useRef<{clip:ReplayFrame[];setting:ReviewSetting}|null>(null);
 /** After a wicket: the batter walks off, the next one comes in (render/scenes.ts). Waits until the celebration and the replay are over. */
 const walk=useRef<{t:number|null;out:number;next:number;other:number;how:string}|null>(null),walkCardFor=useRef<number|null>(null),[walkCard,setWalkCard]=useState<{gone:boolean;name:string;number:number;detail:string;score:string;balls:string}|null>(null);
 function endWalk(){walk.current=null;fifty.current=null;walkCardFor.current=null;setWalkCard(null);}
 /** Fifty, a hundred: a moment for the batter. Runs of everybody at the crease before this ball. */
 const fifty=useRef<{t:number|null;id:number;runs:number}|null>(null),runsWere=useRef<Record<number,number>>({});
 /** A picture from somewhere else while the bowler walks back; the first touch ends it. */
 const cut=useRef<{kind:Cutaway;seconds:number;t:number;ball:number}|null>(null);
 function askReview(take:boolean){if(engine.current.askReview(take))setSnap(engine.current.getSnapshot());}
 function skipCheck(){if(engine.current.skipReview())setSnap(engine.current.getSnapshot());}
 const [replaying,setReplaying]=useState(false),[replaysOn,setReplaysOn]=useState(true),replaysRef=useRef(true);
 const physMs=useRef<number[]>([]),[physP95,setPhysP95]=useState(0);
 const gestures=useRef(new GestureRecognizer({handedness:'right'})),[gestureHint,setGestureHint]=useState('');
 // Playability V4: Full body is the default (the first human test expected stepping forward / back to move the batter;
 // Bat only cannot). A new storage key, because the old one stored 'off' on every first visit, not as a choice.
 const [bodyMode,setBodyMode]=useState<BodyMode>(urlBody==='off'||urlBody==='balanced'?urlBody:stored<BodyMode>('crease.bodyMode.v4','balanced',['off','balanced']));
 const [markerSetting,setMarkerSetting]=useState<MarkerSetting>(stored<MarkerSetting>('crease.pitchMarker','auto',['auto','on','off'])),[markerStyle,setMarkerStyle]=useState<'subtle'|'bright'>(stored<'subtle'|'bright'>('crease.pitchMarkerStyle','bright',['subtle','bright']));
 const [ballVisibility,setBallVisibility]=useState<BallVisibilityMode|''>(()=>{
  const legacy=stored('crease.adaptiveBall','',['','off','on']);
  const fallback=legacy==='off'?'natural':legacy==='on'?'enhanced':'';
  return stored<BallVisibilityMode|''>('crease.ballVisibility',fallback,['','natural','enhanced','high']);
 });
 // Camera play defaults to High visibility (halo + thicker rims; the first human test could not follow the ball).
 // Graphics V2: the aid is on by default for every input. 2026-12-23 (Sai: the ball looks big, but it must not be lost when it
 // is small): a phone in the hand has the small, sharp ball with its trail (ballVisibility.ts); camera play keeps the large one.
 const activeBallVisibility=ballVisibility||(input==='camera'?'high':'enhanced');
 // Low behind the batter, as in the cricket games people know: he fills the picture and the ball near the bat is ~2.4x larger.
 const [battingView,setBattingView]=useState<BattingView|''>(()=>stored<BattingView|''>('crease.battingView','',['','close','broadcast']));
 const [ballView,setBallView]=useState<BallView>(()=>stored<BallView|''>('crease.ballView','',['','follow','still'])||(matchMedia('(prefers-reduced-motion: reduce)').matches?'still':'follow'));
 const activeBattingView=battingView||'close';
 const [edgeHint,setEdgeHint]=useState<string|null>(null),edgeRef=useRef<string|null>(null);
 // Commentary caption: the line being spoken, shown for a few seconds (also when the browser has no voice).
 const [caption,setCaption]=useState<{id:number;text:string}|null>(null);
 /** Stage 5.1 pacing: time in 'ready', whether the bowler walks back first, and whether it is back at the mark. */
 const [ballGap,setBallGap]=useState<BallGap>(stored<BallGap>('crease.ballGap.v2','relaxed',['quick','normal','relaxed'])),ballGapRef=useRef<BallGap>('relaxed');
 // Players step 2: whites or coloured kit (?kit= in the URL wins for the session).
 const [kit,setKitSetting]=useState<'whites'|'coloured'>(stored<'whites'|'coloured'>('crease.kit.v2','coloured',['whites','coloured']));
 useEffect(()=>{if(new URLSearchParams(location.search).has('kit'))return;const a=arena.current;if(!a)return;void a.ready.then(()=>a.setKit(kit,role==='bowl'?'home':'away'));},[kit,loaded,role]);
 // Day or floodlit night. The light is built with the stadium, so the page loads again and comes back to the same place.
 const [timeOfDay]=useState<MatchTime>(()=>matchTime(location.search,localStorage)),[switching,setSwitching]=useState(false);
 function changeTime(next:MatchTime){
  if(next===timeOfDay||switching)return;
  setSwitching(true);store(MATCH_TIME_KEY,next);const playing=screenRef.current==='play';
  try{sessionStorage.setItem('crease.setup.v1',JSON.stringify({screen:screenRef.current==='setup'?'setup':'lobby',role,full,difficulty,hand,mode,overs:matchOvers,input:inputRef.current}));}catch{/* The choices start afresh. */}
  planSwitch(sessionStorage,playing);location.reload();
 }
 useEffect(()=>{
  let kept:{screen?:string;full?:boolean;role?:'bat'|'bowl';difficulty?:Difficulty;hand?:'left'|'right';mode?:'compact'|'full';overs?:MatchOvers;input?:string}|null=null;
  try{kept=JSON.parse(sessionStorage.getItem('crease.setup.v1')??'null');sessionStorage.removeItem('crease.setup.v1');}catch{/* Nothing kept. */}
  if(kept?.screen!=='setup')return;
  if(kept.role==='bat'||kept.role==='bowl')setRole(kept.role);if(kept.full===true)setFull(true);if(kept.difficulty&&['practice','club','pro'].includes(kept.difficulty))setDifficulty(kept.difficulty);
  if(kept.hand==='left'||kept.hand==='right')setHand(kept.hand);if(kept.mode==='compact'||kept.mode==='full')setMode(kept.mode);
  if(kept.overs&&(MATCH_OVERS as readonly number[]).includes(kept.overs))setMatchOvers(kept.overs);if(kept.input==='camera')changeInput('camera');
  navigate('setup');
 },[]);
 const cancelRef=useRef(''),walkId=useRef(0),readyFor=useRef(0),walkNeeded=useRef(false),atMarkRef=useRef(true),lastPhase=useRef(''),[prepLeft,setPrepLeft]=useState<{walk:boolean;left:number}|null>(null);
 useEffect(()=>{ballGapRef.current=ballGap;store('crease.ballGap.v2',ballGap);},[ballGap]);
 /** Full-body Motion Lab (free-bat practice only): optional overlays; diagnostics stay off in ordinary play. */
 const [lab,setLab]=useState<LabView>({skeleton:true,confidence:false,root:true,collider:false});
 const labActive=screen==='play'&&session==='free'&&input==='camera';
 useEffect(()=>{arena.current?.setColliderDebug(labActive&&lab.collider);},[labActive,lab.collider]);
 useEffect(()=>{store('crease.pitchMarker',markerSetting);store('crease.pitchMarkerStyle',markerStyle);},[markerSetting,markerStyle]);
 // Pitch indicator: on by default in Easy, optional in Natural; always a visual aid only.
 const markerOn=markerSetting==='on'||(markerSetting==='auto'&&control!=='natural');
 useEffect(()=>{arena.current?.setPitchMarker(markerOn,markerStyle);},[markerOn,markerStyle,loaded]);
 useEffect(()=>{arena.current?.setBallVisibility(activeBallVisibility);},[activeBallVisibility,loaded]);
 useEffect(()=>{if(arena.current)arena.current.director.battingView=activeBattingView;},[activeBattingView,loaded]);
 useEffect(()=>{if(arena.current)arena.current.director.ballView=ballView;},[ballView,loaded]);
 const autoRef=useRef(true),inputRef=useRef(input),readyRef=useRef(false); const controlRef=useRef(control);controlRef.current=control;
 /** The camera sees the swing and the batter plays his own stroke for it (everything else as with the buttons). */
 const cameraSwings=()=>inputRef.current==='camera'&&controlRef.current==='swing',waited=useRef<{ms:number;start:WaitStart|null}>({ms:0,start:null});
 useEffect(()=>{soundRef.current=sound;gameAudio.current.enabled=sound;},[sound]);
 useEffect(()=>{replaysRef.current=replaysOn;recorder.current.enabled=replaysOn;},[replaysOn]);
 useEffect(()=>{inspectRef.current=inspect;arena.current?.setInspect(inspect);},[inspect]);
 useEffect(()=>{autoRef.current=autoBowl;},[autoBowl]);
 // Playability V4 timing test: 3 count-in clicks, then 5 beats to swing ON (sound + flash). The median delay of the
 // recognised swing peaks behind the beats is this camera's (and player's) delay; swings in play are corrected by it.
 function runCalibration(){if(calibRef.current)return;try{audio.current??=new AudioContext();}catch{}const ctx=audio.current;void ctx?.resume();
  const start=performance.now()+800,beats=beatTimes(start),out=ctx?((ctx as AudioContext&{outputLatency?:number}).outputLatency??0)+(ctx.baseLatency??0):0;
  const calibration={beats,peaks:[] as number[]};calibRef.current=calibration;setCalib({beat:-LEAD_IN});
  for(let k=0;k<LEAD_IN+SWING_BEATS;k++){const t=start+k*BEAT_MS,hi=k>=LEAD_IN;
   if(ctx){const at=ctx.currentTime+Math.max(0,(t-performance.now())/1000-out),o=ctx.createOscillator(),g=ctx.createGain();o.type='square';o.frequency.value=hi?1320:660;g.gain.setValueAtTime(hi?.12:.06,at);g.gain.exponentialRampToValueAtTime(.001,at+.09);o.connect(g).connect(ctx.destination);o.start(at);o.stop(at+.1);}
   window.setTimeout(()=>{if(calibRef.current===calibration)setCalib({beat:k-LEAD_IN});},Math.max(0,t-performance.now()));}
  window.setTimeout(()=>{if(calibRef.current!==calibration)return;calibRef.current=null;const off=estimateOffset(calibration.beats,calibration.peaks);if(off!==null){swingOffset.current=off;saveOffset(off);}setCalib({offset:off});},Math.max(0,beats[beats.length-1]+900-performance.now()));}
 function cue(runs:number){if(!soundRef.current)return;try{audio.current??=new AudioContext();const ctx=audio.current;void ctx.resume();const osc=ctx.createOscillator(),gain=ctx.createGain();osc.type='sine';osc.frequency.setValueAtTime(runs>=4?660:220,ctx.currentTime);osc.frequency.exponentialRampToValueAtTime(runs>=4?990:100,ctx.currentTime+.18);gain.gain.setValueAtTime(.1,ctx.currentTime);gain.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+.35);osc.connect(gain).connect(ctx.destination);osc.start();osc.stop(ctx.currentTime+.36);}catch{}}
 function canBowl(){if(freeBat()||!atMarkRef.current||show.current)return false;return canProgress(inputRef.current,readyRef.current?'ready':'calibrating');}
 function clearMotionDebug(){
  if(import.meta.env.DEV){
   const debug=window as Window&{__motion?:FreeMotionController;__lastPose?:unknown};
   delete debug.__motion;delete debug.__lastPose;
  }
 }
 function stopMotion(message='Camera is off'){
  cameraRequest.current++;
  motion.current?.stop();motion.current=null;
  readyRef.current=false;trackPaused.current=false;
  calibRef.current=null;setCalib(null);
  frameRef.current=null;batPoseRef.current=null;lastWorldBat.current=null;batPlayout.current.reset();
  edgeRef.current=null;setEdgeHint(null);gestures.current.reset();setGestureHint('');
  setStatus({state:'stopped',message,confidence:0,calibration:0});
  resetPhoneInput();
  clearMotionDebug();
 }
 function navigate(s:Screen){
  engineRequest.current++;
  screenRef.current=s;
  if(s!=='camera'&&s!=='play'){stopMotion();dropPhone();gameAudio.current.setAmbience(false);}
  setScreen(s);
 }
 function changeInput(next:typeof input){
  if(next===inputRef.current)return;
  engineRequest.current++;
  if(next==='camera'){setRole('bat');usePhoneBat(false);}
  inputRef.current=next;setInput(next);
  const active=screenRef.current==='camera'||screenRef.current==='play';
  if(active){resetSession();navigate('setup');}
  else if(next==='manual')stopMotion();
 }
 const freeBat=()=>sessionRef.current==='free'&&inputRef.current==='camera';
 /** Free-bat practice (camera only): the bat follows you, but no delivery is bowled. */
 /** The first ball is not bowled instantly: the normal preparation period applies (automatic or Space / tap). */
 function enterPlay(){if(calibRef.current||(screenRef.current==='camera'&&phone.current&&!phone.current.active))return;navigate('play');readyFor.current=0;walkNeeded.current=false;auto.current=0;}
 const [batting]=useState(()=>new BattingInput(handleBattingAction,battingStorage()));
 const [battingLayout,setBattingLayout]=useState(()=>loadBattingLayout(battingStorage()));
 const [manualOffset,setManualOffset]=useState(()=>loadInputOffset(coarsePointer));
 // The engine reads this options object for each stroke, including after settings change mid-innings.
 const [manualOptions]=useState(()=>({format:batting.format,inputOffsetMs:manualOffset}));
 function changeManualOffset(ms:number){const offset=clampInputOffset(ms);manualOptions.inputOffsetMs=offset;setManualOffset(offset);saveInputOffset(offset);}
 // The ring that closes on the ball, and the game getting used to this player's timing (docs/CONTROLS_V4.md).
 const [timingRing,setTimingRing]=useState(()=>stored('crease.timingRing.v1','auto',['auto','on','off']) as TimingRing),timingRingRef=useRef(timingRing);timingRingRef.current=timingRing;
 function changeTimingRing(ring:TimingRing){setTimingRing(ring);store('crease.timingRing.v1',ring);}
 const [learnTiming,setLearnTiming]=useState(()=>stored('crease.learnTiming.v1','on',['on','off'])==='on'),learnRef=useRef(learnTiming);learnRef.current=learnTiming;
 function changeLearnTiming(on:boolean){setLearnTiming(on);store('crease.learnTiming.v1',on?'on':'off');}
 const learned=useRef(0);
 function learnFrom(error:number){
  if(!learnRef.current||inputRef.current!=='manual'||phoneBatRef.current)return;
  const offset=learnOffset(error,manualOptions.inputOffsetMs,learned.current++);
  if(offset!==manualOptions.inputOffsetMs)changeManualOffset(offset);
 }
 function changeBattingLayout(layout:BattingLayout){setBattingLayout(layout);saveBattingLayout(layout,battingStorage());}
 const [matchOvers,setMatchOvers]=useState<MatchOvers>(()=>Number(stored('crease.matchOvers.v1',String(DEFAULT_OVERS),MATCH_OVERS.map(String))) as MatchOvers);
 function changeMatchOvers(overs:MatchOvers){setMatchOvers(overs);store('crease.matchOvers.v1',String(overs));}
 const [controlStyle,setControlStyle]=useState(()=>loadControlStyle(battingStorage()));
 function changeControlStyle(style:ControlStyle){setControlStyle(style);saveControlStyle(style,battingStorage());}
 batting.hand=hand;batting.style=controlStyle;
 const pitchPointer=useRef<{id:number;x:number;y:number;aim:boolean;drag:boolean;pressTime:number}|null>(null);
 function manualBatter(){return screenRef.current==='play'&&(inputRef.current==='manual'||cameraSwings())&&roleRef.current==='bat';}
 function manualEnabled(){return manualBatter()&&!settingsRef.current&&!heldRef.current&&!player.current.active;}
 function handleBattingAction(action:BattingAction){
  if(!manualEnabled())return;
  const game=engine.current;
  if(action.type!=='bat'){game.callManualRun(action.type);return;}
  const {intent}=action;
  if(intent.advance){game.charge();return;}
  if(intent.leave){game.leaveBall();return;}
  // Auto footwork (one-tap / swipe batting): back foot to a short ball, front foot otherwise.
  const pitch=game.getSnapshot(),foot=intent.foot==='auto'?autoFoot(pitch.pitchPrediction?.z??pitch.delivery?.pitch?.z):intent.foot;
  const time=engineClock.current.pressAt(intent.pressTime,MAX_PLAY_DT);
  if(time!==null)playStroke(intent,foot,time);
 }
 function playStroke({direction,loft,defend}:{direction:BattingDirection;loft:boolean;defend?:boolean},foot:'front'|'back',time:number,power=1){
  const {shot,clip,angle}=defend?{shot:'defend',clip:foot==='back'?'backdefend':'defend',angle:0} as const:mapStroke(direction,foot,loft);
  engine.current.swingManual(shot,clip,angle,time,power);
 }
 /** The phone alone is the bat (no camera): a swing plays the buttons' stroke, toward where the bat was swung. */
 function phoneStroke(stroke:PhoneStroke,hold:boolean){
  if(!manualEnabled())return;
  const s=engine.current.getSnapshot(),arrival=s.manualBatting?.arrival,press=engineClock.current.pressAt(stroke.contactTime-MANUAL_WIND_UP_MS,MAX_PLAY_DT);
  if(!arrival||press===null)return;
  const shot=phoneShot(stroke,hold,hand_.current,press,arrival.contact-(MANUAL_WIND_UP_MS+manualOptions.inputOffsetMs)/1000);
  if(import.meta.env.DEV){const g=window as unknown as {__swings?:unknown[]};(g.__swings??=[]).push({src:'phone-alone',stroke,shot,press,arrival});}
  if(shot)playStroke(shot,autoFoot(s.pitchPrediction?.z??s.delivery?.pitch?.z),shot.press,shot.power);
 }
 function cameraStroke(e:Strike){
  if(!manualEnabled())return;
  const s=engine.current.getSnapshot(),arrival=s.manualBatting?.arrival;
  if(!arrival)return;
  const seen=e.time-CAMERA_LATE_MS-swingOffset.current,strike=swingTime(s.time-engineLag(performance.now()-seen),seen,waited.current.start),shot=cameraShot(e,strike,arrival.contact,arrival.contact-(MANUAL_WIND_UP_MS+manualOptions.inputOffsetMs)/1000);
  if(import.meta.env.DEV){const g=window as unknown as {__swings?:unknown[]};(g.__swings??=[]).push({src:'camera-swing',e,shot,late:strike-arrival.contact,ahead:arrival.contact-s.time,waited:waited.current.ms});}
  if(shot)playStroke(shot,autoFoot(s.pitchPrediction?.z??s.delivery?.pitch?.z),shot.press,shot.power);
 }
 /** A tap on the phone goes on with the match, like a tap on the pitch between balls. */
 function phoneGo(){
  if(screenRef.current!=='play'||heldRef.current||player.current.active)return;
  const phase=engine.current.getSnapshot().phase;
  if(show.current&&(phase==='ready'||phase==='result'))endShow();
  else if(walk.current?.t!=null||fifty.current?.t!=null)endWalk();
  else if(phase==='paused')resume();
  else if(phase==='ready'&&canBowl())startBall();
 }
 function pressPitch(pressTime:number){
  if(screenRef.current!=='play'||inputRef.current!=='manual'||heldRef.current||player.current.active)return;
  const phase=engine.current.getSnapshot().phase;
  if(show.current&&(phase==='ready'||phase==='result')){endShow();return;} // a tap goes on with the match
  if(walk.current?.t!=null||fifty.current?.t!=null){endWalk();return;}
  if(phase==='ready'&&canBowl())startBall();
  else if(manualBatter()&&phase!=='paused')batting.autoShot(pressTime);
 }
 const pause=React.useCallback(()=>{trackPaused.current=false;batting.clearKeys();pitchPointer.current=null;engine.current.pause();setSnap(engine.current.getSnapshot());},[batting]);
 function resume(){
  // Free practice and a paused walk-back can resume even when a delivery cannot start.
  if(!canProgress(inputRef.current,readyRef.current?'ready':'calibrating'))return;
  trackPaused.current=false;engine.current.resume();
  const s=engine.current.getSnapshot();
  if(manualBatter()){engineClock.current.reset();engineClock.current.record(performance.now(),s.time);}
  setSnap(s);
 }
 function resetSession(){clearImpact();commentary.current?.stop();engine.current.reset();setSnap(engine.current.getSnapshot());batting.reset();pitchPointer.current=null;skipReplay();recorder.current.clear();heldRef.current=false;setHeld(false);setInspect(null);dropPhone();}
 function leave(){endMatch();resetSession();navigate('lobby');}
 /** Stop the bowler (gesture or button): allowed before the delivery commitment point only. */
 function holdBowler(reason='button'){const s=engine.current.getSnapshot();if(s.phase==='bowling'){if(!engine.current.holdBowler()){cancelRef.current=`${reason}: rejected (past the commitment point)`;return false;}cancelRef.current=`${reason}: run-up stopped at ${s.time.toFixed(2)} s`;}else if(s.phase!=='ready')return false;else cancelRef.current=`${reason}: held before the run-up`;heldRef.current=true;setHeld(true);auto.current=0;setSnap(engine.current.getSnapshot());return true;}
 function readyUp(){heldRef.current=false;setHeld(false);setInspect(null);auto.current=0;}
 /** Field inspection: bearing in degrees from the striker (0 = toward the bowler, +90 = off side). */
 function lookAt(bearing:number|null){const s=engine.current.getSnapshot();if(bearing!==null&&s.phase!=='ready'&&!heldRef.current)return;if(bearing!==null){heldRef.current=true;setHeld(true);}setInspect(bearing);}
 /** Natural interaction gestures: separate from bat control, only in permitted match states. */
 function gestureState():GestureState{
  if(screenRef.current!=='play'||sessionRef.current==='free'||inputRef.current!=='camera')return 'other';
  const s=engine.current.getSnapshot();
  if(s.phase==='ready')return inspectRef.current!==null?'inspection':heldRef.current?'held':'pre-delivery';
  if(s.phase==='bowling'&&s.stage==='runup'&&s.time<(s.releaseTime??RELEASE_TIME)-Engine.COMMIT_BEFORE_RELEASE)return 'pre-delivery';
  return s.phase==='bowling'?'delivery':s.phase==='flight'?'in-play':'other';
 }
 /** Recent drawn-bat frames: 1 = inferred (beyond the newest measurement), 0 = measured. */
 const inferredFrames=useRef<number[]>([]);
 /** Authoritative drawn bat in play: the physics' own samples, interpolated (playout.ts). */
 const batPlayout=useRef(new BatPlayout());
 // Free-Style phases 1-2 (docs/FREESTYLE_PLAN.md): a linked, calibrated phone drives the bat's direction and the swing
 // timing; the camera keeps giving the grip position. Without phone samples for 300 ms the camera bat takes over.
 const lastHit=useRef<{t:number;point:{x:number;y:number;z:number};edge?:boolean}|null>(null),hitStopUntil=useRef(0);
 function clearImpact(){
  lastHit.current=null;
  hitStopUntil.current=0;
 }
 const reducedMotion=typeof matchMedia==='function'&&matchMedia('(prefers-reduced-motion: reduce)').matches;
 // The sweep between the live picture and a replay, as on television. It covers the picture for a moment; the cut falls in it.
 const wipeEl=useRef<HTMLDivElement>(null),wiped=useRef(false);
 function wipe(){const el=wipeEl.current;if(wiped.current||reducedMotion||!el)return;wiped.current=true;el.classList.remove('go');void el.offsetWidth;el.classList.add('go');}
 const phone=useRef<PhoneBatLink|null>(null),camGrip=useRef(new CameraGrip()),[phoneRoom,setPhoneRoom]=useState<string|null>(null),[phoneState,setPhoneState]=useState<PhoneLinkState|'off'>('off');
 // A connected phone only owns the bat after a rotation was paired with a fresh hand.
 const phoneOn=()=>!!phone.current?.active && camGrip.current.paired(performance.now(),phoneLastAt.current);
 type PhoneSample = {dir:PhoneVec;atMs:number};
 const phoneQueue=useRef<PhoneSample[]>([]),phoneLastAt=useRef(-Infinity);
 function resetPhoneInput(){
  phoneQueue.current.length=0;
  phoneLastAt.current=-Infinity;
  camGrip.current.reset();
 }
 function phoneDir(dir:PhoneVec,atMs:number){
  if(screenRef.current!=='play')return;
  const q=phoneQueue.current;
  if(atMs<=(q.at(-1)?.atMs??phoneLastAt.current))return;
  if(q.length>=64)q.shift();
  q.push({dir,atMs});
 }
 // Process buffered rotations after the engine clock catches up to the camera.
 function flushPhone(){
  const q=phoneQueue.current;
  if(!q.length)return;
  const now=performance.now();
  if(screenRef.current==='play'&&phone.current?.active&&camGrip.current.sample(now)){
   for(const p of q){
    if(p.atMs<=phoneLastAt.current || now-p.atMs>=PHONE_STALE_MS)continue;
    // A matching camera sample may have arrived since this rotation was queued.
    const camera=camGrip.current.sample(now,p.atMs);
    if(!camera)continue;
    const {grip,body}=camera, {dir}=p;
    const tip={x:grip.x+dir.x*BAT_LENGTH_M,y:grip.y+dir.y*BAT_LENGTH_M,z:grip.z+dir.z*BAT_LENGTH_M};
    phoneLastAt.current=p.atMs;
    engine.current.batSample(grip,tip,engineLag(now-p.atMs),true,body,'phone');
    batPlayout.current.push(p.atMs,grip,tip,now);
   }
  }
  q.length=0;
 }
 function phoneSwing(sw:PhoneSwing&{tipVel:PhoneVec|null}){setLastSwing({shot:'straight',power:sw.power,direction:0,at:Date.now(),confidence:1});
  if(screenRef.current!=='play'||!readyRef.current||!camGrip.current.sample(performance.now(),sw.peakTime))return;const lagS=engineLag(performance.now()-sw.peakTime),shape=guideShape(sw.tipVel?phoneShape(camGrip.current.refineVelocity(sw.tipVel,performance.now(),sw.peakTime),liveOpts.current.hand==='left'?-1:1):{angleDeg:0,elevDeg:4,speed:sw.peakDps*Math.PI/180*SWEET_LEVER_M},tracked(controlRef.current)),ok=engine.current.refineSwing(shape)||engine.current.swing('straight',sw.power,lagS,shape);
  if(import.meta.env.DEV){const g=window as unknown as {__swings?:unknown[]};(g.__swings??=[]).push({src:'phone',ok,lag:+lagS.toFixed(3),reject:engine.current.swingReject});}}
 // Physics V2: commit the hit as soon as the phone's gyro sees a swing start (timed at its predicted peak), so the drawn
 // bat can bend onto the ball before the impact; the full swing then refines the shot's shape if it is still ahead.
 function phoneSwingStart(st:{startTime:number;predictedPeak:number;tipVel:PhoneVec|null}){if(screenRef.current!=='play'||!readyRef.current||!camGrip.current.sample(performance.now(),st.startTime)||controlRef.current==='natural')return;
  const age=performance.now()-st.predictedPeak;
  // A batched rotation can arrive after its predicted peak. Preserve that timing on the engine clock.
  const lagS=age>=0?engineLag(age):age/1000*(engine.current.inputTimeScale||1),v=st.tipVel;
  const prov=v?phoneShape({x:v.x*2.2,y:v.y*2.2,z:v.z*2.2},liveOpts.current.hand==='left'?-1:1):{angleDeg:0,elevDeg:4,speed:18};
  const ok=engine.current.swing('straight',.8,lagS,guideShape({...prov,speed:Math.max(14,prov.speed)},tracked(controlRef.current)));
  if(import.meta.env.DEV){const g=window as unknown as {__swings?:unknown[]};(g.__swings??=[]).push({src:'phone-start',ok,lag:+lagS.toFixed(3),reject:engine.current.swingReject});}}
 const [phoneProblem,setPhoneProblem]=useState('');
 /** "Phone as a bat" on the set-up: the phone plays without a camera and stays connected from match to match. */
 const [phoneBat,setPhoneBat]=useState(false),phoneBatRef=useRef(false),hand_=useRef(hand);hand_.current=hand;
 function usePhoneBat(on:boolean){if(phoneBatRef.current===on)return;if(phone.current)stopPhone();phoneBatRef.current=on;setPhoneBat(on);}
 /** The phone that helps the camera ends with the camera. */
 function dropPhone(){if(phone.current&&!phoneBatRef.current)stopPhone();}
 /** The phone is this innings' bat but sends nothing now: the next ball waits for it (a tap still starts it, for the buttons). */
 const phoneAway=()=>phoneBatRef.current&&!!phone.current&&roleRef.current==='bat'&&!phone.current.active;
 function startPhone(alone:boolean){phone.current?.close();setPhoneProblem('');const room=newRoom(undefined,new URLSearchParams(location.search).get('link')==='direct'||undefined),link=new PhoneBatLink(room,{onProblem:setPhoneProblem,onCalibrated:()=>{
    phoneQueue.current.length=0;
    phoneLastAt.current=-Infinity;
    engine.current.resetBatSweep();
    batPlayout.current.reset();
  },onState:s=>{if(s!=='calibrated')resetPhoneInput();setPhoneState(s);},...(alone?{onStroke:phoneStroke,onGo:phoneGo}:{onDir:phoneDir,onSwing:phoneSwing,onSwingStart:phoneSwingStart})});phone.current=link;setPhoneRoom(room);link.connect();}
 function stopPhone(){resetPhoneInput();phone.current?.close();phone.current=null;setPhoneRoom(null);setPhoneState('off');}
 /** Wall-clock -> engine-timeline mapping for camera samples. */
 const engineClock=useRef(new EngineClock());
 function engineLag(ageMs:number){const lag=engineClock.current.lagOf(performance.now()-ageMs);return lag??ageMs/1000;}
 /** Last pose time fed to the gesture recognizer: a long gap means a partial hold must not carry over. */
 const gestureT=useRef(-Infinity);
 function handleGesture(frame:PoseFrame){
  if(frame.timestamp-gestureT.current>400)gestures.current.reset();gestureT.current=frame.timestamp;
  const st=gestureState();const cmd=gestures.current.update(frame,st);const p=gestures.current.pending;
  setGestureHint(p&&st!=='delivery'&&st!=='in-play'?`${p.candidate}${p.sector?' '+p.sector:''} ${Math.round(p.progress*100)}%`:'');
  if(!cmd)return;
  logEvent({type:'gesture',command:cmd.type,sector:cmd.sector??'',confidence:+cmd.confidence.toFixed(2),state:st});
  if(cmd.type==='stop')holdBowler('gesture');else if(cmd.type==='ready')readyUp();else if(cmd.type==='inspect'&&cmd.bearingDeg!==undefined)lookAt(cmd.bearingDeg);
 }
 // A new version of the game: offered in the lobby, never during a match (appUpdate.ts).
 const [updateReady,setUpdateReady]=useState(false),updates=useRef<AppUpdates|null>(null);
 useEffect(()=>{
  if(!import.meta.env.PROD||!('serviceWorker'in navigator))return;
  updates.current=startAppUpdates(navigator.serviceWorker,new URL(import.meta.url).pathname,()=>setUpdateReady(true));
  const back=()=>{if(!document.hidden&&screenRef.current!=='play')updates.current?.check();};
  document.addEventListener('visibilitychange',back);
  return()=>document.removeEventListener('visibilitychange',back);
 },[]);
 useEffect(()=>{if(screen==='lobby')updates.current?.check();},[screen]);
 function skipReplay(){wiped.current=false;endShow();endWalk();reviewing.current=null;player.current.stop();setReplaying(false);if(arena.current)arena.current.replaying=false;}
 useEffect(()=>{
   if(!host.current)return;
   let alive=true,id=0,last=0,ui=0,balls=0,worldReady=false;
   const perf=new URLSearchParams(location.search).has('perf')?new PerfOverlay(document.body):null;
   const timings=perf&&new URLSearchParams(location.search).has('probe')?new DeliveryTiming():null;
   deliveryTiming.current=timings;
   let lastScreen:Screen|undefined,lastBackdrop=-1,lastDraw=0,lastCall=0,drawCap=0,drawDt=0;
   // Events already handled this delivery, keyed by content: a latency rewind replaces the tail of the event list, and
   // the list is capped, so a running count would skip or repeat events.
   const seen=new Set<string>();
   const budgetOn=new URLSearchParams(location.search).get('budget')!=='0';
   // Camera-play render frame-rate cap: from the adaptive render tier (adaptive.ts), or fixed by ?rfps= for measurement.
   const rq=new URLSearchParams(location.search);
   const warpOn=rq.get('warp')!=='0'; // ?warp=0: measure the raw drawn bat
   let renderFps=Math.min(60,Math.max(10,Number(rq.get('rfps')??30)||30));
   // Hardware-adaptive render (camera play): off when a render knob is fixed in the URL or ?adapt=0.
   const adaptOn=rq.get('adapt')!=='0'&&!rq.has('rscale')&&!rq.has('rshadow')&&!rq.has('rfps');
   const cadence=new CameraCadence(),adaptive=new AdaptiveRender(),poseWindow=new PoseWindow();
   function resetWindow(){cadence.reset();poseWindow.reset();adaptive.clearHistory();}
   // Graphics V3 step 10: dynamic render scale from frame time (all modes), tried before a camera-play tier drop.
   // ?dscale=0 holds it at 1 (measurement tools).
   const dscaleOn=rq.get('dscale')!=='0',scaler=new FrameScaler();
   let scaledQuality:GraphicsQuality|undefined;
   let scaleDue=false; // a new scale clears the canvas, so it is applied right before the next draw, never after one
   adaptive.beforeDrop=()=>{if(!dscaleOn||!scaler.stepDown())return false;scaleDue=true;return true;};
   if(import.meta.env.DEV)(window as unknown as {__scaler:FrameScaler}).__scaler=scaler;if(import.meta.env.DEV)(window as unknown as {__adaptive:AdaptiveRender}).__adaptive=adaptive;
   let stadium:Stadium;
   try{stadium=new Stadium(host.current,qualityRef.current);}catch(e){console.error(e);setCrash({title:'No 3D graphics.',text:'This browser could not start 3D graphics (WebGL 2). Close other tabs and restart, update the browser, or try another one.'});return;}
   arena.current=stadium;stadium.setQuality(qualityRef.current);
   if(import.meta.env.DEV||new URLSearchParams(location.search).has('probe')){(window as unknown as {__arena:Stadium}).__arena=stadium;(window as unknown as {__engine:typeof engine}).__engine=engine;}
   stadium.onProgress=f=>{if(alive)setProgress(p=>Math.max(p,Math.round(f*20)*5));};
   stadium.extrasReady.catch(()=>undefined).then(()=>{if(alive)setCrowdIn(true);window.dispatchEvent(new Event('crease:loaded'));});
   stadium.ready.then(()=>{if(alive){worldReady=true;setLoaded(true);if(import.meta.env.PROD&&'serviceWorker'in navigator)window.setTimeout(()=>void keepLoadedFiles(navigator.serviceWorker,loadedFiles(performance.getEntriesByType('resource'),location.origin)).catch(()=>undefined),4000);}}).catch(e=>{console.error(e);if(alive)setCrash({title:'The stadium did not load.',text:'Part of the game could not be downloaded. Check your internet connection and restart.'});});
   // Lost graphics: load again and go on with the match, as soon as someone is looking.
   let lost=false;
   const reloadLost=()=>{if(!lost||document.hidden||!alive)return;alive=false;
    if(planReload(sessionStorage,screenRef.current==='play'))location.reload();
    else setCrash({title:'The picture was lost.',text:'This device ran out of graphics memory. Close other apps or tabs and restart. Your match is saved up to the last ball. Settings, Graphics, Performance needs the least memory.'});};
   // No pause first: it steps back in the browser's history, and that cancels the reload.
   stadium.onContextLost=()=>{lost=true;reloadLost();};
   let failures=0;
   engineMounted.current=true;
   const pacer=new RefreshPacer(),phoneRate=new PhoneRate();
   let match:CricketGame|undefined;
   let appliedCameraTier:typeof adaptive.tier|undefined;
   function resetDraw(){timings?.reset();resetWindow();perf?.reset();pacer.reset();lastDraw=lastCall=drawDt=0;lastBackdrop=-1;}
   function draw(s:GameSnapshot,now:number,dt:number,cap:number,lobby:boolean,scale:boolean){
    drawDt+=dt;
    if(cap!==drawCap){drawCap=cap;lastDraw=0;pacer.reset();}
    const call=lastCall?now-lastCall:0;lastCall=now;
    // Webcam play is left out: pose inference shares the CPU/GPU, so its frame times would demote Auto to Low for every
    // later match (and keyboard play too). Camera play has its own controller (adaptive.ts).
    const measure=scale&&!lobby&&!stadium.replaying&&preference.current==='auto'&&inputRef.current!=='camera';
    if(!pacer.due(cap)){
     if(measure){const decision=graphics.sample(call);if(decision)setAutoQuality(decision);}
     return false;
    }
    const ms=lastDraw?now-lastDraw:0;
    lastDraw=now;
    if(scaleDue){scaleDue=false;stadium.setDynamicScale(scaler.scale);}
    const measureCamera=adaptOn&&!lobby&&inputRef.current==='camera';
    const start=performance.now();
    stadium.draw(s,drawDt,lobby,ms);drawDt=0;
    const end=performance.now();
    if(measureCamera)cadence.draw(end-start,ms);
    if(timings&&!lobby)timings.draw(end,end-start);
    if(!lobby)perf?.draws.record(end);
    if(measure){const decision=graphics.sample(call,ms);if(decision)setAutoQuality(decision);}
    if(stadium.phonePerformance&&inputRef.current!=='camera'&&!lobby&&scale&&!batterySaverRef.current&&phoneRate.sample(ms,end-start)){
     pacer.reset();scaler.reset();scaler.scale=PHONE_START_SCALE;scaleDue=true;logEvent({type:'frame-rate',fps:phoneRate.fps});
    }
    if(scale&&dscaleOn){
     scaler.budgetMs=1000/(cap||60);
     const value=scaler.update(ms,now,end-start);
     if(value!==null){scaleDue=true;logEvent({type:'render-scale',scale:value});}
    }
    return true;
   }
   // On a desktop an Auto decision waits for the next match: the grass, kit and light must not change during an over.
   let autoTier=graphics.tier;
   const scaleFloor=()=>qualityRef.current==='ultra'?0.7:qualityRef.current==='balanced'&&!graphics.touch?0.8:0.6;
   const requestedQuality=()=>preference.current==='auto'?autoPicture(graphics.touch?graphics.tier:autoTier,inputRef.current==='camera'):preference.current;
   function applyGraphics(phase:GameSnapshot['phase'],view:Screen){
    const requested=requestedQuality();
    if(requested!==qualityRef.current&&phase==='ready'){
     stadium.setQuality(requested);qualityRef.current=requested;
    }
    if(scaledQuality!==qualityRef.current){
     scaledQuality=qualityRef.current;scaler.minScale=scaleFloor();
     scaler.reset();
     if(dscaleOn&&scaledQuality==='low')scaler.scale=stadium.phoneDisplay?PHONE_START_SCALE:0.85;
     scaleDue=false;stadium.setDynamicScale(view==='play'?scaler.scale:1);
    }
   }
   // Dev-only __freeze: game time stops (dt 0) while frames keep drawing, so probes can inspect a moving ball.
   // Playability V4 Beginner: game time slows near the bat (slowK, from the previous frame's snapshot).
   let slowK=1;
   let hudStage:GameSnapshot['stage'],hudPhase:GameSnapshot['phase'],hudCanRun:boolean|undefined;
   const stateOutput=document.getElementById('game-state');
   // Keep simulation and input at display cadence. Only gate the expensive 3D draws.
   const frame=(now:number)=>{
    id=0;
    if(!alive||document.hidden)return;
    id=requestAnimationFrame(frame);
    // One bad frame is reported and skipped. A game that fails in every frame says so.
    try{play(now);failures=0;}catch(e){reportError(e);if(++failures>30){alive=false;if(screenRef.current==='play')pause();setCrash({text:'Something went wrong in the game. Your match is saved up to the last ball.'});}}
   };
   const play=(now:number)=>{
    const elapsed=last?now-last:0,realDt=Math.min(elapsed/1000,MAX_FRAME_DT);
    last=now;
    pacer.observe(elapsed,inputRef.current==='camera');
    if(!worldReady)return;
    const view=screenRef.current;
    if(view==='play'&&match!==engine.current){
     match=engine.current;balls=match.getSnapshot().history.length;
     if(stadium.phoneDisplay)phoneRate.begin();
     if(preference.current==='auto'&&inputRef.current!=='camera'){autoTier=graphics.begin();setAutoQuality(autoTier);}
    }
    if(view!=='play'&&requestedQuality()!==qualityRef.current){
     applyGraphics(engine.current.getSnapshot().phase,view);
    }
    if(view!==lastScreen){
     lastScreen=view;scaleDue=false;resetDraw();slowK=1;ui=0;
     stadium.setDynamicScale(view==='play'?scaler.scale:1);
    }
    const cameraSetup=view==='camera';
    if(view!=='play'&&!(cameraSetup&&video.current?.srcObject)){
     appliedCameraTier=undefined;resetWindow();
     stadium.setCameraBudget(false,cameraSetup);
     stadium.setLiveBat(null);stadium.setLiveBody(null);stadium.replaying=false;
     if(view==='results'||view==='break'||stadium.debug||lastBackdrop!==stadium.backdropVersion){
      const s=engine.current.getSnapshot();
      if(import.meta.env.DEV)(window as unknown as {__snap:GameSnapshot}).__snap=s;
      if(stadium.debug)draw(s,now,realDt,0,true,true);
      else if(view==='results'||view==='break')draw(s,now,realDt,15,false,false);
      else{stadium.draw(s,0,true);lastBackdrop=stadium.backdropVersion;setDrawn(true);}
     }
     return;
    }
    const dt=(import.meta.env.DEV&&(window as unknown as {__freeze?:boolean}).__freeze)||now<hitStopUntil.current?0:realDt*slowK;
    if(view==='play'){
     telemetry.current.recordFrame(elapsed);
     const p0=physDiag||perf?performance.now():0;
     // At most six 1/120 s physics steps per frame: a slow frame must not make the next one slower (on a phone the
     // catch-up spiralled to 180 ms updates at the delivery). Longer frames lose time; EngineClock maps input exactly.
     engine.current.update(Math.min(dt,MAX_PLAY_DT));
     if(physDiag){physMs.current.push(performance.now()-p0);if(physMs.current.length>240)physMs.current.shift();}
     perf?.frame(elapsed,performance.now()-p0,stadium,motion.current);
    }
    const s=engine.current.getSnapshot();engineClock.current.record(manualBatter()?now:performance.now(),s.time);
    if(timings){
     if(view!=='play'||s.phase==='paused'||player.current.active)timings.reset();
     else{
      const sample=timings.transition(s.stage,performance.now());
      if(sample)console.info('crease-delivery '+JSON.stringify({...sample,delegate:motion.current?.delegate}));
     }
    }
    if(view==='play')applyGraphics(s.phase,view);
    if(manualBatter())batting.pollGamepad(standardGamepad(),performance.now(),manualEnabled()&&(s.phase==='ready'||s.phase==='bowling'||s.phase==='flight'));
    engine.current.moveStriker(manualEnabled()?batting.move:0);
    flushPhone();
    slowK=inputRef.current==='camera'&&(controlRef.current==='beginner'||controlRef.current==='swing'&&matchNow.current?.difficulty==='practice')&&screenRef.current==='play'&&!player.current.active?slowMoScale(s):1;
    if(cameraSwings()&&manualEnabled()){
     const w=waited.current;
     if(s.phase!=='bowling'){w.ms=0;w.start=null;}
     else if(!s.manualBatting?.timing&&swingWait(s,motion.current?.strikeStage??'still',w.ms)){w.start??={wallMs:now,time:s.time,speed:slowK};w.ms+=elapsed;slowK=Math.min(slowK,WAIT.factor);}
    }
engine.current.inputTimeScale=slowK;
    // Timing marker every frame (not at the 80 ms UI rate): from the release to the contact, zones = real windows.
    {const tm=timingMarker.current;if(tm){const tb=s.manualBatting?battingMeter(s):timingBar(s),m=tb?.marker;tm.style.opacity=m==null?'0':'1';if(m!=null)tm.style.left=`${m*100}%`;tm.classList.toggle('in-window',m!=null&&!!tb&&m>=tb.good[0]&&m<=tb.good[1]);}}
    // Authoritative events -> audio (never the other way round).
    const evs=s.events??[];if(!evs.length)seen.clear();if(import.meta.env.DEV){(window as unknown as {__events:unknown}).__events=evs;(window as unknown as {__snap:unknown}).__snap=s;}
    for(const e of evs){const k=`${e.t.toFixed(4)}|${e.type}|${e.detail??''}|${e.fielder??''}`;if(seen.has(k))continue;seen.add(k);
     gameAudio.current.play(e);if(screenRef.current==='play'&&!player.current.active)commentary.current?.onEvent(e,s);
     if(e.type==='bat'&&e.x!==undefined&&e.y!==undefined&&e.z!==undefined){lastHit.current={t:e.t,point:{x:e.x,y:e.y,z:e.z},edge:e.detail==='edge'};
      // Physics V2 step 4: impact feel (hit-stop, camera kick, phone buzz; the bat shudders on an edge in the warp).
      if(screenRef.current==='play'&&!player.current.active){const f=impactFeel(e.detail??'good',e.value??0);const nowMs=performance.now();
       if(f.stopMs>0&&!reducedMotion)hitStopUntil.current=nowMs+f.stopMs;
       if(f.kickPx>0&&host.current&&!reducedMotion){host.current.style.setProperty('--kick',`${f.kickPx}px`);host.current.classList.remove('kick');void host.current.offsetWidth;host.current.classList.add('kick');}
       if(phoneOn()||phoneBatRef.current)phone.current?.buzz(f.buzzMs,f.shudder);}}
     if(e.type==='verdict'&&screenRef.current==='play'){const v=s.verdict&&s.verdict.kind===e.detail?s.verdict:{kind:e.detail as BatVerdict,timing:e.value??null};// Playability V4 feedback: how early / late in ms, a screen glow on a good hit and (camera Easy) the pace ladder.
      const feedback=s.manualBatting?.feedback, timing=s.manualBatting?.timing;
      if(feedback&&timing&&manualBatter()){
       const kind=feedback==='red'?'miss':feedback==='yellow'?'edge':timing.quality==='perfect'?'perfect':'clean';
       if(feedback==='green')setHitGlow(g=>g+1);
       if(navigator.maxTouchPoints>0){try{navigator.vibrate?.(feedback==='green'?25:feedback==='yellow'?15:10);}catch{/* Haptics are optional. */}}
       if(s.timingError!==undefined)learnFrom(s.timingError*1000);
       showFlash((timing.quality==='good'&&s.timingError?`Good · a little ${s.timingError<0?'early':'late'}`:timing.label)+(feedback==='red'?(s.contactQuality==='miss'?' · Miss':' · Top edge'):feedback==='yellow'?' · Edged':'')+(s.manualBatting?.footwork==='good'?' · Good feet':s.manualBatting?.footwork==='poor'?' · Wrong place':''),kind);
       continue;
      }
      const ms=v.timing!=null&&(v.kind==='early'||v.kind==='late')?` · ${Math.round(Math.abs(v.timing)*1000)} ms`:'';
      let pace='';if(inputRef.current==='camera'&&controlRef.current!=='natural'){const before=ladder.current.step;ladder.current=climb(ladder.current,v.kind);if(ladder.current.step!==before){const band=engine.current.setPaceStep(ladder.current.step);if(band)pace=ladder.current.step>before?' · Pace up!':' · Pace down';}}
      if(v.kind==='perfect'||v.kind==='clean')setHitGlow(g=>g+1);
      // Auto timing fix: three swings in a row early (or late) by more than 60 ms move the saved offset halfway.
      let adj='';if(inputRef.current==='camera'&&controlRef.current!=='natural'&&!phoneOn()){/* the offset is the camera's; phone swings have their own clock */const te=v.timing??engine.current.swingReject?.timing??null;
       if(te!=null&&Number.isFinite(te)){timingErrs.current.push(te);const r=autoOffset(timingErrs.current,swingOffset.current);if(r.used){swingOffset.current=r.offset;saveOffset(r.offset);timingErrs.current=[];adj=' · Timing adjusted';}}}
      const hint=inputRef.current==='camera'?cameraHint({kind:v.kind,reject:engine.current.swingReject,outOfReach:engine.current.strokeOutOfReach}):null;
      showFlash(verdictLabel(v)+ms+pace+adj+(hint?` · ${hint}`:''),v.kind);}}
    if(s.history.length!==balls){balls=s.history.length;
      {const were=runsWere.current,now:Record<number,number>={};if(balls)for(const b of engine.current.battingCard.batters){now[b.id]=b.runs;const m=milestone(were[b.id]??0,b.runs);if(m&&!b.out&&b.id in were&&replaysRef.current&&!s.result)fifty.current={t:null,id:b.id,runs:m};}runsWere.current=now;}
      if(balls&&view==='play')keepMatch();const r=s.lastResult;
      // Replays for boundaries, wickets and close calls (never re-simulated).
      if(r&&(r.wicket||replaysRef.current&&(r.outcome==='four'||r.outcome==='six'))&&screenRef.current==='play'){const bat=evs.find(e=>e.type==='bat');const now2=now/1000;// Stage 8A: the clip starts 1.2 s before the bat contact (a six's flight alone can outlast a fixed 5.5 s window, which
      // dropped the contact from the replay); recorder holds 12 s.
      const looked=s.review?.stage==='done'; // the third umpire has shown it already
      const before=bat?Math.min(11,Math.max(5.5,s.time-bat.t+1.2)):5.5;show.current={left:r.wicket?PARTY_SECONDS:1.3,party:r.wicket,clip:replaysRef.current&&!looked?recorder.current.clip(before):null,contact:bat?now2-(s.time-bat.t):null};
      if(r.wicket){setFlash(null);setWicketCard({who:outName(),how:(r.dismissal??r.outcome??'out').replace(/-/g,' '),bowler:nameOf(s.delivery?.bowler??''),score:`${s.score}/${s.wickets}`});
       const card=engine.current.battingCard,out=engine.current.lastOut,next=card.batters.length-1;
       // Nobody comes in when it was the last wicket or the last ball.
       if(replaysRef.current&&out!==null&&!s.result&&s.balls<(s.overs??1)*6&&(next===card.striker||next===card.nonStriker))walk.current={t:null,out,next,other:next===card.striker?card.nonStriker:card.striker,how:(r.dismissal??r.outcome??'out').replace(/-/g,' ')};}}}
    if(show.current&&view==='play'&&s.phase!=='paused'&&(show.current.left-=dt)<=WIPE_COVERS&&show.current.clip&&s.phase!=='complete')wipe();
    if(show.current&&view==='play'&&show.current.left<=0){const {clip,contact}=show.current;endShow();wiped.current=false;if(clip&&s.phase!=='complete'&&player.current.start(clip,contact))setReplaying(true);}
    if(fifty.current&&view==='play'&&s.phase!=='paused'&&(fifty.current.t!==null&&(fifty.current.t+=dt)>=MILESTONE_SECONDS||s.phase==='complete'))endWalk();
    if(walk.current&&view==='play'&&s.phase!=='paused'){
     const w=walk.current;
     if(w.t!==null&&(w.t+=dt)>=WALK_SECONDS)endWalk();else if(s.phase==='complete')endWalk();
    }
    arena.current?.setParty(!!show.current?.party||walk.current?.t!=null&&walkPicture(walk.current.t,1).who==='out');
    if(view==='play'&&!player.current.active&&!s.review)recorder.current.push(now/1000,s,inputRef.current==='camera'?lastWorldBat.current:null);
    const blocked=heldRef.current||inspectRef.current!==null||player.current.active||show.current!==null||walk.current!==null||fifty.current!==null;
    // Pacing: entering 'ready' after a delivery (result or a stopped run-up) -> the bowler walks back to the mark first
    // (same duration the renderer animates), then the batter gets the settle time before the next automatic ball.
    // Single timer for the walk-back: it gates the next ball here and drives the stadium's bowler, so they cannot
    // disagree. It does not advance during a replay or a pause; resuming from 'paused' continues the same walk.
    if(s.phase!==lastPhase.current){
      if(s.phase==='result'||s.phase==='complete')batting.endBall();
      if(s.phase==='ready'&&lastPhase.current!=='paused'){readyFor.current=0;walkNeeded.current=lastPhase.current==='result'||lastPhase.current==='bowling';if(walkNeeded.current)walkId.current++;
       {const next=lastPhase.current==='result'&&replaysRef.current&&!reducedMotion&&inputRef.current==='manual'&&arena.current?.director.ballView==='follow'&&s.balls%6!==0&&!show.current&&!walk.current&&!fifty.current?cutawayAfter(s.history.length,s.lastResult,(s.bowling?.timeline.walkBack??0)+BALL_GAP[ballGapRef.current],(s.runners?.[0]?.z??1)<0):null;cut.current=next&&{...next,t:0,ball:s.history.length};}
       if(s.bowling?.order&&lastPhase.current==='result'&&currentOver(s.history).left===0)commentary.current?.newBowler(nameOf(s.bowling.bowler),bowlerType(s.bowling));}
      lastPhase.current=s.phase;
    }
    const walkT=walkNeeded.current?(s.bowling?.timeline.walkBack??0):0;
    if(s.phase==='ready'&&screenRef.current==='play'&&!player.current.active&&!show.current?.party)readyFor.current+=dt;
    arena.current?.setBowlerWalk(walkId.current,walkT>0?readyFor.current/walkT:1);
    atMarkRef.current=s.phase!=='ready'||readyFor.current>=walkT;
    const settle=BALL_GAP[ballGapRef.current];
    if(screenRef.current==='play'&&s.phase==='ready'&&autoRef.current&&roleRef.current!=='bowl'&&canBowl()&&!blocked&&!phoneAway()){auto.current+=dt;if(auto.current>=settle){startBall();auto.current=0;}}else auto.current=0;
    if(cameraSwings()&&motion.current){
     arena.current?.setLiveBat(null);arena.current?.setLiveBody(null);
     const root=motion.current.body?.root,edge=!player.current.active&&root?.nearEdge?root.edge:null;if(edge!==edgeRef.current){edgeRef.current=edge;setEdgeHint(edge);}
     motion.current.setFrozen(s.phase==='bowling'||s.phase==='flight');
    }else if(inputRef.current==='camera'&&motion.current){
      // Render-rate bat: bounded extrapolation of the latest tracked pose, mapped with the same transform as the physics bat.
      // In play the drawn bat is the authoritative bat playout (packages/cricket/playout.ts): the samples the physics
      // received, interpolated exactly as the collision sweep does, at a playout time just behind the newest sample.
      // Camera setup (no physics yet) shows the latest pose.
      const o=liveOpts.current;
      const played=screenRef.current==='play'?batPlayout.current.sample(now):null;
      const pose=played||(screenRef.current==='play'&&batPlayout.current.missing)?null:motion.current.sampleBat(now);
      const wb=played?{grip:played.grip,tip:played.tip}:pose&&(screenRef.current==='play'||screenRef.current==='camera')?batToWorld(pose,{hand:o.hand,mode:o.control,movement:o.movement,sensitivity:o.sensitivity,neutral:motion.current.neutral}):null;
      if(import.meta.env.DEV)(window as unknown as {__playoutBat:unknown}).__playoutBat=played;
      if(played){inferredFrames.current.push(played.inferredMs>0?1:0);if(inferredFrames.current.length>120)inferredFrames.current.shift();}
      // Physics V2 step 1: the drawn bat (and the hands, by IK) bends to meet the ball at a committed impact and holds on
      // the contact point for a moment (contactWarp.ts). Drawing only: the physics bat is untouched.
      let drawnBat=wb&&screenRef.current==='play'&&warpOn?warpBat(wb,{time:s.time,ball:s.ball,pendingImpact:engine.current.pendingImpactTime,lastHit:lastHit.current}):wb;
      {const lh=lastHit.current,sh=!reducedMotion&&lh?.edge&&drawnBat?shudder(s.time-lh.t):0;if(sh&&drawnBat)drawnBat={...drawnBat,tip:{x:drawnBat.tip.x+sh,y:drawnBat.tip.y,z:drawnBat.tip.z+sh*.5}};}
      lastWorldBat.current=wb;if(!player.current.active)arena.current?.setLiveBat(drawnBat?{grip:drawnBat.grip,tip:drawnBat.tip}:null);
      const bw=wb&&!player.current.active?motion.current.bodyWorld:null;arena.current?.setLiveBody(bw);
      const root=motion.current.body?.root;
      const edge=!player.current.active && root?.nearEdge ? root.edge : null;if(edge!==edgeRef.current){edgeRef.current=edge;setEdgeHint(edge);}
      motion.current.setFrozen(s.phase==='bowling'||s.phase==='flight');
    }else{arena.current?.setLiveBat(null);arena.current?.setLiveBody(null);}
    if(view==='play'&&s.phase==='complete'&&!show.current){setSnap(s);skipReplay();inningsOver(s);return;}
    // Camera setup: the stadium is only a backdrop, so draw it ~8 fps and leave the CPU/GPU to pose detection.
    // Camera play shares the GPU with pose detection: cap 3D at ~30 fps and render at the adaptive tier's scale (never below
    // SCALE_FLOOR 0.6, Playability V4) without MSAA (Stage 6
    // measured: inference ~72 -> ~42 ms and ~7 -> ~19 poses/s in game; docs/MOTION_OPTIMIZATION.md).
    const camPlay=inputRef.current==='camera'&&screenRef.current==='play'&&budgetOn;
    const cameraActive=inputRef.current==='camera'&&(cameraSetup||motion.current!==null);
    arena.current?.setCameraBudget(camPlay,cameraActive);
    if(!camPlay)appliedCameraTier=undefined;
    // Once a second: accepted poses and p95 sample age from the motion pipeline drive the render tier.
    // The graphics setting is the adaptive controller's ceiling (Ultra may reach 'full', Performance stays at 'lean' or below).
    adaptive.setCeiling(qualityRef.current==='low'?2:0);adaptive.limits=cameraSwings()?ADAPT_SWING:ADAPT;
    const baseFloor=scaleFloor();
    scaler.minScale=camPlay&&adaptOn?usefulMinimum(baseFloor,appliedCameraTier?.scale??1):baseFloor;
    if(camPlay&&adaptOn&&motion.current&&readyRef.current&&s.phase!=='paused'&&!settingsRef.current){
     const sample=poseWindow.sample(motion.current.stats,now,motion.current.quality.trusted.count);
     if(sample){
      adaptive.update(sample,now);
      if(stadium.phoneDisplay||batterySaverRef.current||player.current.active||adaptive.tier.fps<30)cadence.reset();
      else cadence.sample(sample,now);
     }
    }else resetWindow();
    if(camPlay&&adaptOn&&s.phase==='ready'&&appliedCameraTier!==adaptive.tier){
     appliedCameraTier=adaptive.tier;
     scaler.minScale=usefulMinimum(baseFloor,appliedCameraTier.scale);
     if(dscaleOn&&scaler.scale<scaler.minScale){
      scaler.scale=scaler.minScale;
      scaleDue=true; // applied with the next draw: resizing on its own shows a blank frame
     }
     stadium.setRenderTier(appliedCameraTier);renderFps=appliedCameraTier.fps;
     logEvent({type:'render-tier',tier:appliedCameraTier.name});
    }
    gameAudio.current.leanCrowd=stadium.phonePerformance;
    gameAudio.current.setAmbience(screenRef.current==='play'); // crowd bed during play only
    let drawSnap=s;
    if(player.current.active&&arena.current){const fr=player.current.step(dt);if(fr){drawSnap=fr.snap;arena.current.replaying=true;arena.current.setLiveBat(fr.bat);if(player.current.left<=WIPE_COVERS)wipe();}else{arena.current.replaying=false;setReplaying(false);wiped.current=false;}}
    else if(arena.current)arena.current.replaying=false;
    // The television director: the third umpire's screens, or a batter on his way out or in.
    host.current?.parentElement?.toggleAttribute('data-cutaway',!!cut.current&&cut.current.t>0);
    if(arena.current){
     // Begins with the picture in which the celebration or the replay is over: not one of the empty crease in between.
     if(walk.current?.t===null&&view==='play'&&s.phase==='ready'&&!show.current&&!player.current.active)walk.current.t=0;
     const r=s.review,on=!!r&&view==='play'&&s.phase!=='result'&&s.phase!=='complete'&&s.phase!=='ready',w=walk.current;
     if(on){
      if(!reviewing.current){
       const at=s.runners?.[r.appeal.runner]??{x:-.55,z:9.6},track=s.track??[];
       reviewing.current={clip:recorder.current.clip(12),setting:{hand:hand_.current==='left'?-1:1,bowlerSide:(s.runners?.[1]?.x??-1)>0?-1:1,release:s.releaseTime??RELEASE_TIME,arrive:s.contactTime,umpire:arena.current.umpireAt,batter:{x:at.x,z:at.z},pitched:pitchedAt(track,s.lbw?.pitch)}};
       arena.current.reviewScene.begin(track,s.lbw?.predicted??[],s.lbw?.pitch);
      }
      const {clip,setting}=reviewing.current,pic=reviewPicture(r,{...setting,umpire:arena.current.umpireAt}),frame=pic.at===null?null:frameAt(clip,pic.at);
      if(frame){drawSnap={...frame.snap,review:null};arena.current.replaying=true;arena.current.setLiveBat(frame.bat);}
      arena.current.setTelevision(pic);
     }else{
      reviewing.current=null;
      if(w&&w.t!==null&&view==='play'){
       const p=walkPicture(w.t,hand_.current==='left'?-1:1),gone=p.who==='out',id=gone?w.out:w.next;
       arena.current.setTelevision({shot:p.shot,walk:{who:p.who,x:p.x,z:p.z,v:p.v,yaw:Math.atan2(p.dx,p.dz),pair:[id,w.other]}});
       if(walkCardFor.current!==id){walkCardFor.current=id;
        const side:Side=roleRef.current==='bowl'?'them':'you',b=engine.current.battingCard.batters[id];
        setWalkCard({gone,name:playerName(side,id),number:playerNumber(side,id),detail:gone?w.how:id===0||id===1?'Opening batter':`Coming in at number ${id+1}`,score:gone?String(b?.runs??0):'',balls:gone?String(b?.balls??0):''});}
      }else{
       const f=fifty.current,c=cut.current,hand=hand_.current==='left'?-1:1 as const;
       if(f?.t===null&&view==='play'&&s.phase==='ready'&&!show.current&&!player.current.active&&!w){f.t=0;arena.current.cheerCrowd(1);commentary.current?.milestone(f.runs);
        const side:Side=roleRef.current==='bowl'?'them':'you',b=engine.current.battingCard.batters[f.id];
        setWalkCard({gone:false,name:playerName(side,f.id),number:playerNumber(side,f.id),detail:`${f.runs===50?'FIFTY':f.runs===100?'HUNDRED':f.runs} · ${b?.runs??f.runs} from ${b?.balls??0} balls`,score:'',balls:''});}
       if(f&&f.t!==null&&view==='play'){
        const card=engine.current.battingCard,up=Math.min(1,Math.max(0,(f.t-.35)/.5,0))*Math.min(1,Math.max(0,(MILESTONE_SECONDS-f.t)/.4));
        arena.current.setTelevision({shot:milestoneShot(f.t,hand,{x:-.55*hand,z:9.5}),raise:up*up*(3-2*up),pair:[f.id,f.id===card.striker?card.nonStriker:card.striker]});
       }else if(c&&view==='play'&&s.phase==='ready'&&!heldRef.current&&inspectRef.current===null&&!player.current.active&&!show.current&&!w&&(c.t+=dt)<c.seconds)
        arena.current.setTelevision({shot:cutaway(c.kind,c.t,{hand,ball:c.ball,bowler:arena.current.bowlerAt,batter:{x:-.55*hand,z:9.5}})});
       else{if(s.phase!=='paused')cut.current=null;if(!f&&walkCardFor.current!==null)walkCardFor.current=null;arena.current.setTelevision(null);}
      }
     }
    }
    const menuOpen=settingsRef.current||s.phase==='paused';
    const limit=batterySaverRef.current||menuOpen||(stadium.phoneDisplay&&(camPlay||!stadium.phonePerformance))?30:stadium.phoneDisplay?phoneRate.fps:0;
    const cameraCap=adaptOn&&renderFps===30&&!player.current.active?cadence.fps:renderFps;
    const cap=cameraSetup?8:camPlay?Math.min(cameraCap,limit||Infinity):limit;
    // Controls v2: while the manual batter aims (stick or swipe off centre), an arrow on the turf shows the shot direction.
    {const aim=batting.aim,show=manualBatter()&&!player.current.active&&(s.phase==='ready'||s.phase==='bowling')&&Math.hypot(aim.x,aim.y)>.25;
     if(show){const a=batting.direction.angle*Math.PI/180,side=batting.hand==='left'?-1:1;arena.current?.setAimArrow({x:Math.sin(a)*side,z:-Math.cos(a)},(batting.hand==='left'?.65:-.65)+(s.manualBatting?.shift??0));}
     else arena.current?.setAimArrow(null,0);}
    const drew=draw(drawSnap,now,cameraSetup?realDt:dt,cap,cameraSetup,!cameraSetup&&!menuOpen);
    // Playability V4 swing-now ring (camera Beginner / Easy): closes on the ball as it reaches the bat.
    const rg=ringEl.current;
    if(rg){
     const level=drawSnap.manualBatting?.difficulty,buttons=manualBatter()&&inputRef.current==='manual'&&(timingRingRef.current==='on'||timingRingRef.current==='auto'&&level!=='pro');
     const show=(buttons||inputRef.current==='camera'&&controlRef.current!=='natural')&&screenRef.current==='play'&&!player.current.active;let hitNow=false;
     // The projected ball only changes after a scene draw. Keep the ring in
     // sync with it without forcing layout on skipped display refreshes.
     if(!show)rg.style.opacity='0';
     else if(drew){
      const moment=buttons?pressMoment(drawSnap):null,rv=buttons?moment&&ringView({...drawSnap,...moment}):ringView(drawSnap),bs=rv?stadium.ballScreen():null;hitNow=buttons&&!!rv?.now;
      if(!rv||!bs||!host.current)rg.style.opacity='0';
      else{
       const hr=host.current.getBoundingClientRect(),size=ringSize(bs.r,buttons)*rv.scale;
       rg.style.opacity=String(rv.opacity);rg.style.width=rg.style.height=`${size}px`;
       rg.style.transform=`translate(${hr.left+bs.x-size/2}px,${hr.top+bs.y-size/2}px)`;
       rg.classList.toggle('now',rv.now);
      }
     }
     const step=buttons?String(stepToward(drawSnap,batting.direction.angle,batting.hand)):'0';if(rg.parentElement&&rg.parentElement.dataset.step!==step)rg.parentElement.dataset.step=step;
     rg.classList.toggle('buttons',buttons);
     // The Hit button lights up at the same moment, for a player who looks at the ball and feels for the button.
     if(hitNow!==(rg.dataset.hit==='1')){rg.dataset.hit=hitNow?'1':'';rg.parentElement?.toggleAttribute('data-hit-now',hitNow);}
    }
    radar.current?.draw(s,now,manualBatter()&&!heldRef.current?batting.aim:null);
    // The cursor and automation clock follow simulation, even between React commits.
    const leanHud=stadium.phonePerformance&&manualBatter()&&!physDiag;
    if(leanHud&&stateOutput){
     stateOutput.dataset.time=String(s.time);
     stateOutput.dataset.contact=String(s.manualBatting?.arrival?.contact??s.contactTime);
    }
    ui+=realDt;
    const changed=hudStage!==s.stage||hudPhase!==s.phase||hudCanRun!==s.manualBatting?.canRun;
    // Keep stage changes immediate. During a busy delivery the score
    // rarely changes, while the ball and timing ring have their own clock.
    const quietHud=camPlay&&s.phase==='bowling'&&!physDiag&&appliedCameraTier?.shadows===false;
    const hudInterval=quietHud ? .16 : !leanHud ? .08 : s.phase==='flight' ? .16 : s.phase==='ready' ? .4 : 1;
    if(ui>hudInterval||changed){
     hudStage=s.stage;hudPhase=s.phase;hudCanRun=s.manualBatting?.canRun;
     setPrepLeft(s.phase==='ready'&&view==='play'&&!freeBat()?{walk:!atMarkRef.current,left:Math.max(0,atMarkRef.current?settle-auto.current:walkT-readyFor.current)}:null);setSnap(s);setFps(arena.current?.fps??0);if(physDiag){const a=[...physMs.current].sort((x,y)=>x-y);setPhysP95(a.length?a[Math.floor(a.length*.95)]:0);}ui=0;}
   };
   if(!document.hidden)id=requestAnimationFrame(frame);
   const key=(e:KeyboardEvent)=>{
     if(screenRef.current!=='play'||settingsRef.current||e.ctrlKey||e.metaKey||e.altKey)return;
     const target=e.target instanceof HTMLElement?e.target:null;
     if(target?.closest('input,select,textarea,[contenteditable="true"]'))return;
     if(target?.closest('button')&&(!target.closest('[data-batting-controls]')||e.code==='Enter'||e.code==='Space'))return;
     const phase=engine.current.getSnapshot().phase,asked=engine.current.getSnapshot().review;
     if(asked&&phase!=='paused'&&phase!=='ready'&&e.code!=='Escape'){if(!e.repeat){if(e.code==='KeyT')askReview(true);else if(e.code==='KeyN'||e.code==='Enter')askReview(false);else if(e.code==='KeyK')skipCheck();}return;}
     if((walk.current?.t!=null||fifty.current?.t!=null)&&(e.code==='Space'||e.code==='KeyK')){e.preventDefault();if(!e.repeat)endWalk();return;}
     if(e.code==='Space'&&(phase==='ready'||phase==='paused')){
      e.preventDefault();
      if(!e.repeat){if(phase==='paused')resume();else if(canBowl()&&!heldRef.current&&!player.current.active)startBall();}
      return;
     }
     if(e.code==='Escape'){if(!e.repeat){if(phase==='paused')resume();else pause();}return;}
     if(roleRef.current==='bowl'){const L=['yorker','full','good','short','bouncer'] as const,N:Record<string,BowlLine>={KeyZ:'wide-off',KeyX:'off',KeyC:'middle',KeyV:'leg'};
      if(/^Digit[1-5]$/.test(e.code))setBowlPick(p=>({...p,length:L[Number(e.code.slice(-1))-1]}));if(N[e.code])setBowlPick(p=>({...p,line:N[e.code]}));
      if(e.code==='KeyA'||e.code==='KeyD'){const vs=engine.current.bowlerVariations;setBowlPick(p=>{const i=p.variation?vs.indexOf(p.variation):-1,n=e.code==='KeyD'?i+1:i-1;return {...p,variation:n<0||n>=vs.length?undefined:vs[n]};});}
      return;}
     if(manualEnabled()&&(phase==='ready'||phase==='bowling'||phase==='flight')
       && batting.keyDown(e.code,eventPressTime(e.timeStamp,performance.timeOrigin),e.repeat)){e.preventDefault();return;}
     if(inputRef.current==='camera'){if(e.code==='KeyR')engine.current.callRun('run');if(e.code==='KeyS')engine.current.callRun('stop');}
     if(e.code==='KeyH')holdBowler('key');if(e.code==='KeyG')readyUp();if(e.code==='KeyK'&&player.current.active)skipReplay();if(e.code==='KeyC')motion.current?.confirmPlayer();
     const h=liveOpts.current.hand==='left'?-1:1;if(heldRef.current||(inputRef.current==='camera'&&phase==='ready')){if(e.code==='ArrowUp')lookAt(0);if(e.code==='ArrowDown')lookAt(180);if(e.code==='ArrowRight')lookAt(90*h);if(e.code==='ArrowLeft')lookAt(-90*h);}
   };
   const clearInput=()=>{batting.clearKeys();pitchPointer.current=null;};
   const pageHide=()=>{
    cancelAnimationFrame(id);id=0;last=0;resetDraw();
    clearInput();
    if(screenRef.current==='play')pause();
    gameAudio.current.setAmbience(false);
    stopMotion('Camera stopped while tab was hidden. Reconnect to continue.');
   };
   const visibility=()=>{
    if(document.hidden)pageHide();
    else if(lost)reloadLost();
    else if(!id)id=requestAnimationFrame(frame);
   };
   window.addEventListener('pageshow',visibility);
   const keyUp=(e:KeyboardEvent)=>batting.keyUp(e.code);
   const touched=()=>{cut.current=null;};
   document.addEventListener('keydown',touched,true);document.addEventListener('pointerdown',touched,true);
   document.addEventListener('keydown',key);
   document.addEventListener('keyup',keyUp);document.addEventListener('visibilitychange',visibility);window.addEventListener('blur',clearInput);window.addEventListener('pagehide',pageHide);
   return()=>{perf?.dispose();alive=false;engineMounted.current=false;cameraRequest.current++;motion.current?.stop();motion.current=null;clearMotionDebug();engine.current.dispose();cancelAnimationFrame(id);arena.current?.dispose();phone.current?.close();document.removeEventListener('keydown',key);document.removeEventListener('keydown',touched,true);document.removeEventListener('pointerdown',touched,true);document.removeEventListener('keyup',keyUp);document.removeEventListener('visibilitychange',visibility);window.removeEventListener('blur',clearInput);window.removeEventListener('pagehide',pageHide);window.removeEventListener('pageshow',visibility);};
 },[]);
 useEffect(()=>{arena.current?.setHandedness(hand);},[hand,loaded]);
 async function begin(saved?:SavedMatch,wait=false,next?:MatchSetup){
  const seed=matchSeed(),setup:MatchSetup=saved?.setup??next??{input:inputRef.current,role,difficulty,hand,control,movement:mode,overs:matchOvers,target:matchTarget(matchOvers,difficulty,role),seed,attack:bowlingAttack(matchOvers,seed)};
  const request=++engineRequest.current;
  if(setup.input==='manual')stopMotion();
  try{
   const game=await createCricketGame({...matchOptions(setup),autoRun:autoRunRef.current,manualBatting:setup.role==='bat'&&(setup.input==='manual'||setup.control==='swing')?manualOptions:undefined});
   if(!engineMounted.current||request!==engineRequest.current){game.dispose();return;}
   if(saved?.state&&!game.restore(saved.state)){game.dispose();clearMatch(battingStorage());navigate('setup');setError('Your last match could not be continued. Please start a new one.');return;}
   matchNow.current=setup;
   replaceEngine(game);setSnap(game.getSnapshot());lastPhase.current='';batting.reset();pitchPointer.current=null;skipReplay();recorder.current.clear();setFlash(null);ladder.current=saved?.ladder??LADDER_START;auto.current=0;
   if(setup.input==='camera')navigate('camera');else{enterPlay();if(wait)pause();}
  }catch(e){if(engineMounted.current&&request===engineRequest.current)setError(`Physics initialization failed: ${String(e)}`);}
 }
 /** Go on with the match that was left, with the choices it was started with. */
 function continueMatch(saved:SavedMatch,wait=false){
  const m=saved.setup;
  takeSetup(m);
  setDifficulty(m.difficulty);setHand(m.hand);setControl(m.control);setMode(m.movement);setMatchOvers(m.overs);setBowlField(saved.state?.field??'auto');
  if(!saved.state){matchNow.current=m;setBetween(m);navigate('break');return;}
  void begin(saved,wait);
 }
 function takeSetup(m:MatchSetup){inputRef.current=m.input;setInput(m.input);roleRef.current=m.role;setRole(m.role);sessionRef.current='match';setSession('match');setFull(!!m.full);}
 /** One innings of a whole match, with the choices of the set-up screen or of the first innings. */
 function inningsOf(match:FullMatch,from?:MatchSetup):MatchSetup{
  const seed=matchSeed(),overs=from?.overs??matchOvers,part=roleNow(match);
  return{input:part==='bat'?match.batInput:'manual',role:part,difficulty:from?.difficulty??difficulty,hand:from?.hand??hand,control:from?.control??control,movement:from?.movement??mode,overs,target:targetNow(match),seed,attack:bowlingAttack(overs,seed),full:match};
 }
 function playInnings(setup:MatchSetup){takeSetup(setup);setBowlField('auto');setBetween(null);setSecond(null);void begin(undefined,false,setup);}
 /** From the set-up (or once the phone is connected) into the match. */
 function toMatch(){if(full){sessionRef.current='match';setSession('match');toToss();}else void begin();}
 function toToss(){setTossSeed(matchSeed());navigate('toss');}
 function inningsOver(s:GameSnapshot){
  const setup=matchNow.current,match=setup?.full;
  dropPhone();
  if(roleRef.current==='bat')saveResult(s.score,s.wickets);
  if(!setup||!match){navigate('results');return;}
  const line:InningsLine={runs:s.score,wickets:s.wickets,balls:s.balls,overs:overTotals(s.history),best:bestBatter(battingSide(match),engine.current.battingCard.batters)};
  if(match.done){setSecond(line);navigate('results');return;}
  const next=inningsOf({...match,done:line},setup);
  matchNow.current=next;setBetween(next);navigate('break');writeMatch(battingStorage(),{setup:next,ladder:LADDER_START,state:null});
 }
 /** Back from a whole match: the set-up shows the player's own controls again. */
 function endMatch(){const m=matchNow.current?.full;if(m){matchNow.current=null;setSecond(null);setBetween(null);inputRef.current=m.batInput;setInput(m.batInput);roleRef.current='bat';setRole('bat');}}
 /** The two batters, on strike first: "RAYDEN 24 (15)|MARLOWE 7 (5)". Changes only between balls. */
 function pairText(){
  const c=engine.current.battingCard,side:Side=role==='bowl'?'them':'you',at=(id:number)=>{const b=c.batters[id];return b&&!b.out?`${playerName(side,id)} ${b.runs} (${b.balls})`:'';};
  return[at(c.striker),at(c.nonStriker)].filter(Boolean).join('|');
 }
 /** After every ball: what it takes to go on later. The innings' last ball leaves nothing to continue. */
 function keepMatch(){
  const state=engine.current.save(),setup=matchNow.current;
  if(!state&&setup?.full&&!setup.full.done)return; // the break between the innings is saved by inningsOver
  if(state&&setup)writeMatch(battingStorage(),{setup,ladder:ladder.current,state});else clearMatch(battingStorage());
 }
 async function connect(){
  const preview=video.current;
  if(!preview||document.hidden||inputRef.current!=='camera'||(screenRef.current!=='camera'&&screenRef.current!=='play'))return;
  stopMotion();
  const request=cameraRequest.current;
  setStatus({state:'requesting',message:'Preparing camera controls…',confidence:0,calibration:0});
  let Controller:typeof FreeMotionController;
  try{Controller=(await import('../../../packages/motion/free')).FreeMotionController;}
  catch(e){if(request===cameraRequest.current)setStatus({state:'error',message:`Could not load camera controls: ${String(e)}`,confidence:0,calibration:0});return;}
  if(request!==cameraRequest.current||document.hidden||video.current!==preview)return;
  const m=new Controller({
   onTiming:deliveryTiming.current?cost=>deliveryTiming.current?.pose(cost):undefined,
   // Stale results (older than the pipeline's age limit) never drive gestures (Stage 7 audit P1): only fresh poses can
   // hold or ready the bowler or inspect the field.
   onDiagnostic:d=>{poseCount.current++;frameRef.current=d.frame;if(import.meta.env.DEV)(window as unknown as {__lastPose:unknown}).__lastPose={frame:d.frame,stale:!!d.stale,age:d.frameAgeMs};telemetry.current.recordInference(d);if(recording.on&&d.frame.landmarks.length)logEvent({type:'pose',capture:Math.round(d.frame.timestamp*10)/10,age:Math.round(d.frameAgeMs),aspect:d.frame.aspectRatio,stale:!!d.stale,lm:Array.from(d.frame.landmarks,v=>Math.round(v*1e4)/1e4)});},
   onPlayerFrame:handleGesture,
   onBat:(pose,ageMs,body)=>{
    batPoseRef.current=pose;
    // Physics gets every real pose at its capture time (latency compensated); untrusted poses cannot create contact.
    // The capture time is converted onto the engine's timeline (engineClock.ts): the wall-clock age misplaced samples
    // whenever the engine clock lagged the wall (long frames, pauses).
    if(screenRef.current==='play'&&!cameraSwings()){const o=liveOpts.current;const w=batToWorld(pose,{hand:o.hand,mode:o.control,movement:o.movement,sensitivity:o.sensitivity,neutral:m.neutral});const tracked=engineBody(body,o.hand);
      camGrip.current.update(w.grip,pose.timestamp,performance.now(),pose.trusted,tracked);
      if(!pose.trusted&&phone.current?.active){resetPhoneInput();engine.current.batLost(engineLag(ageMs));}
      else if(!phoneOn()){
       engine.current.batSample(w.grip,w.tip,engineLag(ageMs),pose.trusted,tracked);
       if(pose.trusted)batPlayout.current.push(pose.timestamp,w.grip,w.tip,performance.now());
      }}
   },
   onBatLost:ageMs=>{batPoseRef.current=null;batPlayout.current.lost(performance.now());resetPhoneInput();if(screenRef.current==='play')engine.current.batLost(engineLag(ageMs));},
   onStrike:e=>{if(cameraSwings()&&screenRef.current==='play'&&readyRef.current&&!calibRef.current&&!phoneOn())cameraStroke(e);},
   onSwing:e=>{
    const accepted=screenRef.current==='play'&&readyRef.current&&!e.physicalOnly;
    logEvent({type:'swing',shot:e.shot,confidence:e.confidence,power:+e.power.toFixed(2),peakSpeed:+e.peakSpeed.toFixed(2),excursion:+(e.excursion??0).toFixed(2),dur:Math.round(e.endTime-e.startTime),intended:intendedRef.current,screen:screenRef.current,accepted});
    setLastSwing({shot:e.shot,power:e.power,direction:e.delta.x,at:Date.now(),confidence:e.confidence});
    if(e.physicalOnly)return;
    if(calibRef.current){calibRef.current.peaks.push(e.peakTime);return;} // timing test: measure only
    if(!accepted||phoneOn())return; // a linked phone's gyro times the swings instead
    if(cameraSwings())return; // the strike was played already (onStrike)
    const classic=TO_CLASSIC[e.shot];engine.current.liveShot=classic;
    // Playability V4 "swing to hit" (camera Easy, like Kinect / Wii): a recognised swing strikes the ball by its timing,
    // measured at the swing's peak (when the bat crosses the hitting zone) and corrected for camera lag. The shot and
    // its power come from the swing itself. Natural keeps physical contact only (the engine refuses swing() there).
    // A physical hit that already happened wins (swing() is refused once the bat touched the ball).
    {const lagS=engineLag(performance.now()-e.peakTime+swingOffset.current),ok=engine.current.swing(classic,Math.max(.35,e.power),lagS,guideShape(cameraShape(e),tracked(controlRef.current))); // Physics V2: the swing itself shapes the shot // + this player's measured camera delay (timing test)
     if(import.meta.env.DEV){const g=window as unknown as {__swings?:unknown[]};(g.__swings??=[]).push({ok,lag:+lagS.toFixed(3),reject:engine.current.swingReject,snap:{phase:engine.current.getSnapshot().phase,t:+engine.current.getSnapshot().time.toFixed(2),contact:+engine.current.getSnapshot().contactTime.toFixed(2)}});}}
   },
   onStatus:s=>{if(request!==cameraRequest.current)return;logEvent({type:'status',state:s.state,message:s.message,confidence:+s.confidence.toFixed(2)});readyRef.current=s.state==='ready';setStatus(s);if(pausesPlay(s.state)&&screenRef.current==='play'&&sessionRef.current!=='free'){const ph=engine.current.getSnapshot().phase;if(ph!=='paused'&&ph!=='complete'&&(!cameraSwings()||ph==='bowling')){pause();trackPaused.current=true;}}},
  },{handedness:hand,mode,control:tracked(control),sensitivity,body:bodyMode});
  m.patienceMs=control==='swing'?1200:0;
  motion.current=m;if(import.meta.env.DEV)(window as unknown as {__motion:FreeMotionController}).__motion=m;
  try{await m.start(preview);}catch(e){if(request===cameraRequest.current)setError(String(e));}
 }
 const testingTiming=!!(calib&&'beat' in calib);
 const [phoneFresh,setPhoneFresh]=useState(false);
 useEffect(()=>{
   if((screen!=='camera'&&screen!=='phone'&&screen!=='play')||phoneState!=='calibrated'){setPhoneFresh(false);return;}
   const refresh=()=>setPhoneFresh(!!phone.current?.active);
   refresh();const id=setInterval(refresh,100);
   return()=>clearInterval(id);
 },[screen,phoneState,phoneRoom]);
 const pairing=!!phoneRoom && (phoneState!=='calibrated'||!phoneFresh);
 const framing=framingHint(edgeHint,screen==='camera'&&videoAspect<1);
 const setupReady=cameraSetupReady(status.state==='ready',testingTiming,pairing);
 useEffect(()=>{
   // Auto-start: once calibration completes on the camera screen, count 3-2-1 and bowl the first ball. Any loss of "ready" cancels it.
   if(!(screen==='camera'&&setupReady&&autoStart&&!settings)){setAutoCount(null);return;}
   let n=3;setAutoCount(n);
   const id=setInterval(()=>{n--;if(n<=0){clearInterval(id);setAutoCount(null);if(readyRef.current&&!document.hidden&&screenRef.current==='camera')enterPlay();}else setAutoCount(n);},1000);
   return()=>clearInterval(id);
 },[screen,setupReady,autoStart,settings]);
 useEffect(()=>{
   // Paused because tracking dropped: once the player is back in stance and tracking is ready, count 3-2-1 and resume.
   if(!(screen==='play'&&shouldAutoResume(input,trackPaused.current,status.state as never,snap.phase))){setResumeIn(null);return;}
   let n=3;setResumeIn(n);
   const id=setInterval(()=>{n--;if(n<=0){clearInterval(id);setResumeIn(null);if(readyRef.current&&engine.current.getSnapshot().phase==='paused'){trackPaused.current=false;engine.current.resume();setSnap(engine.current.getSnapshot());}}else setResumeIn(n);},1000);
   return()=>clearInterval(id);
 },[screen,input,status.state,snap.phase]);
 const playing=screen==='play',paused=snap.phase==='paused';
 // The match left unfinished, if any: offered in the lobby.
 const unfinished=React.useMemo(()=>screen==='lobby'||screen==='setup'?readMatch(battingStorage()):null,[screen]);
 // Back (browser, Android) takes one step back inside the game instead of closing it (backButton.ts).
 const back=useRef<BackButton|null>(null),stepBack=useRef(()=>{}),depth=(screen==='lobby'?0:playing&&!paused?2:1)+(settings?1+Number(editingLayout):0);
 stepBack.current=()=>{if(settings&&editingLayout)setEditingLayout(false);else if(settings)setSettings(false);else if(playing&&!paused)pause();else if(screen!=='lobby')leave();};
 useEffect(()=>{
  const button=back.current=new BackButton(history,()=>stepBack.current()),popped=()=>button.popped();
  // In a phone browser the first Back only leaves full screen. During play that has to pause too.
  const fullscreen=()=>{if(!document.fullscreenElement&&screenRef.current==='play')pause();};
  window.addEventListener('popstate',popped);document.addEventListener('fullscreenchange',fullscreen);
  return()=>{window.removeEventListener('popstate',popped);document.removeEventListener('fullscreenchange',fullscreen);};
 },[pause]);
 useEffect(()=>{back.current?.setDepth(depth);},[depth]);
 // The screen stays on while someone plays, also while a camera player walks back into the picture.
 const [awake]=useState(()=>new ScreenAwake()),stayAwake=screen==='camera'||playing&&(!paused||input==='camera');
 useEffect(()=>{
  const ask=()=>{if(!document.hidden)void awake.set(stayAwake);};
  ask();document.addEventListener('visibilitychange',ask);return()=>document.removeEventListener('visibilitychange',ask);
 },[awake,stayAwake]);
 useEffect(()=>()=>void awake.set(false),[awake]);
 // Back after lost graphics: straight into the match, paused.
 useEffect(()=>{if(!loaded||!takeResume(sessionStorage))return;const saved=readMatch(battingStorage());if(saved)continueMatch(saved,true);},[loaded]);
 const lr=snap.lastResult;
 const resultText=!lr?'':lr.wicket?`WICKET · ${(lr.dismissal??lr.outcome??'out').replace('-',' ').toUpperCase()}`:lr.extra==='wide'?`WIDE${lr.runs>1?` +${lr.runs}`:''}`:lr.extra==='no-ball'?`NO BALL +${lr.runs}`:lr.outcome==='six'?'SIX!':lr.outcome==='four'?'FOUR!':lr.runs===0?'DOT BALL':`${lr.runs} ${lr.extra==='bye'?'BYE':lr.extra==='leg-bye'?'LEG BYE':'RUN'}${lr.runs===1?'':'S'}`;
 const lv=snap.launchVelocity,contact=snap.contact;
 const exitKmh=contact?Math.round(contact.exitSpeed*3.6):lv?Math.round(Math.hypot(lv.x,lv.y,lv.z)*3.6):null;
 const dirDeg=lv?Math.round(Math.atan2(lv.x*(hand==='left'?-1:1),-lv.z)*180/Math.PI):null;
 const dirName=dirDeg===null?'':Math.abs(dirDeg)<15?'Straight':dirDeg>0?(dirDeg<45?'Mid-off / cover':dirDeg<100?'Point':dirDeg<150?'Gully / third man':'Fine off'):(dirDeg>-45?'Mid-on / midwicket':dirDeg>-100?'Square leg':dirDeg>-150?'Fine leg':'Behind');
 const timingMs=contact?Math.round((contact.time-snap.contactTime)*1000):snap.timingError!==undefined?Math.round(snap.timingError*1000):null;
 const fieldEv=[...(snap.events??[])].reverse().find(e=>['catch','drop','collect','misfield','throw','dive'].includes(e.type));
 const fieldName=fieldEv&&snap.fielders?snap.fielders.find(f=>f.id===fieldEv.fielder)?.position.replace(/-/g,' '):'';
 // Both of them: one alone is only the non-striker going back to his ground.
 const running=!!snap.runners?.length&&snap.runners.every(r=>r.state==='running'||r.state==='turning');
 // Distinguish tracking loss from a genuine miss: bat samples the engine could not use during this delivery.
 const rj=snap.debug?.rejects,lostSamples=rj?rj.untrusted+rj.stale+rj.gap+rj.lost+rj.implausible:0;
 const trackingNote=input==='camera'&&snap.phase==='result'&&snap.verdict?.kind==='tracking-lost'?` · TRACKING LOST DURING THE BALL${lostSamples>0?` (${lostSamples} BAT SAMPLE${lostSamples>1?'S':''} NOT USABLE)`:' (NO BAT POSE AT THE BALL)'}`:'';
 const over=currentOver(snap.history),played=overTotals(snap.history),longMatch=(snap.overs??1)>1;
 // Between overs the finished one gives way to six empty balls and the next bowler.
 const newOver=longMatch&&over.left===0&&snap.phase!=='result'&&snap.phase!=='complete',overBalls=newOver?[]:over.balls,overLeft=newOver?6:over.left;
 const bowling=snap.bowling,bowlerName=(newOver?undefined:snap.delivery?.bowler)??bowling?.bowler??'',overDone=newOver&&snap.phase==='ready'?played.at(-1):undefined;
 useEffect(()=>{setBowlPick(p=>p.variation&&!engine.current.bowlerVariations.includes(p.variation)?{...p,variation:undefined}:p);},[bowling?.bowler]);
 /** The third umpire has the screen. */
 const looking=playing&&!!snap.review&&snap.phase!=='result'&&snap.phase!=='complete'&&snap.phase!=='ready';
 const camSwing=input==='camera'&&control==='swing',manualHud=playing&&(input==='manual'||camSwing)&&role==='bat',radarOn=playing;
 // With the phone as the bat the buttons come back only when the phone is gone.
 const phoneBats=phoneBat&&phoneState==='calibrated',showBattingControls=manualHud&&!phoneBats&&!camSwing&&!paused&&!held&&!replaying&&!settings&&!wicketCard&&!looking&&!walkCard;
 // The map keeps the field set for this ball. It is rebuilt only when that changes, so the controls stay memoised.
 const fieldNow=manualHud&&(snap.phase==='ready'||snap.stage==='runup')?JSON.stringify(fieldMap(snap.fielders??[])):'';
 const fieldSeen=useRef('[]');if(fieldNow)fieldSeen.current=fieldNow;
 const battingField=React.useMemo(()=>JSON.parse(fieldSeen.current) as MapDot[],[fieldSeen.current]);
 const shotKeys=batting.keyboardBindings;
 const manualHint=role==='bowl'?(snap.phase==='ready'?(coarsePointer?'TAP THE PITCH MAP · THEN BOWL':'KEYS 1-5 LENGTH · Z X C V LINE · A D BALL'):''):camSwing?(snap.phase==='flight'?'':snap.phase==='bowling'?'SWING WHEN THE BALL ARRIVES · LIFT YOUR HANDS ABOVE YOUR SHOULDERS TO HIT IN THE AIR':'STAND READY · RAISE ONE HAND HIGH TO STOP THE BOWLER'):phoneBats?(snap.manualBatting?.canRun?'':'SWING THE PHONE WHEN THE BALL ARRIVES · HOLD YOUR THUMB ON IT TO HIT IN THE AIR'):snap.manualBatting?.canRun?(coarsePointer?'TAP RUN FOR A RUN · STOP TO SEND THEM BACK':`${keyHint(shotKeys.run)} TO RUN · ${keyHint(shotKeys.stop)} TO STOP`)
  :coarsePointer?`AIM AT A GAP · TAP ${controlStyle==='easy'?'HIT':'A FOOT'} OR SWIPE ${timingRing==='off'||timingRing==='auto'&&difficulty==='pro'?'ON THE RIGHT':'AS THE RING CLOSES ON THE BALL'}`
  :`DRAG OR ARROWS TO AIM · ${keyHint(shotKeys.moveLeft)} ${keyHint(shotKeys.moveRight)} TO MOVE · ${keyHint(shotKeys.front)} ${controlStyle==='easy'?'TO HIT':'FRONT FOOT'} · ${keyHint(shotKeys.back)} ${controlStyle==='easy'?'TO DEFEND':'BACK FOOT'}`;
 const tbar=manualHud?null:timingBar(snap);
 const runRisk=snap.phase==='flight'&&(input==='camera'||snap.manualBatting?.canRun)?engine.current.runRisk():null;
 const riskLabel=runRisk&&<span className={`run-risk ${runRisk.level}`} role="status" title="Fielders' time to the stumps minus yours">{runRisk.level==='safe'?'SAFE':runRisk.level==='risky'?'RISKY':'DANGER'} {Math.abs(runRisk.margin)<9.95&&`${runRisk.margin>=0?'+':''}${runRisk.margin.toFixed(1)} s`}</span>;
 if(crash)return <CrashScreen {...crash}/>;
 return <main className={`${large?'large-type':''} ${playing?'is-playing':''} ${manualHud?'manual-batting':''} ${radarOn?'with-radar':''} ${looking||walkCard?'on-tv':''}`}>
  <div className="world" ref={host}/><div className={`world-poster ${drawn&&(crowdIn||playing)?'gone':''}`} aria-hidden="true"/><div className="world-shade"/>
  {!playing&&!drawn&&!error&&<div className="load-bar" role="progressbar" aria-label="Loading the stadium" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><span>{progress<100?`Loading the stadium · ${progress}%`:'Getting the players ready…'}</span><div><i className={progress<100?'':'busy'} style={{width:`${progress}%`}}/></div></div>}<output hidden id="game-state" data-phase={snap.phase} data-stage={snap.stage} data-time={snap.time} data-contact={snap.manualBatting?.arrival?.contact??snap.contactTime} data-frame-p95={telemetry.current.snapshot().frame.p95Ms} data-frame-samples={telemetry.current.snapshot().frame.samples}/>
  <header className="masthead"><a className="wordmark" href="#" onClick={e=>{e.preventDefault();leave();}}><span className="brand-icon">C</span>CREASE<span className="brand-dot">.</span></a><span className="edition">MOTION CRICKET <i/> FIRST INNINGS / 01</span><div className="header-actions"><span className="local-indicator"><i/> LOCAL PLAY</span>{playing&&<button className="icon-button" aria-label="Pause game" onClick={pause}><PauseIcon/></button>}<button className="icon-button" aria-label="Open settings" onClick={()=>{if(playing)pause();setSettings(true);}}><GearIcon/></button></div></header>
  {error&&<div role="alert" className="error-banner">{error}<button onClick={()=>setError('')}>Dismiss</button></div>}
  {screen==='lobby'&&<section className="lobby panel-enter">{updateReady&&<button className="update-ready" onClick={()=>updates.current?.apply()}>A new version is ready <b>Update</b></button>}<div className="eyebrow"><span/> THE GAME MOVES WITH YOU</div><h1>Your movement.<br/>Your <em>moment.</em></h1><p className="intro">Step up. Find your timing. Own the over.<br/>Cricket, played with your whole body.</p><div className="lobby-actions">{unfinished&&<button className="primary continue" disabled={!loaded} onClick={()=>continueMatch(unfinished)}><b>Continue match<small>{unfinished.setup.role==='bowl'&&!unfinished.setup.full?'Computer ':''}{matchScore(unfinished)}</small></b><span>→</span></button>}<button className={unfinished?'secondary':'primary'} onClick={()=>{setFull(false);navigate('setup');}}>Quick match <span>↗</span></button><button className="secondary" onClick={()=>{setFull(true);if(roleRef.current==='bowl')setRole('bat');navigate('setup');}}>Full match</button><button className="text-button" onClick={()=>{setFull(false);setDifficulty('practice');navigate('setup');}}>Practice mode <span>→</span></button></div><div className="lobby-detail"><span>01 <b>One, five or ten overs.</b></span><span>02 <b>No controller required.</b></span><span>03 <b>Your camera stays private.</b></span></div></section>}
  {screen==='lobby'&&<aside className="ground-tag"><span className="eyebrow">YOUR HOME GROUND</span><h2>Horizon Oval</h2><p>Fictional ground · {timeOfDay==='night'?'Under floodlights':'Afternoon sun'}</p></aside>}
  {screen==='setup'&&<section className="menu-card panel-enter"><div className="eyebrow">PREPARE YOUR INNINGS</div><h2>Make it your game.</h2><p>{full?`A toss, then both sides bat for ${oversLabel(matchOvers)}. Most runs wins.`:role==='bowl'?`The computer needs ${matchTarget(matchOvers,difficulty,'bowl')} in ${oversLabel(matchOvers)}. Stop it.`:`Score ${matchTarget(matchOvers,difficulty,'bat')} in ${oversLabel(matchOvers)} to win.`}</p><div className="form-grid"><label>Match length<select value={matchOvers} onChange={e=>changeMatchOvers(Number(e.target.value) as MatchOvers)}>{MATCH_OVERS.map(n=><option key={n} value={n}>{n===1?'1 over · quick':n===5?'5 overs · about 10 minutes':'10 overs · about 20 minutes'}</option>)}</select></label><label>Difficulty<select value={difficulty} onChange={e=>setDifficulty(e.target.value as Difficulty)}><option value="practice">Practice · generous timing</option><option value="club">Quick match · Club</option><option value="pro">Quick match · Pro</option></select></label><label>Match time<select aria-label="Match time" value={timeOfDay} disabled={switching} onChange={e=>changeTime(e.target.value as MatchTime)}><option value="day">Day · afternoon sun</option><option value="night">Night · under floodlights</option></select></label><label>Batting hand<select value={hand} onChange={e=>setHand(e.target.value as 'left'|'right')}><option value="right">Right-handed</option><option value="left">Left-handed</option></select></label><label>Control mode<select value={input==='manual'&&phoneBat?'phone':input} onChange={e=>{const v=e.target.value;changeInput(v==='camera'?'camera':'manual');usePhoneBat(v==='phone');if(v==='phone'&&!full)setRole('bat');}}><option value="manual">Buttons · touch, keys or gamepad</option><option value="phone">Phone as a bat · swing it</option><option value="camera">Camera · air batting</option></select></label>{input==='camera'&&<><label>Movement<select value={mode} onChange={e=>setMode(e.target.value as 'compact'|'full')}><option value="compact">Compact / seated</option><option value="full">Full body</option></select></label><label>Bat control<select value={control} onChange={e=>{const v=e.target.value as CameraControl;setControl(v);if(v==='swing'){sessionRef.current='match';setSession('match');}}}><option value="swing">Swing · the batter plays your shot</option><option value="beginner">Mirror, beginner · any swing near the ball hits</option><option value="easy">Mirror, easy · swing on time to hit</option><option value="natural">Mirror, natural · your real bat path</option></select></label>{control!=='swing'&&<label>Session<select value={session} onChange={e=>setSession(e.target.value as 'match'|'free')}><option value="match">Play deliveries</option><option value="free">Free bat · practise, no ball</option></select></label>}</>}<label>You play<select value={full?'full':role} onChange={e=>{const v=e.target.value;setFull(v==='full');setRole(v==='bowl'?'bowl':'bat');if(v==='bowl'){changeInput('manual');usePhoneBat(false);}}}><option value="full">Full match · toss, bat and bowl</option><option value="bat">Bat · face the bowler</option><option value="bowl">Bowl · to an AI batter (keyboard)</option></select></label></div><div className="notice">{unfinished&&`This replaces your unfinished match (${matchScore(unfinished)}). `}{phoneBat?'Play on a computer or a big screen and hold your phone like a bat. The buttons still work if the phone is lost.':input==='manual'?'Aim with the direction stick and choose a shot. Open Settings to change your controls.':'Use gentle air swings in a clear space. No physical bat is needed. Camera inference runs on this device.'}</div><button className="primary" disabled={!loaded} onClick={()=>{if(phoneBat&&!phone.current?.active){if(!phone.current)startPhone(true);navigate('phone');}else toMatch();}}> {!loaded?'Preparing the stadium…':phoneBat&&phoneState!=='calibrated'?'Connect the phone':full?'Go to the toss':input==='camera'?'Set up camera':matchOvers===1?'Start the over':'Start the match'} <span>→</span></button><button className="text-button" onClick={()=>navigate('lobby')}>← Back to ground</button></section>}
  {input==='camera'&&(screen==='camera'||playing)&&<div className={`camera-preview ${screen==='camera'?'camera-setup':'camera-mini'}`} style={{aspectRatio:String(videoAspect)}}><video ref={video} muted autoPlay playsInline onLoadedMetadata={fitPreview} onResize={fitPreview}/>{status.state!=='stopped'&&<CameraOverlay frameRef={frameRef} batRef={batPoseRef} video={video} lab={labActive?lab:null} body={()=>motion.current?.body??null}/>}<span>{status.message}</span></div>}
  {screen==='phone'&&phoneRoom&&<section className="menu-card phone-card panel-enter"><div className="eyebrow">PHONE AS A BAT</div><h2>Pick up your bat.</h2><PhonePair room={phoneRoom} state={phoneState} fresh={phoneFresh} hz={phone.current?.hz??0} problem={phoneProblem}/><p className="tiny">Hold the phone tightly and keep people and things out of reach. The faster you swing, the harder you hit.</p><button className="primary" disabled={pairing} onClick={toMatch}>{full?'Go to the toss':'Face the first ball'} <span>→</span></button><button className="text-button" onClick={()=>{stopPhone();navigate('setup');}}>← Change setup</button></section>}
  {screen==='camera'&&<section className="menu-card camera-card panel-enter"><div className="eyebrow">CAMERA CHECK</div><h2>Get in view.</h2><p>{mode==='full'?'Prop up your device and step back until your hands and feet are in view.':'Keep your upper body and hands in view. Small swings are amplified.'}</p>{control==='swing'&&<ol className="swing-tips"><li><b>Swing</b> as the ball reaches the batter. The ball goes the way your hands go.</li><li>Lift your hands <b>above your shoulders</b> and swing hard to hit it in the air. Keep them lower to hit along the ground.</li><li>Raise <b>one hand</b> high between balls to stop the bowler.</li></ol>}<div className="calibration"><div style={{width:`${status.calibration*100}%`}}/></div><p role="status">{status.state==='ready'&&framing?framing:status.message} · {Math.round((motion.current?.quality.confidence??status.confidence)*100)}% confidence</p><label className="check"><input type="checkbox" checked={autoStart} onChange={e=>setAutoStart(e.target.checked)}/> Start automatically when tracking is ready</label>{autoCount!==null&&<p className="auto-count" role="status">You are in position. Starting in {autoCount}…</p>}<button className={status.state==='ready'?'secondary':'primary'} onClick={()=>void connect()}>{status.state==='ready'?'Restart camera':<>Enable camera <span>↗</span></>}</button>{control!=='swing'&&<button className="secondary" disabled={status.state!=='ready'||!!(calib&&'beat' in calib)} onClick={()=>runCalibration()}>Timing test (10 s)</button>}{phoneRoom?<PhonePair room={phoneRoom} state={phoneState} fresh={phoneFresh} hz={phone.current?.hz??0} problem={phoneProblem}><button className="text-button" disabled={phoneState!=='linked'&&phoneState!=='calibrated'} onClick={()=>phone.current?.calibrate()}>Recalibrate</button><button className="text-button" onClick={stopPhone}>Stop phone · use camera only</button></PhonePair>:control!=='swing'&&<button className="text-button" onClick={()=>startPhone(false)}>Use phone as bat (beta)</button>}{calib&&'beat' in calib&&<div className={`calib-beat ${calib.beat>=0?'swing':''}`} key={calib.beat} role="status">{calib.beat<0?`Get ready… ${-calib.beat}`:`SWING ${calib.beat+1}/${SWING_BEATS}`}<small>Swing ON each beat, like the real thing</small></div>}{calib&&'offset' in calib&&<p role="status" className="calib-result">{calib.offset===null?'Could not see enough swings. Try again with full swings, on the beat.':`Your camera delay: ${calib.offset} ms. Saved: your swings are timed with it.`}</p>}<button className={setupReady?'primary':'secondary'} disabled={!setupReady} onClick={()=>{enterPlay();}}>Face the first ball <span>→</span></button><button className="text-button" onClick={()=>navigate('setup')}>← Change setup</button></section>}
  {playing&&<>{(snap.reviewsLeft?snap.stage==='result'&&!snap.review&&!!snap.lbw&&snap.lbw.out===!!snap.lastResult?.wicket:snap.stage==='dead'||snap.stage==='result')&&<BallTracking lbw={snap.lbw}/>}
   {looking&&snap.review&&<ReviewPanel review={snap.review} latest={()=>engine.current.getSnapshot().review} mine={(snap.review.by==='batting')===(role!=='bowl')} asker={snap.review.by==='batting'?teamOf(role==='bowl'?'them':'you').name:teamOf(role==='bowl'?'you':'them').name} partner={role==='bowl'?teamOf('you').players[5].name:playerName('you',engine.current.battingCard.nonStriker)} onAsk={askReview} onSkip={skipCheck}/>}
   {session!=='free'&&!snap.history.length&&(snap.phase==='ready'||snap.phase==='bowling')&&<div className="match-card" aria-hidden><b>{teamOf('you').short}</b><span><strong>{teamOf('you').name} <em>v</em> {teamOf('them').name}</strong><small>Horizon Oval · {oversLabel(snap.overs??1)}{snap.target?` · target ${snap.target}`:''}</small></span><b className="them">{teamOf('them').short}</b></div>}
   {walkCard&&<div key={walkCard.name} className={`walk-card${walkCard.gone?' gone':''}`} role="status"><b>{walkCard.number}</b><span><strong>{walkCard.name}</strong><small>{walkCard.detail}</small></span>{walkCard.gone?<i>{walkCard.score} <small>({walkCard.balls})</small></i>:null}</div>}<Scoreboard score={snap.score} wickets={snap.wickets} balls={snap.balls} target={snap.target} overs={snap.overs??1} side={role==='bowl'?'them':'you'} pair={pairText()}/>
   <div className="tracking-chip" role="status" aria-live="polite"><i className={input==='camera'&&status.state!=='ready'?'warn':''}/>{input==='manual'?'MANUAL INPUT':status.state==='ready'?'TRACKING READY':'TRACKING PAUSED'}<span>{fps} FPS</span></div>
   {radarOn&&<FieldRadar radar={radar}/>}
   <button className="pitch-input" aria-label="Play a shot (tap, or swipe in its direction) or start delivery" disabled={input!=='manual'||paused||held||replaying}
    onPointerDown={e=>{
     if(e.button!==0||pitchPointer.current)return;
     e.preventDefault();
     e.currentTarget.setPointerCapture(e.pointerId);
     pitchPointer.current={id:e.pointerId,x:e.clientX,y:e.clientY,aim:role==='bat'&&(e.pointerType!=='touch'||e.clientX<window.innerWidth/2),
      drag:false,pressTime:eventPressTime(e.timeStamp,performance.timeOrigin)};
    }}
    onPointerMove={e=>{
     const p=pitchPointer.current;
     if(p?.id!==e.pointerId)return;
     const aim=swipeDirection(e.clientX-p.x,e.clientY-p.y);
     if(aim){p.drag=true;if(p.aim)batting.setJoystick(aim.x,aim.y);}
    }}
    onPointerUp={e=>{
     const p=pitchPointer.current;
     if(p?.id!==e.pointerId)return;
     pitchPointer.current=null;
     const aim=swipeDirection(e.clientX-p.x,e.clientY-p.y);
     if(aim&&p.aim)batting.setJoystick(aim.x,aim.y);
     // Right half of a touch screen: a swipe plays the shot in its direction (timed from the touch-down).
     else if(aim&&!p.aim&&manualEnabled()&&engine.current.getSnapshot().phase==='bowling'){batting.swipeShot(e.clientX-p.x,e.clientY-p.y,p.pressTime);return;}
     if(!p.drag&&!aim)pressPitch(p.pressTime);
    }}
    onLostPointerCapture={e=>{if(pitchPointer.current?.id===e.pointerId)pitchPointer.current=null;}}
    onClick={e=>{if(e.detail===0)pressPitch(eventPressTime(e.timeStamp,performance.timeOrigin));}}/>
   {gestureHint&&<div className="gesture-hint" role="status"><HandIcon/> {gestureHint}</div>}
   {labActive&&<aside className="motion-lab" aria-label="Motion lab"><b>MOTION LAB</b><span>Move freely: step, crouch, lean, turn your head, swing. No bowler, no score.</span>{(['skeleton','confidence','root','collider'] as (keyof LabView)[]).map(k=><label key={k} className="check"><input type="checkbox" checked={lab[k]} onChange={e=>setLab(l=>({...l,[k]:e.target.checked}))}/> {k==='skeleton'?'Skeleton':k==='confidence'?'Joint confidence':k==='root'?'Root position + feet map':'Bat collider (3D)'}</label>)}{bodyMode==='balanced'&&<button onClick={()=>motion.current?.recenter()}>Re-centre here</button>}</aside>}
   {input==='camera'&&framing&&<div className="edge-hint" role="status">{framing}</div>}
   {input==='camera'&&status.message.startsWith('Someone else')&&<div className="edge-hint confirm" role="alert">{status.message}<button onClick={()=>motion.current?.confirmPlayer()}>Confirm <kbd>C</kbd></button></div>}
   {(snap.phase==='ready'||held||(snap.phase==='bowling'&&snap.stage==='runup'))&&session!=='free'&&<div className="interaction-bar" role="group" aria-label="Batter controls">
     {!held?<button onClick={()=>holdBowler('button')} aria-label="Stop the bowler"><HandIcon/> <span>Stop bowler</span> <kbd>H</kbd></button>:<button className="go" onClick={readyUp} aria-label="Ready">Ready <kbd>G</kbd></button>}
     {held&&<span className="inspect-pad" aria-label="Inspect the field">{([['◤',-45*(hand==='left'?-1:1)],['▲',0],['◥',45*(hand==='left'?-1:1)],['◀',-90*(hand==='left'?-1:1)],['●',null],['▶',90*(hand==='left'?-1:1)],['◣',-135*(hand==='left'?-1:1)],['▼',180],['◢',135*(hand==='left'?-1:1)]] as [string,number|null][]).map(([g,b],i)=><button key={i} className={inspect===b&&b!==null?'on':''} aria-label={b===null?'Batting view':`Look ${g}`} onClick={()=>lookAt(b)}>{g}</button>)}</span>}
   </div>}
   {role==='bowl'&&playing&&<BowlPanel pick={bowlPick} setPick={setBowlPick} variations={engine.current.bowlerVariations} ready={snap.phase==='ready'&&!paused} onBowl={()=>{if(canBowl())startBall();}} last={engine.current.lastAiDecision} need={Math.max(0,snap.target-snap.score)} balls={snap.balls} field={bowlField} setField={f=>{setBowlField(f);engine.current.setField(f);}} leftHanded={hand==='left'}/>}
   {snap.phase==='flight'&&!looking&&!paused&&!replaying&&role!=='bowl'&&input==='camera'&&(!snap.manualBatting||snap.manualBatting.canRun)&&<div className="run-bar" role="group" aria-label="Running"><button onClick={()=>engine.current.callRun('run')}>Run <kbd>R</kbd></button><button onClick={()=>engine.current.callRun('stop')}>Stay <kbd>S</kbd></button>{riskLabel}</div>}
   {showBattingControls&&<><BattingControls controlsKey={[batting.style,batting.loft,batting.lastDevice,batting.aim.x,batting.aim.y,batting.format,Object.values(batting.keyboardBindings)].join('|')} input={batting} layout={battingLayout} canRun={snap.manualBatting?.canRun===true} live={snap.stage==='delivery'} field={battingField} runRisk={riskLabel} confidence={snap.manualBatting?Math.round(snap.manualBatting.confidence*20)/20:undefined}/><BattingMeters snapshot={snap} marker={timingMarker} showTiming={timingMeter}/></>}
   <div ref={ringEl} className="swing-ring" aria-hidden/>{phoneRoom&&playing&&role==='bat'&&<div className={`phone-badge ${phoneState==='calibrated'&&(phoneBat?phoneFresh:phoneOn())?'ok':'off'}`} role="status"><PhoneIcon/> {phoneBat?phoneFresh?`Phone bat · ${phone.current?.hz??0}/s`:phoneState==='closed'?'Phone lost. Wake it up, or use the buttons.':'Waiting for the phone…':phoneState==='calibrated'&&phoneOn()?`Phone bat · ${phone.current?.hz??0}/s`:phoneState==='closed'?'Reconnecting… (camera bat)':'Phone idle (camera bat)'}</div>}{hitGlow>0&&!replaying&&<div key={'glow'+hitGlow} className="hit-glow" aria-hidden/>}{flash&&!replaying&&<div key={flash.id} className={`verdict-flash v-${flash.kind}`} role="status" aria-live="assertive">{flash.text}</div>}
   {caption&&commentaryOn&&!replaying&&!wicketCard&&<div key={caption.id} className="commentary-caption" role="status" aria-live="polite"><span className="tiny">COMMENTARY</span>{caption.text}</div>}
   <div ref={wipeEl} className="tv-wipe" aria-hidden><i/><b>CREASE<em>.</em></b></div>
   {replaying&&<div className="replay-tag"><span>REPLAY</span><button onClick={skipReplay}>Skip <kbd>K</kbd></button></div>}
   {(snap.phase==='flight'||snap.phase==='result')&&!looking&&(contact||lv)&&!replaying&&<aside className="shot-card" aria-live="polite"><div><span className="tiny">BOWLED</span><b>{snap.delivery?`${snap.delivery.speedKmh} km/h`:'–'}</b><small>{snap.delivery?.variation.replace('-',' ')}</small></div><div><span className="tiny">EXIT SPEED</span><b>{exitKmh!==null?`${exitKmh} km/h`:'–'}</b><small>simulated</small></div><div><span className="tiny">CONTACT</span><b>{contact?contact.region.replace('-',' '):snap.contactQuality}</b><small>{contact?`${contact.quality} · bat ~${Math.round(contact.batSpeed*3.6)} km/h est.`:'timing model'}</small></div><div><span className="tiny">TIMING</span><b>{timingMs===null?'–':timingMs===0?'on time':`${Math.abs(timingMs)} ms ${timingMs<0?'early':'late'}`}</b></div><div><span className="tiny">DIRECTION</span><b>{dirName}</b>{dirDeg!==null&&<small>{dirDeg}°</small>}</div>{lastSwing&&input==='camera'&&<div><span className="tiny">SHOT (RECOGNISED)</span><b>{lastSwing.shot.replace('-',' ')}</b></div>}{fieldEv&&<div><span className="tiny">FIELDING</span><b>{fieldEv.type}</b><small>{fieldName}</small></div>}</aside>}
   {physDiag&&<aside className="phys-diag"><b>PHYSICS DIAGNOSTICS</b><div>step p95 {physP95.toFixed(2)} ms · stage {snap.stage}</div>{snap.bowling&&<div>bowler {snap.bowling.bowler} ({snap.bowling.style}{snap.bowling.style==='pace'?` · ${snap.bowling.pace}`:''}) · {difficulty} · run-up {snap.bowling.timeline.runup.toFixed(2)} s + action {snap.bowling.timeline.action.toFixed(2)} s · release at {(snap.releaseTime??0).toFixed(2)} s</div>}{snap.delivery&&<div>{snap.delivery.variation} · {snap.delivery.length} · release {snap.delivery.speedKmh} km/h · release→batting zone {(snap.contactTime-(snap.releaseTime??0)).toFixed(2)} s · pitch pred {snap.pitchPrediction?`${snap.pitchPrediction.x.toFixed(2)},${snap.pitchPrediction.z.toFixed(2)}`:'–'} actual {snap.delivery.pitch?`${snap.delivery.pitch.x.toFixed(2)},${snap.delivery.pitch.z.toFixed(2)}`:'–'}</div>}{cancelRef.current&&<div>last cancel: {cancelRef.current}</div>}{contact?<><div>contact t={contact.time.toFixed(3)} s · {contact.region}</div><div>normal ({contact.normal.x.toFixed(2)},{contact.normal.y.toFixed(2)},{contact.normal.z.toFixed(2)}) · e={contact.restitution.toFixed(2)} · m_eff={contact.effectiveMass.toFixed(2)} kg</div><div>bat v={contact.batSpeed.toFixed(1)} m/s · exit ({contact.exitVelocity.x.toFixed(1)},{contact.exitVelocity.y.toFixed(1)},{contact.exitVelocity.z.toFixed(1)}) = {contact.exitSpeed.toFixed(1)} m/s</div></>:<div>no contact yet</div>}{snap.lbw&&<div>LBW: {snap.lbw.reason}</div>}<div>{(snap.events??[]).slice(-5).map(e=>`${e.t.toFixed(2)} ${e.type}`).join(' · ')}</div></aside>}
   {wicketCard&&<div className="wicket-card" role="status"><b>WICKET</b><span><strong>{wicketCard.who||wicketCard.how}</strong><small>{wicketCard.who?`${wicketCard.how}${/^run/.test(wicketCard.how)||!wicketCard.bowler?'':` · bowler ${wicketCard.bowler}`}`:wicketCard.bowler&&!/^run/.test(wicketCard.how)?`bowler ${wicketCard.bowler}`:''}</small></span><i>{wicketCard.score}</i></div>}
   <div className={`delivery-label${wicketCard||replaying||looking||walkCard?' quiet':''}`} role="status" aria-live="polite" aria-atomic="true"><span className="eyebrow">{session==='free'&&input==='camera'?'FREE BAT · NO DELIVERIES':snap.phase==='bowling'?'WATCH THE RELEASE':snap.phase==='flight'?'FOLLOW THE BALL':snap.phase==='result'?'LAST BALL':overDone&&!held&&prepLeft?.walk?`OVER ${played.length} DONE · ${overDone.runs} RUN${overDone.runs===1?'':'S'}${overDone.wickets?` · ${overDone.wickets} WICKET${overDone.wickets===1?'':'S'}`:''}`:(prepLeft&&!held&&autoBowl&&role==='bat'&&!prepLeft.walk&&status.state!=='paused'?`TAKE YOUR GUARD · NEXT BALL IN ${prepLeft.left.toFixed(1)} S`:role==='bowl'?'YOU ARE BOWLING':'TAKE YOUR GUARD')}</span><h2>{snap.phase==='result'&&lr?resultText:held?(inspect!==null?'Inspecting the field.':'Bowler held.'):snap.phase==='bowling'?'Find your moment.':snap.phase==='flight'?(running?'Running!':'Ball in play.'):overDone&&bowling?.order?`${nameOf(bowling.bowler)} to bowl.`:prepLeft?.walk?'Bowler walking back.':role==='bowl'?'Set up your ball.':'Ready for the next?'}</h2><p>{snap.phase==='result'?(lr?.reason&&lr.wicket?lr.reason+trackingNote:`${!lr?.quality?'':lr.quality==='miss'?'no contact':lr.quality}${snap.calls?.length?` · ${snap.calls.join(' · ').toUpperCase()}`:''}${trackingNote}`):held?'RAISE / LOWER YOUR HAND OR PRESS READY (G)':overDone&&bowling?.order&&prepLeft?.walk?<><span className="who">{nameOf(bowling.bowler).toUpperCase()} · </span>{bowlerType(bowling).toUpperCase()}</>:input==='manual'||camSwing?manualHint:(session==='free'?'MOVE THE BAT FREELY · NO BALL':snap.phase==='bowling'&&snap.stage==='runup'&&snap.time<(snap.releaseTime??RELEASE_TIME)-Engine.COMMIT_BEFORE_RELEASE?'SWING NATURALLY · RAISE ONE HAND ABOVE YOUR HEAD TO STOP THE BOWLER':'SWING NATURALLY · THE BAT FOLLOWS YOUR HANDS')}</p>{snap.freeHit&&snap.phase!=='result'&&<span className="free-hit">FREE HIT</span>}</div>
   <div className="bottom-hud"><div className="over-history"><span className="tiny">{bowling?.order?<>{nameOf(bowlerName).toUpperCase()} <b className="figures">{figuresText(bowlerFigures(snap.history,bowling.order,bowlerName))}</b></>:'THIS OVER'}</span><div>{overBalls.map((r,i)=><span key={i} className={`done${r.wicket?' out':r.runs===6?' six':r.runs===4?' four':''}`}>{r.wicket?'W':r.extra==='wide'?'wd':r.extra==='no-ball'?'nb':r.runs}</span>)}{Array.from({length:overLeft},(_,i)=><span key={'p'+i} className={i===0?'current':''}>·</span>)}</div></div>{timingMeter&&input==='camera'&&!camSwing&&<div className="timing"><div className="timing-label"><span>TIMING WINDOW</span><span>{snap.phase==='bowling'?`${Math.round(snap.deliverySpeed*3.6)} KM/H`:'BE PATIENT'}</span></div><div className="timing-track" title="Gold: perfect timing. Light gold: good.">
    {tbar&&<><div className="goodspot" style={{left:`${tbar.good[0]*100}%`,width:`${(tbar.good[1]-tbar.good[0])*100}%`}}/><div className="sweetspot" style={{left:`${tbar.perfect[0]*100}%`,width:`${Math.max(.8,(tbar.perfect[1]-tbar.perfect[0])*100)}%`}}/></>}<i ref={timingMarker}/></div></div>}</div>
   {paused&&!settings&&<div className="modal-backdrop"><section className="menu-card" role="dialog" aria-modal="true" aria-label="Innings paused"><div className="eyebrow">{trackPaused.current?'TRACKING PAUSED':'TAKE A BREATHER'}</div><h2>{resumeIn!==null?`Resuming in ${resumeIn}…`:trackPaused.current?'Get back in your stance.':'Innings paused.'}</h2><p>{input==='camera'?(trackPaused.current?'Follow the instruction at the top. When you are in position with your hands together at waist height, the game resumes by itself.':status.message):'Your match is saved after every ball. You can leave now and continue later.'}</p><button className="primary" disabled={input==='camera'&&status.state!=='ready'} onClick={resume}>Resume innings →</button>{input==='camera'&&<button className="secondary" onClick={()=>void connect()}>Reconnect and calibrate</button>}<button className="text-button" onClick={leave}>{session==='free'&&input==='camera'?'End session':'Leave match'}</button></section></div>}
  </>}
  {screen==='toss'&&<TossCard key={tossSeed} seed={tossSeed} overs={matchOvers} reducedMotion={reducedMotion} onFirst={first=>playInnings(inningsOf({first,batInput:inputRef.current}))} onBack={()=>navigate('setup')}/>}
  {screen==='break'&&between?.full?.done&&<BreakCard match={between.full} overs={between.overs} onStart={()=>playInnings(between)} onLeave={leave}/>}
  {screen==='results'&&second&&matchNow.current?.full?.done&&<FullResult match={matchNow.current.full} second={second} onAgain={()=>{endMatch();toToss();}} onLeave={leave}/>}
  {screen==='results'&&!second&&<section className="menu-card results panel-enter"><div className="eyebrow">{longMatch?'INNINGS COMPLETE':'THE OVER IS YOURS'}</div><h2>{role==='bowl'?(snap.score>=snap.target?'The batters got there.':'Target defended.'):snap.score>=snap.target?'Target conquered.':'Every ball teaches.'}</h2><div className="result-head"><div className="result-score">{snap.score}<span> / {snap.wickets}</span></div><div className="result-stats"><div><span className="tiny">BALLS</span><strong>{snap.balls}</strong></div><div><span className="tiny">BOUNDARIES</span><strong>{snap.history.filter(x=>x.runs>=4).length}</strong></div><div><span className="tiny">TARGET</span><strong>{snap.target}</strong></div></div></div><p>{snap.score>=snap.target?'A composed innings at Horizon Oval.':`${Math.max(0,snap.target-snap.score)} runs short. Find your rhythm in another ${longMatch?'match':'over'}.`}</p>{longMatch?<><ol className="result-overs" aria-label="Runs in each over">{played.map((o,i)=><li key={i} className={o.wickets?'w':''}><span className="tiny">OV {i+1}</span><strong>{o.runs}</strong>{o.wickets>0&&<small>{o.wickets}W</small>}</li>)}</ol>{bowling?.order&&<p className="result-bowlers" aria-label="Wickets and runs for each bowler">{[...new Set(bowling.order.slice(0,played.length))].map(n=><span key={n}>{nameOf(n)} <b>{figuresText(bowlerFigures(snap.history,bowling.order!,n))}</b></span>)}</p>}</>:<div className="result-balls" aria-label="This over">{snap.history.map((r,i)=><span key={i} className={r.wicket?'w':r.runs>=4?'b':''}>{r.wicket?'W':r.runs}</span>)}</div>}<WagonWheel history={snap.history}/><button className="primary" onClick={()=>void begin()}>{longMatch?'Play another match':'Play another over'} <span>↗</span></button><button className="text-button" onClick={leave}>Return to ground</button></section>}
  {settings&&editingLayout&&<BattingLayoutEditor layout={battingLayout} style={controlStyle} onChange={changeBattingLayout} onClose={()=>setEditingLayout(false)}/>}
  {settings&&!editingLayout&&<div className="modal-backdrop"><section className="menu-card" role="dialog" aria-modal="true" aria-label="Settings"><div className="eyebrow">YOUR EXPERIENCE</div><h2>Settings.</h2><label>Control mode<select value={input} onChange={e=>changeInput(e.target.value as typeof input)}><option value="manual">Keyboard / pointer · manual</option><option value="camera">Camera · air batting</option></select></label>{playing&&<p className="tiny">Changing control mode returns you to match setup.</p>}<BattingSettings input={batting} style={controlStyle} onStyle={changeControlStyle} offset={manualOffset} onOffset={changeManualOffset} learn={learnTiming} onLearn={changeLearnTiming} ring={timingRing} onRing={changeTimingRing} onEditLayout={()=>setEditingLayout(true)}/><label className="check"><input type="checkbox" checked={sound} onChange={e=>setSound(e.target.checked)}/> Procedural sound effects</label><label className="check"><input type="checkbox" checked={commentaryOn} onChange={e=>setCommentary(e.target.checked)}/> Voice commentary</label><label className="check"><input type="checkbox" checked={autoRun} onChange={e=>setAutoRun(e.target.checked)}/> Auto Running (off: call runs yourself)</label><label className="check"><input type="checkbox" checked={timingMeter} onChange={e=>setTimingMeter(e.target.checked)}/> Show timing meter</label><label className="check"><input type="checkbox" checked={large} onChange={e=>setLarge(e.target.checked)}/> Larger HUD text</label><label className="check"><input type="checkbox" checked={autoBowl} onChange={e=>setAutoBowl(e.target.checked)}/> Automatic next delivery</label><label>Match time<select aria-label="Time of day" value={timeOfDay} disabled={switching} onChange={e=>changeTime(e.target.value as MatchTime)}><option value="day">Day · afternoon sun</option><option value="night">Night · under floodlights</option></select></label><label>Kit<select aria-label="Kit" value={kit} onChange={e=>{const v=e.target.value as 'whites'|'coloured';setKitSetting(v);store('crease.kit.v2',v);}}><option value="coloured">Team colours · white ball</option><option value="whites">Whites · red ball</option></select></label><label>Time between balls<select aria-label="Time between balls" value={ballGap} onChange={e=>setBallGap(e.target.value as BallGap)}><option value="quick">Quick · 0.8 s after the bowler is back</option><option value="normal">Normal · 1.8 s</option><option value="relaxed">Relaxed · 3.5 s</option></select></label><label className="check"><input type="checkbox" checked={replaysOn} onChange={e=>setReplaysOn(e.target.checked)}/> Replays of boundaries and wickets, and the batters walking off and in (turn off on slow devices)</label>
   <label>Ball size<select aria-label="Ball size"  value={activeBallVisibility} onChange={e=>{
    const mode=e.target.value as BallVisibilityMode;
    setBallVisibility(mode);store('crease.ballVisibility',mode);
   }}><option value="natural">Real · as small as in life</option><option value="enhanced">Normal · small and sharp</option><option value="high">Large · easiest to see</option></select></label>
   <label>Batting camera<select aria-label="Batting camera" value={activeBattingView} onChange={e=>{const v=e.target.value as BattingView;setBattingView(v);store('crease.battingView',v);}}><option value="close">Close · behind the batter</option><option value="broadcast">Broadcast · high and wide</option></select></label>
   <label>Camera after the shot<select aria-label="Camera after the shot" value={ballView} onChange={e=>{const v=e.target.value as BallView;setBallView(v);store('crease.ballView',v);}}><option value="follow">Follow the ball · like television</option><option value="still">Stay behind the batter · calm</option></select></label>
   <label>Graphics<select aria-label="Graphics" value={quality} onChange={e=>setQuality(e.target.value as GraphicsPreference)}><option value="auto">Auto · {graphics.touch?'smooth and sharp':autoQuality==='low'?'Performance':'Balanced'}</option><option value="low">Performance</option><option value="balanced">Balanced</option><option value="high">High (phone)</option><option value="ultra">Ultra</option></select></label><label className="check"><input type="checkbox" checked={batterySaver} onChange={e=>setBatterySaver(e.target.checked)}/> Battery saver · 30 FPS</label>
   <label>Ball pitch marker<select aria-label="Ball pitch marker" value={markerSetting} onChange={e=>setMarkerSetting(e.target.value as MarkerSetting)}><option value="auto">Auto · on in Easy, off in Natural</option><option value="on">Always on</option><option value="off">Off</option></select></label><label>Marker visibility<select aria-label="Marker visibility" value={markerStyle} onChange={e=>setMarkerStyle(e.target.value as 'subtle'|'bright')}><option value="bright">Bright</option><option value="subtle">Subtle</option></select></label><label>Body tracking<select aria-label="Body tracking" value={bodyMode} onChange={e=>{const v=e.target.value as BodyMode;setBodyMode(v);store('crease.bodyMode.v4',v);}}><option value="off">Bat only</option><option value="balanced">Full body (default) · you move, your batter moves</option></select></label><p className="tiny">Body tracking changes apply when the camera is next enabled.</p><label>Motion sensitivity <b>{sensitivity.toFixed(1)}×</b><input type="range" min="0.6" max="1.8" step="0.1" value={sensitivity} onChange={e=>setSensitivity(Number(e.target.value))} aria-label="Motion sensitivity"/></label><p className="tiny">Camera frames stay on this device. No account or server is needed for play. Motion recognition is an experimental arcade input.</p><button className="primary" onClick={()=>setSettings(false)}>Save settings <span>✓</span></button><p className="legal"><a href="/privacy.html" target="_blank" rel="noreferrer">Privacy</a> <a href="/credits.html" target="_blank" rel="noreferrer">Credits</a></p></section></div>}
  {!playing&&<footer><span>BUILT FOR THE LOVE OF THE GAME</span><span>LOCAL INFERENCE <i/> ZERO UPLOADS</span><nav><a href="/privacy.html">Privacy</a><a href="/credits.html">Credits</a>{import.meta.env.DEV&&<a href="/apps/motion-lab/">Motion lab ↗</a>}</nav></footer>}
 {input==='camera'&&status.state!=='stopped'&&(screen==='camera'||(playing&&status.state!=='ready'))&&<PositionGuide free frameRef={frameRef} video={video} mode={mode} state={status.state} calibration={status.calibration} voice={sound}/>}
 {showDiag&&input==='camera'&&(screen==='camera'||playing)&&<MotionDiag telemetry={telemetry.current} status={status} fps={fps} last={lastSwing} intendedRef={intendedRef} extra={{hand,mode,difficulty}} poseCount={poseCount} bat={batPoseRef} contact={snap.liveContact??null} body={()=>motion.current?.body??null} pitch={{predicted:snap.pitchPrediction??null,actual:snap.delivery?.pitch??null}} rejects={snap.debug?.rejects} quality={()=>{
   const now=performance.now(),p=phone.current;
   return {camera:motion.current?.quality.summary(now),phone:p?{...p.timing.summary(now),state:p.state,active:p.active,bestRttMs:p.clock.ready?p.clock.rtt:null}:undefined};
 }} pipeline={()=>motion.current?.stats??null} inferredShare={()=>inferredFrames.current.length?inferredFrames.current.reduce((a,b)=>a+b,0)/inferredFrames.current.length:null}/>}
 </main>;
}
function saveResult(score:number,wickets:number){const r=indexedDB.open('crease',1);r.onupgradeneeded=()=>r.result.createObjectStore('innings',{autoIncrement:true});r.onsuccess=()=>{const db=r.result;const tx=db.transaction('innings','readwrite');tx.objectStore('innings').add({score,wickets,date:Date.now()});tx.oncomplete=()=>db.close();};}
const asset=new URLSearchParams(location.search).get('asset');
createRoot(document.getElementById('root')!).render(asset&&AssetViewer?<React.Suspense fallback={<p>Loading asset…</p>}><AssetViewer name={asset}/></React.Suspense>:<CrashGuard><App/></CrashGuard>);
// Phones play full screen in landscape (Sai): browsers hide the address bar only in fullscreen, which needs a tap,
// and Android allows the orientation lock only in fullscreen. So every tap re-enters fullscreen if the player left it
// (back gesture, app switch), then locks landscape. iPhone Safari has no page fullscreen: the home-screen app is
// full screen through the manifest and apple-mobile-web-app-capable. The rotate notice in index.html covers portrait.
if(matchMedia('(pointer: coarse)').matches){
 const lock=()=>{const o=screen.orientation as ScreenOrientation&{lock?:(o:string)=>Promise<void>};o?.lock?.('landscape').catch(()=>undefined);};
 const standalone=matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;
 const enter=()=>{
  const root=document.documentElement as HTMLElement&{webkitRequestFullscreen?:()=>void};
  if(document.fullscreenElement||standalone){lock();return;}
  if(root.requestFullscreen)root.requestFullscreen({navigationUI:'hide'}).then(lock,()=>undefined);
  else root.webkitRequestFullscreen?.();
 };
 lock();
 document.addEventListener('pointerup',enter,{passive:true});
}
