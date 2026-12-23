// Three gaits of the game skeleton. node tools/film/rigstrip.mjs /tmp/gaits.bmp 9 tools/film/rigstrip.example.mjs
export default async ({ load, clips }) => {
  const gait = await load('apps/web/src/render/gait.ts'), strides = { walk: clips.get('Go_Walk'), jog: clips.get('Go_Jog'), run: clips.get('Go_Run'), long: clips.get('UAL_Jog') };
  return [['walk', (rig, k) => gait.poseWalking(rig, strides, k, 1.24)], ['jog', (rig, k) => gait.poseRunning(rig, strides, k, 2.8)], ['sprint', (rig, k) => gait.poseRunning(rig, strides, k, 7)]];
};
