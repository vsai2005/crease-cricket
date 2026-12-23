#!/bin/sh
# Rebuilds public/assets/anim/match_moves.json. $1: folder with the BVH files of github.com/una-dinosauria/cmu-mocap.
node tools/retarget_bvh.mjs public/assets/fielder.glb public/assets/anim/match_moves.json \
  "$1/77_02.bvh:60-900:Stand_Easy:loop:level:hang" "$1/137_28.bvh:1780-2440:Stand_Hips:loop:level" \
  "$1/138_24.bvh:88-300:Cel_Fist:upper:level" "$1/138_15.bvh:290-412:Cel_ArmsUp:upper:level" "$1/138_16.bvh:300-427:Cel_Wings:upper:level" \
  "$1/20_11.bvh:70-190:Cel_FiveHigh:upper:level" "$1/79_69.bvh:90-560:Cel_Glad:upper:level" "$1/82_10.bvh:200-520:Walk_Sad:upper:hang"
