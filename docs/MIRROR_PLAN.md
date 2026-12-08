# Mirror batter: plan (2026-12-06)

Player request: the batter in the game should copy the player in the camera (step forward / back / sideways and the
batter does the same), the camera should use the whole webcam picture, and the Beginner ball should be a little faster.

## Research (web, 2026-12-06)
- Chrome crops and scales a camera to whatever size is asked for. Asking 640x480 (4:3) from a 16:9 laptop webcam cuts
  off the left and right of the picture (W3C mediacapture threads; Mozilla bugs 1286945 and related). Firefox does not
  crop native modes. Fix: ask for a mode the camera has natively (16:9 -> 640x360 / 1280x720) and keep a 4:3 camera
  at 4:3 (forcing 16:9 on a 4:3 sensor would cut off the feet).
- One webcam cannot measure depth directly (PhysCap: "depth prediction from the camera is often unstable"). The robust
  cues are body size in the image and where the feet touch the ground (TransPose: root translation from foot
  contact). The game already has both (RootEstimator torso cue + ground-contact cue fused in DepthGate).
- MediaPipe world landmarks are metric but hip-centred (no translation), so they cannot replace these cues by
  themselves. A weak-perspective scale fit over all joints is a fallback only (no worked example found, and the
  recorded fixtures do not contain world landmarks).

## Phases
1. Full camera view
   - Open the camera, read its native aspect from getCapabilities (max width / height), and re-apply the closest
     native-aspect mode (16:9 -> 640x360 or 1280x720; 4:3 stays 640x480). Keep 60 fps ideal.
   - Inference input keeps ~240 rows (wide frames get a wider input, ~427 px), so the player is not smaller to the model.
   - Camera previews follow the video aspect (no CSS crop); the skeleton overlay already maps by video size.
   - Diagnostics show the camera mode (e.g. "camera 1280x720 30 fps, 16:9 native").
   - Vertical field of view is unchanged by side cropping, so the depth model's FOV stays as it is.
2. Forward / back follows the player
   - Measured before: a 0.5 m dolly moved the drawn pelvis only 0.08-0.12 m. 0.5 m is far over the 15 cm step
     threshold, so a branch is holding it. Trace which DepthGate branch runs per frame on the avatar / small / still
     clips, fix that branch, and do not lower the noise thresholds from synthetic clips.
   - Gate: still clip pelvis spread stays ~0 mm (tools/batterjitter.mjs), dolly clip moves close to 0.5 m.
   - Camera hint to keep the feet in view (feet = the geometric depth cue).
3. Beginner ball a little faster: crawl band 10-13 m/s -> 12-15 m/s (43-54 km/h). Ladder and slow motion unchanged.

Each phase: focused tests, commit on feature/batter-human; at the end restart the HTTPS preview and push.
Human check needed: real webcam picture width, real forward / back steps, ball speed feel.
