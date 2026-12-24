#!/bin/sh
# Rebuilds public/assets/anim/match_moves.json. $1: folder with the BVH files of github.com/una-dinosauria/cmu-mocap.
# The metres it prints for a stride belong in apps/web/src/render/gait.ts.
node tools/retarget_bvh.mjs public/assets/fielder.glb public/assets/anim/match_moves.json \
  "$1/77_02.bvh:60-900:Stand_Easy:loop:level:hang=.6:close=.27" "$1/137_28.bvh:1780-2440:Stand_Hips:loop:level:close=.29" \
  "$1/138_24.bvh:88-300:Cel_Fist:upper:level" "$1/138_15.bvh:290-412:Cel_ArmsUp:upper:level" "$1/138_16.bvh:300-427:Cel_Wings:upper:level" \
  "$1/20_11.bvh:70-190:Cel_FiveHigh:upper:level" "$1/79_69.bvh:90-560:Cel_Glad:upper:level" "$1/82_10.bvh:200-520:Walk_Sad:upper:hang" \
  "$1/104_19.bvh:356-502:Go_Walk:cycle:level:hang" "$1/02_03.bvh:48-140:Go_Jog:cycle:level" "$1/09_01.bvh:34-123:Go_Run:cycle=79:level"
