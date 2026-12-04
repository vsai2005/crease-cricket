# Full-body retargeting (Motion V3)

## Skeleton

Every character shares one Quaternius rig: T-pose at rest, character facing local +Z. These bones are driven: `pelvis`, `spine_01..03`, `neck_01`, `Head`, `thigh/calf/foot_l|r`, `upperarm/lowerarm/hand_l|r`, and the finger curl bones. `HumanRig` records every bone's rest rotation and only **rotates** bones (two-bone IK for limbs, `orient` for the spine and head). The one exception is the pelvis translation for crouching, so bone lengths and character proportions are preserved by construction. The retargeting reads angles and positions, never the player's bone lengths, so it works with any rig that uses these bone names, including future Blender characters.

## Signals → joints (`poseBatterBody`)

| Signal (`body-tracking/retarget.ts`, `toWorld`) | Joint | Limit |
|---|---|---|
| Hip yaw (hip line from image x/scale and relative z) | pelvis yaw | ±115° from facing the bowler |
| Shoulder yaw − hip yaw (twist) | spine 0.3 / 0.3 / 0.4 | ±60° |
| Forward lean (torso vector along the hips' forward direction) | spine pitch, shared | −25…65° |
| Side lean | spine roll, shared | ±35° |
| Pelvis drop (root y) | pelvis translation, then knee IK | 0…0.55 m |
| Head yaw (ear or eye line minus shoulders), pitch (nose vs ear midpoint), roll (ear-line tilt) | neck 40 % / head 60 % | yaw ±80° around the torso, pitch −40…50°, roll ±35° |
| Tracked ankles (feet in world → character frame) | leg two-bone IK, knees forward | ±0.8 m around the root, never below the turf |
| Bat grip and blade (V2) | both arms, IK; finger grip | the bat is never moved for the body |
| Free wrist (wrists > 0.32 m apart) | non-top arm follows the wrist; grip opens | – |

Head yaw and pitch are measured against a neutral learned from the first 15 calm frames. Turning only the head changes the neck and head, never the body yaw or the gameplay camera.

## Ownership

- During live batting, the tracked body and bat own the batter.
- Dismissal, running between wickets, replays and the classic keyboard mode use the gameplay animation (the order in `stadium.poseAll`: dismissal → running → live body → live bat → classic).
- Physics results never follow an animation.
- If body tracking is off, the V2 behaviour applies: the character follows the bat.

## Occlusion

Each channel holds its last reliable value. It passes through 'estimated' (under 250 ms) and 'unavailable' (under 1 s) to 'lost'. A lost head eases back to neutral. Untracked feet use the bat-driven stance. A hidden wrist drops the free-hand target, so the hand returns to the bat.

## Tests

- `tests/retarget.test.ts` (12): yaw, twist and its limit, forward and side lean, head yaw with no body turn, roll, pitch, the head yaw clamp, a hidden head, wrists, wrap-around, world mapping and play-space clamps, finite outputs, determinism.
- `tests/motionV3Batting.test.ts` (12): bat composition and contact while moving.

A rig-level visual check with a real person is part of `docs/HUMAN_TEST.md`.

## Limitations

- Per-finger replication is not claimed: the fingers keep the grip curl, or open for a free hand.
- Elbows come from IK, not tracked elbow landmarks. Arms follow the bat or wrist targets.
- Foot yaw follows the hips, not the tracked toes.
- The body-proportion adaptation is the V2 per-player scale. The character's bones never change length.
