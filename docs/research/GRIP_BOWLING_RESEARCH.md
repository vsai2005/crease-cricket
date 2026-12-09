# Deep Research Report: Batting Grip & Bowling Action Realism

> **Scope & Baseline:** Research-only audit (no files edited, no shell commands run) across [CHARACTER_ANIM_RESEARCH.md](file:///C:/Users/vsair/OneDrive/Desktop/game/docs/research/CHARACTER_ANIM_RESEARCH.md), [GRAPHICS_PLAN.md](file:///C:/Users/vsair/OneDrive/Desktop/game/docs/GRAPHICS_PLAN.md), [rig.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/rig.ts), [poses.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts), [stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts), [anim_bat.py](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bat.py), [anim_bowl.py](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bowl.py), [equipment.py](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/equipment.py), [rig.py](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/rig.py), [bowling.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/packages/cricket/bowling.ts), [index.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/packages/animation/index.ts), [ikprobe.mjs](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/ikprobe.mjs), [gripcheck.mjs](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/gripcheck.mjs), [releaseprobe.mjs](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/releaseprobe.mjs), and [bowlaction.mjs](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/bowlaction.mjs).

---

# Part A — Batting Grip

## A1. Correct Batting Grip (ECB / Cricket Australia / MCC Coaching Manuals & Biomechanics)

Per the **MCC Coaching Manual**, **ECB Coach Development**, and **Cricket Australia** batting frameworks, the orthodox grip is built to let both wrists hinge freely in the vertical swing plane while presenting the full face of the bat straight down the pitch:

| Element | Orthodox Specification (Right-Handed Batter) | Quantitative Target |
| :--- | :--- | :--- |
| **Hand spacing** | Hands **touching / no gap** on the middle-to-upper handle (top hand = left, bottom hand = right). A gap breaks the single-lever hinge and reads immediately as a baseball/hockey grip. | Palm-centre spacing **`8.5–9.5 cm`** (one gloved hand width); zero visible rubber between gloves. Top glove edge **`2–5 cm`** below the handle butt. |
| **Top vs. bottom hand roles** | **Top (left) hand** is the *director* — firmer grip (~70% pressure), controls bat-face alignment, straight-bat path, and backlift. **Bottom (right) hand** is the *guide/accelerator* — lighter grip (~30% pressure, primarily thumb + forefinger; ring/pinky relaxed), adds power late in the downswing. | Top hand grip firmness `~0.95–1.0`; bottom hand `~0.75–0.85` (softer on defence). |
| **"V" alignment** | The "V" formed by thumb and index finger of **both** hands points up the handle aligned **between the splice (central spine) and the outside edge** (the off-side edge). Top-hand V slightly closer to outside edge; bottom-hand V pointing down the splice or slightly toward outside edge. | Top-hand V: **`25°–40°`** from spine toward outside edge. Bottom-hand V: **`10°–25°`** from spine toward outside edge. *(>45° = "open/weak"; <0° toward inside edge = "closed/strong" bottom-hand grip.)* |
| **Palm & knuckle alignment** | **Palms roughly oppose each other** across the handle (`~150°–170°` apart around the handle axis). Top-hand knuckles face the **bowler / mid-off**; bottom-hand knuckles face the **wicketkeeper / mid-wicket**. | Top palm normal ≈ back-of-bat (`-Z` rotated ~25° toward leg); bottom palm normal ≈ face-of-bat (`+Z` rotated ~15° toward leg). |
| **Finger & thumb wrap** | Fingers wrap obliquely around the ~30 mm diameter handle (index slightly less curled than middle/ring/pinky); **thumbs oppose** across the front/outside-edge side of the handle (CMC `thumb_01` abducted & opposed ~35°–45°) so thumb pad rests near the side of the index finger. | MCP `55°–70°`, PIP `75°–90°`, DIP `45°–60°`; `thumb_01` opposition `35°–45°`, `thumb_02` `25°–35°`, `thumb_03` `20°–30°`. |
| **Stance bat face & elbow position** | Bat toe tapped behind/beside back-foot toes (or hovering 2–5 cm), handle angled forward toward front hip. Bat face square to slightly open (`0°–15°` toward point). **Front (left) elbow** high/relaxed pointing toward mid-off/bowler; **bottom (right) elbow** tucked lower near the right hip. | Bat pitch in stance `-15° to -22°` (handle ahead of toe); front elbow `~105°–125°` flexion, back elbow `~95°–115°`. |
| **Backlift (pick-up) & wrist cock** | Initiated by the top hand as the bowler enters delivery stride. Orthodox MCC lifts straight back toward keeper/stumps; modern coaching (CA / ECB / Hurrion biomechanics) lifts toward **2nd slip / gully** (`15°–30°` off-side of middle stump) with **wrists cocked** (radial deviation `25°–35°`) so the bat toe points up/back and face is slightly open (`20°–35°` toward point), then closes cleanly through the downswing. | Backlift hand height: waist-to-ribcage (`1.10–1.25 m`); wrist cock `25°–35°`; blade `30°–55°` above horizontal. |

### How the Grip Adapts Across Shots
- **Straight / Cover Drive:** Orthodox V-alignment maintained; **top hand dominates**, front elbow stays high pointing down the line of the shot; bottom hand stays relaxed through impact so the blade stays vertical and doesn't roll closed prematurely.
- **Forward Defence:** Bottom hand **relaxes noticeably ("soft hands")** — ring and pinky fingers loosen (`curl ~0.6–0.7`) to deaden rebound; hands stay ahead of the bat toe (`12°–18°` downward angle) with front elbow high.
- **Pull / Hook:** Bottom hand **firms up** to accelerate the bat horizontally; wrists stay cocked during backlift then **roll over** (`forearm pronation/supination ~35°–50°` around impact) to keep the ball down along the turf.
- **Sweep:** Bottom hand drives the low horizontal arc; top hand guides height while wrists roll over at contact to prevent top-edging; hands drop to knee/thigh height (`~0.60–0.65 m`).

---

## A2. Codebase Audit — Concrete Batting Grip Errors (`file:line`)

In character coordinates ([poses.ts:7-8](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts#L7-L8)): `+Z` = toward bowler (bat face normal), `+Y` = up (handle axis), `-X` = off side (right-hander's chest/outside edge), `+X` = leg side (inside edge).

1. **CRITICAL — Both hands are rotated ~90° wrong around the bat handle ("axe / sideways-edge grip"):**
   - [poses.ts:138-139](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts#L138-L139), [poses.ts:438-439](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts#L438-L439), [poses.ts:496-499](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts#L496-L499): Sets `wrap = V(0, 0, 1).applyQuaternion(batQuat)` (pointing straight along the **bat face normal `+Z`**) and passes the **same `fingers: wrap`** vector to both `topSide` and `bottomSide`.
   - [anim_bat.py:316-321](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bat.py#L316-L321) and [anim_bat.py:431-436](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bat.py#L431-L436): Builds `b_target = Matrix((bat_face_b, bat_up_b, z_col))` and maps **both** `hand_basis_rest['l']` and `hand_basis_rest['r']` to it. Because `fwd` (wrist→knuckles) is mapped to `bat_face_b` (`+Z`) instead of the outside-edge direction (`-X`), the left palm faces `-X` (off side) and the right palm faces `+X` (leg side), with **both wrists stacked behind the spine (`-Z`)**. In reality, `fwd` must point toward the **outside edge (`-X`, rotated ~25° toward spine)** so the left palm faces `-Z` (back of hand facing bowler `+Z`) and the right palm faces `+Z` (back of hand facing keeper `-Z`) — **palms opposing each other across the handle, "V"s aligned with splice/outside edge**.
2. **CRITICAL — Zero hand-roll control in runtime `applyArms`:**
   - [rig.ts:209-210](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/rig.ts#L209-L210): `rig.aimAt('hand_' + side, 'middle_01_' + side, fingerDir)` only aligns the 1D vector `wrist → middle_01` using shortest-arc `setFromUnitVectors` ([rig.ts:33](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/rig.ts#L33)). Axial roll of the palm around `wrist → middle_01` is completely unconstrained and drifts arbitrarily with IK elbow angle — so palms frequently face up, down, or away from the handle.
3. **CRITICAL — `thumb_01` (CMC opposition joint) is never rotated, and thumbs curl on the finger-flexion axis:**
   - [rig.ts:89-98](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/rig.ts#L89-L98): `rig.grip` only curls `thumb_02` (`0.6 rad`) and `thumb_03` (`0.5 rad`) around hardcoded `CURL_AXIS = (0, 0, 1)` ([rig.ts:17](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/rig.ts#L17)). `thumb_01_{l,r}` is never touched.
   - [anim_bat.py:329-333](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bat.py#L329-L333): Same omission — `thumb_01` is unkeyed, and `thumb_02`/`thumb_03` curl about `curl_axis_w` (the four-finger hinge axis) rather than opposing across the handle. Visually, the thumbs fold flat into the palm or stick out instead of wrapping over the handle to form the "V".
4. **HIGH — Hands are spaced 4–6 cm too far apart ("split-hand" grip) and sit too low on the handle:**
   - [equipment.py:583-601](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/equipment.py#L583-L601): The rubber grip runs from `y = -0.100 m` to `+0.185 m` (`28.5 cm` total).
   - [stadium.ts:810](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L810), [stadium.ts:905](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L905), [stadium.ts:921](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L921): Offsets the bat pivot by `-0.06 m` from `Socket_BatGrip_L`, placing the top palm at `y = +0.06 m` (**12.5 cm of empty handle sticking out above the top glove**).
   - [poses.ts:86](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts#L86), [anim_bat.py:40](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bat.py#L40): `HANDLE_GAP = 0.13 m` (`13 cm`), and [poses.ts:136](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts#L136), [poses.ts:404](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts#L404), [poses.ts:495](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts#L495) use `0.15 m` (`15 cm`). Since a gloved hand is ~8.5–9.5 cm wide, `13–15 cm` leaves a **3.5–6 cm gap** between the gloves and pushes the bottom hand down to `y = -0.07 m` (almost onto the exposed cane neck at `-0.096 m`).
5. **HIGH — `poseBatterBody` (Motion V3 full-body live mode) omits `seatBottomHand`:**
   - [poses.ts:495-501](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts#L495-L501): Calls `applyArms` with wrist target `bottom = grip + 0.15 * blade` and **never calls `seatBottomHand`**, reintroducing the floating bottom-glove offset in full-body webcam play.
6. **MEDIUM-HIGH — Zero forearm pronation/supination distribution & symmetric elbow poles:**
   - [rig.ts:116-135](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/rig.ts#L116-L135): 2-bone `ik()` leaves 100% of axial wrist rotation on `hand_{l,r}` with zero twist shared onto `lowerarm_{l,r}` (risking wrist mesh pinch once proper hand orientations are applied).
   - [rig.ts:206-207](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/rig.ts#L206-L207): `applyArms` uses symmetric elbow poles `(±elbowOut, -1, -0.2)` for both arms, dragging the front (left) elbow downward/back instead of keeping the **front elbow high toward mid-off** and the **bottom elbow tucked by the hip**.
7. **MEDIUM — Uniform finger curl on all digits & both hands; straight/closed backlift:**
   - [rig.ts:91-95](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/rig.ts#L91-L95) & [anim_bat.py:228-233](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bat.py#L228-L233): Same grip intensity `1.0` for both hands on every shot (no soft bottom hand on `defend`).
   - [poses.ts:132-134](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts#L132-L134) & [poses.ts:371-378](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts#L371-L378): `batQuatFromBlade` forces the face dead-square to `+Z` in stance; [anim_bat.py:81-86](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bat.py#L81-L86) lifts dead-straight back (`bx = -0.08, fx = 0`) with no 2nd-slip angle or open-face wrist cock.
8. **MEDIUM — `batQuatFromSockets` (`stadium.ts:825-835`) & `_place_preview_bat` (`anim_bat.py:544-549`) assume `middle_01 - hand` = bat face normal:**
   - Because the runtime derives the clipped bat's face normal directly from `knuckle - wrist` of `hand_l`, fixing the hand orientation to the real grip (where `knuckle - wrist` points toward the outside edge `-X`, NOT `+Z`) **must also update `batQuatFromSockets` and `_place_preview_bat`** to derive the bat face normal from `hand_l`'s **dorsal (back-of-hand) normal** (rotated by the V-angle offset) rather than `knuckle - wrist`!

---

## A3. Fix Design — Batting Grip

### 1. Target Hand Transforms Relative to the Bat Frame
Bat local frame (Y-up in Three.js, right-handed batter): `+Y` = handle axis (blade → butt), `+Z` = hitting face normal, `-X` = outside (off-side) edge, `+X` = inside (leg-side) edge. Handle radius `r_h = 0.015 m`; rubber grip spans `y ∈ [-0.100, +0.185] m`.

| Parameter | Top Hand (`hand_l` for RH) | Bottom Hand (`hand_r` for RH) | Rationale |
| :--- | :--- | :--- | :--- |
| **Palm socket `y` along handle** | **`+0.105 m`** (change `attachBat` offset from `0.06` → **`0.105 m`**) | **`+0.015 m`** (`HANDLE_GAP = 0.090 m`, down from `0.13/0.15 m`) | Top glove edge sits ~3.5 cm below butt (`+0.185 m`); gloves touch with zero gap; bottom glove sits cleanly on rubber above cane neck (`-0.096 m`). |
| **Radial offset from handle axis** | `0.018 m` along `-palmNormal` (palm surface touches `r_h = 0.015 m`) | `0.018 m` along `-palmNormal` | Keeps palm mesh flush on grip without clipping the cane or floating. |
| **Roll about handle `+Y` (`V`-angle)** | `fwd` (wrist→knuckles) = **`(-cos 30°, 0, -sin 30°)`** = `(-0.866, 0, -0.500)` | `fwd` = **`(-cos 18°, 0, +sin 18°)`** = `(-0.951, 0, +0.309)` | Top-hand V points **30°** from spine toward outside edge; bottom-hand V points **18°** toward outside edge (between splice and outside edge). |
| **Resulting palm normal (`rad = +Y`)** | `palm_l = fwd × (+Y)` = **`(+0.500, 0, -0.866)`** (back of hand faces bowler/mid-off) | `palm_r = (+Y) × fwd` = **`(+0.309, 0, +0.951)`** (back of hand faces keeper/mid-wicket) | Palms oppose at **`162°`** (`arccos(-0.95)`) across the handle — textbook cricket grip. |
| **Ulnar/radial tilt (wrist cock)** | Stance: `12°` radial; Backlift: `28°` radial; Contact (drive): `8°` radial | Stance: `10°` radial; Backlift: `25°` radial; Contact: `5°` radial | Natural wrist hinge along handle axis. |

*(Left-handed batters mirror X and swap `l`/`r`.)*

### 2. Per-Joint Finger Curl Values (Radians, Local Flexion Axis)
Replace uniform curl in [rig.ts:89-98](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/rig.ts#L89-L98) and [anim_bat.py:228-233](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bat.py#L228-L233) with anatomically graduated curl + **`thumb_01` CMC opposition**:

| Digit | Joint 01 (MCP / CMC) | Joint 02 (PIP / MCP) | Joint 03 (DIP / IP) | Notes |
| :--- | :---: | :---: | :---: | :--- |
| **Index** | `0.95 rad` (54°) | `1.30 rad` (74°) | `0.85 rad` (49°) | Slightly looser trigger wrap; forms the "V" with thumb. |
| **Middle** | `1.15 rad` (66°) | `1.48 rad` (85°) | `1.00 rad` (57°) | Primary handle wrap. |
| **Ring** | `1.20 rad` (69°) | `1.52 rad` (87°) | `1.05 rad` (60°) | Scale by `0.70` on bottom hand during `defend` ("soft hands"). |
| **Pinky** | `1.22 rad` (70°) | `1.48 rad` (85°) | `1.00 rad` (57°) | Scale by `0.65` on bottom hand during `defend`. |
| **Thumb** | **`thumb_01`: +0.65 rad (37°) opposition + 0.30 rad abduction** | `0.50 rad` (29°) flexion | `0.40 rad` (23°) flexion | Computed from rest bone basis (not hardcoded `CURL_AXIS`) so thumb wraps *around* the handle opposite the fingers. |

### 3. Wrist / Forearm Twist Distribution & Elbow Poles
- Add `orientHand(side, fwdWorld, radWorld)` in [rig.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/rig.ts) using a full 3-axis orthonormal basis (replacing 1D `aimAt`) to lock palm normal, V-angle, and handle alignment.
- After 2-bone arm IK, extract the axial twist angle $\theta_{\text{twist}}$ between `lowerarm_{s}` and the target `hand_{s}` orientation about the forearm axis (`lowerarm → hand`), apply **`0.55 * θ_twist`** to `lowerarm_{s}` (clamped to `[-80°, +80°]`) and the remaining **`0.45 * θ_twist`** to `hand_{s}` — eliminating wrist candy-wrapper pinch.
- Use **asymmetric elbow poles** in `applyArms` for batting: front (top) arm pole toward `(+0.35*h, +0.25, +0.75)` (elbow high toward mid-off/bowler); bottom arm pole toward `(-0.65*h, -0.55, -0.35)` (elbow tucked near back hip).
- Call `seatBottomHand` in `poseBatterBody` ([poses.ts:500](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts#L500)) whenever `!b.freeHand`.
- Update `batQuatFromSockets` ([stadium.ts:814-836](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L814-L836)) and `_place_preview_bat` ([anim_bat.py:534-554](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bat.py#L534-L554)) to reconstruct bat face normal `+Z` from `hand_l`'s dorsal normal rotated by `-30°` about `y_axis` (matching the new grip basis).

### 4. Measurable Verification (`tools/gripcheck.mjs` Extensions)
Extend [gripcheck.mjs](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/gripcheck.mjs) to sample stance + every shot clip at `p ∈ {0, 0.17, 0.42, 0.72}` and assert:

| Metric | How to Measure | Pass Threshold |
| :--- | :--- | :--- |
| **Palm-to-handle radial distance** | Perpendicular distance of `Socket_BatGrip_L` and `Socket_BatGrip` from bat handle axis | **`<= 2.5 cm`** (ideal `1.5–2.0 cm`, glove palm flush on `1.5 cm` handle) |
| **Hand-to-hand spacing along handle** | `(pTop - pBot) · batUp` | **`8.0–10.0 cm`** (target `9.0 cm`, zero visible gap) |
| **Top-hand position on handle** | `(pTop - batPivot) · batUp` | **`+0.090 to +0.120 m`** (glove near top of rubber grip) |
| **Palm opposition angle** | Angle between `palmNormal_L` and `palmNormal_R` projected perpendicular to `batUp` | **`140°–180°`** (palms facing each other across handle) |
| **Top & bottom "V" alignment** | Angle from bat spine (`-Z`) toward outside edge (`-X`) of `(thumb_02 - index_01)` bisector projected onto `⊥ batUp` | Top: **`15°–45°`**; Bottom: **`5°–35°`** |
| **Thumb wrap angle** | Angle between `thumb_01 → thumb_03` and `hand → middle_01` in palm plane | **`>= 35°`** (proves thumb opposes around handle rather than lying flat) |

---

# Part B — Bowling Action (Fast & Spin)

## B1. Biomechanics of a Legal Fast-Bowling Action

Synthesized from **Bartlett et al. (1996)** ([DOI: 10.1080/02640419608727727](https://doi.org/10.1080/02640419608727727)), **Elliott (2000)** ([DOI: 10.1080/026404100446784](https://doi.org/10.1080/026404100446784)), **Portus et al. (2004)** ([DOI: 10.1080/14763140408522845](https://doi.org/10.1080/14763140408522845)), **Ferdinands et al. (2009, 2010, 2013)** ([DOI: 10.1016/j.jbiomech.2009.04.035](https://doi.org/10.1016/j.jbiomech.2009.04.035), [DOI: 10.1080/14763141.2010.523844](https://doi.org/10.1080/14763141.2010.523844), [DOI: 10.1080/19346182.2012.737800](https://doi.org/10.1080/19346182.2012.737800)), **Worthington, King & Ranson (2013)** ([DOI: 10.1123/jab.29.1.78](https://doi.org/10.1123/jab.29.1.78)), and **MCC Law 21.2–21.3 / ICC Elbow Extension Protocol**:

| Phase / Parameter | Biomechanical Standard (Right-Arm Fast) | Quantitative Range |
| :--- | :--- | :--- |
| **Run-up speed** | Progressive acceleration to optimal controllable speed at BFC (Ferdinands et al. 2010; Worthington et al. 2013). | **`5.3–6.5 m/s`** at BFC (`~15–22 m` approach; our gameplay `11 m / 6.2 m/s` is well-tuned). |
| **Gather / Bound** | Controlled forward-upward leap off front (left) foot; pelvis lifts `8–14 cm`; hands gather high near chin/chest; body begins turning side-on/semi-open in mid-air. | Duration **`~220–280 ms`**; CoM lift `0.08–0.14 m`. |
| **Back-Foot Contact (BFC)** | Back (right) foot lands parallel to crease (side-on: `75°–90°` yaw) or `45°–65°` (semi-open). **Action classification** (Bartlett 1996; Portus 2004): *Side-on* (shoulders & hips `~70°–90°` from target), *Front-on* (`<45°`), *Mixed* (hip-shoulder separation `>30°` at BFC or **shoulder counter-rotation `>30°`** post-BFC → high lumbar stress-fracture risk, Elliott 2000). **Target for clean semi-open/side-on action:** BFC separation **`<= 15°`**, counter-rotation **`<= 20°`**. | `BFC → FFC`: **`180–250 ms`**. Delivery stride length: **`1.30–1.55 m`** (`~75–85%` of stature). |
| **Front-Foot Contact (FFC)** | Peak braking GRF (`5–9× BW`) within `25–30 ms` of landing. **Dynamic hip-shoulder separation ("X-factor")** peaks here: hips have driven open (`pelvis ~ -25° to -15°`) while thorax stays closed (`-55° to -45°`) → **`30°–45°` separation**. **Front knee:** fastest bowlers are *extenders* or *flexor-extenders* — landing at **`155°–170°`** and bracing/extending to **`160°–175°`** at release (Portus 2004; Worthington 2013). | `FFC → Ball Release (BR)`: **`80–120 ms`** (target **`~105–115 ms`**). Front knee **`>= 155°`** at BR. |
| **Non-bowling (front) arm** | High at BFC (`~140°–155°`, pointing toward batter/keeper), **pulls down sharply** from late BFC through FFC into the left ribcage/hip (`~20°–35°` at BR), creating a torque lever that accelerates thoracic flexion and rotation. | Peak pull-down angular velocity precedes bowling arm peak by `~40–60 ms`. |
| **Bowling arm path & Law 21.3** | **Delayed circumduction** (Worthington 2013): at FFC, bowling arm is still well behind (`~225°–240°`, ~45°–60° behind vertical) and whips rapidly (`900–1,400°/s`) through a near-vertical circle brushing past the right ear. **MCC Law 21.3 / ICC rule:** elbow extension from upper-arm horizontal (`270°` / shoulder level) to release (`180°`) must be **`<= 15°`**. | Elbow flexion `165°–180°` (near-straight) from `270° → 180°`; net extension **`<= 10°`** (safe legal margin below `15°`). |
| **Trunk flexion & lateral flexion** | Rapid **upper-trunk (thoracic) forward flexion** (`+20° to +35°` between FFC and BR — top speed predictor in Worthington 2013) combined with **contralateral lateral trunk flexion** (**`25°–38°`** lean toward left/non-bowling side) so the right shoulder stacks vertically over the braced front leg. | Forward thoracic flexion `+25°–35°`; lateral lean `+25°–35°` toward `+X` (left). |
| **Wrist, seam & release height** | Wrist slightly cocked (`-10° to -15°` extension) behind the ball until just before BR, then snaps to neutral/slight flexion (`0° → +20°`) with index & middle fingers straddling the upright seam (backspin ~10–12 rev/s). **Release height:** **`1.10–1.20× stature`** (for `1.80 m` rig: `1.98–2.16 m`; our `BOWLERS` use `2.08–2.22 m` scaled via `calibrateBowler`). | Release angle: arm `~175°–185°` (vertical ± 5°), hand slightly ahead of shoulder. |
| **Head stability** | Head stays **level and locked on the target** from BFC through BR (`< 8°` yaw/roll drift), only pitching down *after* release during follow-through. | Yaw error `< 8°`, roll `< 10°` from BFC to BR. |
| **Follow-through** | Deep trunk flexion (`40°–50°`) over the braced front leg, bowling arm sweeps down and across past the left hip/thigh, back (right) leg swings powerfully forward to catch momentum, decelerating over 3–4 strides **veering slightly off the danger area** (`+X` / `-X` away from middle of pitch). | `BR → full follow-through`: `~250–350 ms`; recovery to walk/fielding by `~0.85 s` post-BR. |

---

## B2. Spin Bowling Biomechanics (Finger Spin & Wrist Spin)

Synthesized from **Chin et al. (2009)** ([DOI: 10.1080/14763140903229476](https://doi.org/10.1080/14763140903229476)) and **Spratford et al. (2018, 2020)** ([DOI: 10.1080/02640414.2019.1696265](https://doi.org/10.1080/02640414.2019.1696265)):

| Parameter | Finger Spin (Off-Break) | Wrist Spin (Leg-Break / Googly) | Contrast vs. Fast Bowling |
| :--- | :--- | :--- | :--- |
| **Run-up & Gather** | Short, rhythmic walk/jog (`4–6 steps`, `3.2–4.0 m/s`); **no high leap** — smooth step-gather onto back foot (`CoM lift <= 0.03 m`). | Slightly faster curved jog (`5–8 steps`, `3.5–4.3 m/s`); low, coiled gather onto back foot. | No explosive bound; ~half the approach speed (`bowling.ts` already uses `3.6 / 3.9 m/s`). |
| **BFC Alignment & Stride** | Classic **side-on** (`-80° to -90°`), shorter delivery stride (`1.05–1.20 m`). | **Semi-open to side-on** (`-65° to -85°`) with deeper hip coil; stride `1.10–1.25 m`. | 20–30 cm shorter stride; lower braking GRF. |
| **Front-Foot Pivot** | Lands firmly on front foot (`145°–160°` knee, less rigid than pace), then **pivots up onto the ball of the front foot** as hips and right shoulder drive all the way through (`-85° → +50°`). | Strong **front-foot pivot** (`~90°+` foot/hip rotation around the front leg axis) — essential to whip the wrist across the ball for max RPM (Spratford 2020). | Rotational pivot dominates over linear forward dive. |
| **Arm Path & Wrist/Finger Action** | Upright/high arm (`~170°–180°` at release, slightly wider `bowlx ~ -0.08 m`); forearm pronation + index-finger rip down the right side of the ball. | Slightly lower/wider arm arc (`~160°–172°`, `bowlx ~ -0.14 m`) with strong **wrist hyperextension → rapid flexion + ulnar/radial snap** ("turning the doorknob" / flicking out the back of the hand). | Slower arm circumduction (`600–850°/s`), much higher wrist/forearm angular velocity. |
| **Trunk & Release Height** | More upright trunk (`lean 10°–18°`, lateral lean `12°–20°`); release height **`~1.05–1.10× stature`** (`1.90–1.98 m`). | Slightly more side-bend (`18°–26°`) and dip over front hip; release height **`~1.02–1.08× stature`** (`1.85–1.95 m`). | Lower release than pace (`2.08–2.22 m`); matches `BOWLERS.offspin` (`1.95`) & `legspin` (`1.88`). |
| **Follow-through** | Controlled 1–2 step finish over the front leg, right shoulder finishes pointing toward batter/mid-on, body upright quickly (`lean <= 25°`). | Deep rotational finish (`pelvis +55°`, `thorax +70°`), bowling arm finishes low across left hip, quick upright recovery. | Compact, controlled stop — no 42° sprint dive. |

---

## B3. Codebase Audit — Concrete Bowling Deviations (`file:line`)

1. **CRITICAL — No spin bowling action exists (spinners play the fast-bowling leap):**
   - [anim_bowl.py:29-57](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bowl.py#L29-L57), [stadium.ts:478-484](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L478-L484), [stadium.ts:971](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L971): Only one `Bowl` clip and one `RunUp` clip exist in `bowler.glb`. `offspin` and `legspin` bowlers perform a 10 cm vertical bound, 1.5 m fast-bowler stride, and 42° sprint follow-through.
2. **CRITICAL — `FFC → Release` is 183 ms (~65% too slow) and bowling arm rotates at constant ~350°/s:**
   - [anim_bowl.py:30](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bowl.py#L30): FFC is at `0.55 s` and release at `22/30 = 0.7333 s` (`183 ms`, vs. real `80–120 ms`).
   - [anim_bowl.py:48](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bowl.py#L48): `"bowl": [425, 374, 316, 276, 244, 213, 180, ...]` moves `72°` in `250 ms` (`288°/s`) before FFC and only `64°` in `183 ms` (`349°/s`) from FFC to release — zero delayed circumduction and zero explosive whip (`900–1,400°/s` real).
3. **CRITICAL — Backwards hip-shoulder separation (shoulders lead hips instead of lagging):**
   - [anim_bowl.py:33-34](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bowl.py#L33-L34): At FFC (`0.55 s`), `turn = -40°`, `sturn = -4°` (only `4°` separation, vs. real `30°–45°`). At `0.65 s`, `turn = -10°`, `sturn = +6°` — shoulders have already *overtaken* the hips before release!
   - [poses.ts:163](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts#L163) & [poses.ts:178-182](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts#L178-L182): Procedural fallback `poseBowler` omits `hipTurn` entirely (`0°` separation).
4. **CRITICAL — Planted front foot slides forward 14.2 cm after FFC:**
   - [bowling.ts:137](file:///C:/Users/vsair/OneDrive/Desktop/game/packages/cricket/bowling.ts#L137) & [bowling.ts:152-155](file:///C:/Users/vsair/OneDrive/Desktop/game/packages/cricket/bowling.ts#L152-L155): `bowlerApproach` keeps moving the bowler root forward until `t = tl.release` (`actionDistance = 2.27 m` for pace). Between FFC (`0.55 s`, `k = 0.75`) and release (`0.7333 s`, `k = 1.0`), the root advances `2.27 × 0.25² = 14.2 cm`, while [anim_bowl.py:41](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bowl.py#L41) holds `lz = 0.73 m` constant — visibly skating the planted front shoe across the popping crease.
5. **HIGH — Zero contralateral trunk lateral flexion & 100% of forward lean dumped on `pelvis`:**
   - [anim_bowl.py:207-210](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bowl.py#L207-L210): `hips = RotZ(turn) @ RotX(lean)` puts all forward pitch (`-12°` to `+42°`) on `pelvis` while `spine_01/02/03` have **zero pitch** and **zero lateral roll** (real fast bowlers show `25°–38°` contralateral side-flexion and `20°–35°` thoracic forward flexion).
   - [poses.ts:178-182](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts#L178-L182): `poseBowler` omits `sideLean`.
6. **HIGH — Feet have no `COPY_ROTATION` constraint (locked facing straight `+Z` at side-on BFC):**
   - [anim_bowl.py:164-169](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bowl.py#L164-L169): Unlike `anim_bat.py`, `anim_bowl.py` never adds `COPY_ROTATION` to `foot_l`/`foot_r`. During the `-92°` side-on BFC (`0.30 s`), the back foot points straight down the pitch instead of parallel to the crease (`-80° to -88°`).
7. **HIGH — Mid-air pelvis `shift` reverses backward by 24 cm during the bound:**
   - [anim_bowl.py:37](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bowl.py#L37): `"shift": [0.05, 0.20, -0.04, 0.08, ...]` jumps forward to `+0.20 m` at `0.14 s` (mid-bound) then yanks backward to `-0.04 m` at `0.30 s` (BFC), creating an unnatural hitch in the air.
8. **MEDIUM-HIGH — Frozen clavicles, unkeyed `neck_01`/`ball_l`/`ball_r`, unstable head, hard `RunUp → Bowl` snap:**
   - [anim_bowl.py:212](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bowl.py#L212): `Head` only undoes `80%` yaw and `60%` pitch (21° off-target at BFC; 17° down at follow-through); `neck_01` is unkeyed; `clavicle_r` never elevates at release; `ball_l`/`ball_r` never flex.
   - [stadium.ts:210-232](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L210-L232): Hard 1-frame snap between `RunUp` and `Bowl` (no inertialization or blend).
   - [poses.ts:186,191](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts#L186): Procedural `poseBowler` uses `r = 0.49 m` (shorter than arm length `~0.55 m`) with `elbowOut = 0.3`, visibly bending the bowling elbow at release.

---

## B4. Fix Design — Bowling Action (Fast & Spin)

### 1. Revised Key-Pose Table — Fast Bowling (`Bowl_Fast`, 30 fps, release locked at `22/30 = 0.7333 s`)
All angles in degrees (character frame: `+Z` forward, `+X` left). **Kinetic-chain timing:** FFC moved to **`0.62 s`** (`113 ms` before release); pelvis leads thorax by `35–45 ms`; front arm pulls down `45 ms` before bowling arm peaks; clavicles elevate `+18°` on right at release and depress `-10°` on left at FFC.

| Phase | Time (s) | Pelvis Yaw | Thorax Yaw (`sep`) | Lat. Lean (`+X` L) | Spine Pitch (Pelvis / Upper) | Front Knee Angle | Bowl Arm (`ψ`, `r`) | Front Arm (`ψ`) | Head Yaw / Pitch (World) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Gather start** | `0.00` | `-25°` | `-28°` (`-3°`) | `0°` | `10° / 4°` | `135°` (push) | `430°`, `0.32 m` | `70°` | `0° / 2°` |
| **Bound apex** | `0.16` | `-62°` | `-68°` (`-6°`) | `-4°` | `2° / -4°` | `95°` (high knee) | `385°`, `0.42 m` | `125°` | `0° / 0°` |
| **BFC (side-on)** | `0.33` | `-82°` | `-88°` (`-6°`) | `-10°` | `-4° / -8°` | `110°` (striding) | `325°`, `0.55 m` | `152°` (high) | `0° / 0°` |
| **Mid-stride** | `0.48` | `-62°` | `-78°` (`-16°`) | `0°` | `0° / -2°` | `150°` (reaching) | `278°`, `0.56 m` | `132°` | `0° / 0°` |
| **FFC (brace)** | **`0.62`** | **`-26°`** | **`-62°` (`-36°`)** | **`+14°`** | `6° / 6°` | **`158°`** (braced) | **`242°`**, `0.56 m` | **`72°`** (pulling) | `0° / 2°` |
| **Mid-whip** | `0.68` | `-8°` | `-28°` (`-20°`) | `+26°` | `10° / 18°` | `164°` (extending) | `212°`, `0.56 m` | `35°` (tucking) | `0° / 2°` |
| **Release (BR)** | **`0.7333`** | **`+4°`** | **`+2°` (`-2°`)** | **`+30°`** | **`12° / 26°`** | **`168°`** (braced) | **`180°`**, `0.56 m` | **`18°`** (tucked) | **`0° / 4°`** |
| **Early FT** | `0.84` | `+28°` | `+38°` (`+10°`) | `+22°` | `20° / 30°` | `142°` (absorb) | `105°`, `0.54 m` | `-22°` | `+4° / 10°` |
| **Deep FT** | `1.02` | `+44°` | `+52°` (`+8°`) | `+10°` | `22° / 24°` | `132°` | `42°`, `0.48 m` | `-40°` | `+6° / 12°` |
| **Decel step** | `1.28` | `+22°` | `+24°` (`+2°`) | `2°` | `14° / 10°` | `148°` | `15°`, `0.44 m` | `-15°` | `0° / 6°` |
| **Recover** | `1.60` | `+6°` | `+6°` (`0°`) | `0°` | `6° / 4°` | `162°` | `8°`, `0.46 m` | `+10°` | `0° / 4°` |

*Key improvements embedded above:*
- **Arm speed FFC→BR:** `242° → 180°` in `113 ms` = **`~550°/s` average / `~950°/s` peak** (with `62°` in `0.113 s` + `75°` in `0.107 s` immediately after BR), vs. flat `349°/s` previously.
- **No mid-air `shift` reversal:** Monotonic `shift = [0.00, 0.08, 0.14, 0.24, 0.34, 0.36, 0.38, 0.48, 0.62, 0.78, 0.88]`.
- **Foot rotation (`COPY_ROTATION`):** `foot_r` yaws to `-82°` at BFC (`0.33 s`), `foot_l` plants at `-12°` at FFC (`0.62 s`).
- **Veer off danger area:** `rx` steps to `-0.16 m` at `1.28 s` and `lx` to `-0.08 m` at `1.60 s`.

### 2. Revised Key-Pose Table — Spin Bowling (`Bowl_Spin`, 30 fps, release locked at `22/30 = 0.7333 s`)
One clean side-on spin clip (works for `finger-spin` and `wrist-spin`, with optional slight `bowlx` / wrist-cock offset for wrist-spin if split later): **no vertical bound**, shorter stride (`~1.12 m`), pronounced **front-foot pivot**, high wrist snap, upright recovery.

| Phase | Time (s) | Pelvis Yaw | Thorax Yaw (`sep`) | Lat. Lean (`+X` L) | Spine Pitch (Pelvis / Upper) | Front Knee Angle | Bowl Arm (`ψ`, `r`) | Front Arm (`ψ`) | Head Yaw / Pitch (World) |
| :--- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **Walk-in gather** | `0.00` | `-18°` | `-20°` (`-2°`) | `0°` | `6° / 4°` | `155°` | `410°`, `0.34 m` | `55°` | `0° / 4°` |
| **Step coil (no jump)** | `0.18` | `-58°` | `-64°` (`-6°`) | `-2°` | `4° / 0°` | `135°` | `365°`, `0.44 m` | `105°` | `0° / 2°` |
| **BFC (side-on)** | `0.36` | `-84°` | `-88°` (`-4°`) | `-6°` | `0° / -2°` | `140°` | `315°`, `0.53 m` | `138°` | `0° / 2°` |
| **FFC (plant)** | **`0.58`** | **`-35°`** | **`-68°` (`-33°`)** | **`+8°`** | `6° / 6°` | **`150°`** | **`245°`**, `0.54 m` | **`75°`** | `0° / 2°` |
| **Pivot & whip** | `0.66` | `-8°` | `-32°` (`-24°`) | `+16°` | `8° / 12°` | `154°` | `210°`, `0.55 m` | `38°` | `0° / 2°` |
| **Release (BR)** | **`0.7333`** | **`+18°`** | **`+10°` (`-8°`)** | **`+18°`** | **`10° / 14°`** | **`156°`** (pivoting) | **`174°`**, `0.55 m` | **`20°`** | **`0° / 4°`** |
| **Pivot follow-through** | `0.95` | `+52°` | `+62°` (`+10°`) | `+8°` | `14° / 14°` | `148°` | `68°`, `0.48 m` | `-28°` | `+4° / 6°` |
| **Balanced stop** | `1.30` | `+24°` | `+26°` (`+2°`) | `2°` | `8° / 6°` | `160°` | `20°`, `0.44 m` | `-8°` | `0° / 4°` |
| **Ready to field** | `1.60` | `0°` | `0°` (`0°`) | `0°` | `6° / 4°` | `165°` | `10°`, `0.45 m` | `+12°` | `0° / 4°` |

*Wrist action in `Bowl_Spin`:* `wrist` cocks to `-24°` at FFC (`0.58 s`) and snaps sharply through `0°` at BR (`0.7333 s`) to `+38°` at `0.82 s` with `+40°` forearm pronation/supination.

### 3. Keeping Engine Release Point & `RELEASE_BEHIND_FOOT` (`0.31 m`) Exact
1. **Preserve `RELEASE_BEHIND_FOOT = 0.31 m` ([bowling.ts:208](file:///C:/Users/vsair/OneDrive/Desktop/game/packages/cricket/bowling.ts#L208)):**
   - At frame `22` (`0.7333 s`) in **both** `Bowl_Fast` and `Bowl_Spin`, constrain `frontFootLocalZ - handBallLocalZ = 0.31 m` (for `shift = 0.38 m`, `lean_pelvis = 12°`, `lean_upper = 26°`, shoulder Z ≈ `0.52 m`, hand Z at `180°` ≈ `0.52 m` → set `foot_l.z = 0.83 m` at `0.7333 s`).
   - Because `calibrateBowler` ([stadium.ts:667-675](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts#L667-L675)) measures `handBall` at `0.7333 s` and shifts the root by `-bowlerOffset`, both the ball release position **and** `DeliveryPlan.frontFootZ` stay exact to within `<= 2 cm` across all bowler scales (`0.95–1.12`).
2. **Eliminate the 14.2 cm front-foot skate between FFC and Release:**
   - Moving FFC to `0.62 s` already cuts `bowlerApproach` root travel after FFC from `14.2 cm` → **`5.4 cm`** (`2.27 × (1 - 0.62/0.7333)²`).
   - Compensate `foot_l.z` in `Bowl_Fast` from `0.884 m` at `0.62 s` → `0.830 m` at `0.7333 s` (`-5.4 cm` in local space = **`0.0 cm` world slip**!). For `Bowl_Spin` (`actionDistance = 1.32–1.43 m`, FFC `0.58 s`), root travel is `5.8 cm` → compensate `foot_l.z` by `-5.8 cm` over `0.58 → 0.7333 s`.
3. **Select clip by `BowlerStyle` in `stadium.ts`:**
   - Pass `s.delivery?.bowler.style` (or `s.bowling?.bowler.style`) to `poseBowlerAt` and `calibrateBowler` so `pace` uses `Bowl` (`Bowl_Fast`) and `finger-spin` / `wrist-spin` use `Bowl_Spin` (re-running `calibrateBowler` when style changes).

### 4. Measurable Verification (`tools/bowlaction.mjs` & `tools/releaseprobe.mjs` Extensions)
Extend [bowlaction.mjs](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/bowlaction.mjs) and [releaseprobe.mjs](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/releaseprobe.mjs) to compute and assert skeleton kinematics directly from `window.__arena.bowler.rig`:

| Metric | How to Measure | Pass Threshold (Fast) | Pass Threshold (Spin) |
| :--- | :--- | :---: | :---: |
| **Law 21.3 elbow extension** | Measure `angle(upperarm_r, lowerarm_r, hand_r)` from upper-arm horizontal (`y_elbow >= y_shoulder` or `ψ = 270°`) to `0.7333 s`; compute `maxAngle - angleAtHorizontal` | **`<= 15°`** (target `<= 8°`) | **`<= 15°`** (target `<= 10°`) |
| **Release height** | `HandBall.getWorldPosition().y` at `0.7333 s` vs. `delivery.release.y` | **`\|err\| <= 3 cm`** (`1.10–1.20×` stature) | **`\|err\| <= 3 cm`** (`1.02–1.10×` stature) |
| **BFC hip-shoulder separation & counter-rotation** | `\|yaw(spine_03) - yaw(pelvis)\|` at BFC (`0.33 s`), and max negative shoulder yaw delta post-BFC | BFC sep **`<= 15°`**; counter-rot **`<= 20°`** | BFC sep **`<= 15°`**; counter-rot **`<= 20°`** |
| **FFC dynamic hip-shoulder separation** | `yaw(pelvis) - yaw(spine_03)` at FFC (`0.62 s` fast / `0.58 s` spin) | **`25°–45°`** (hips leading thorax) | **`20°–40°`** |
| **Front-knee angle at release** | `angle(thigh_l, calf_l, foot_l)` at `0.7333 s` | **`>= 155°`** (braced) | **`145°–165°`** |
| **Front-foot landing vs. crease** | `foot_l.z` at `0.7333 s` vs. `delivery.frontFootZ` | **`\|err\| <= 3 cm`** (legal balls behind crease) | **`\|err\| <= 3 cm`** |
| **Planted front-foot slip (FFC → BR)** | World XZ displacement of `foot_l` from FFC to `0.7333 s` | **`<= 2.0 cm`** | **`<= 2.0 cm`** |
| **Head yaw stability (BFC → BR)** | Max `\|worldYaw(Head)\|` from BFC to `0.7333 s` | **`<= 10°`** | **`<= 10°`** |

---

# Deliverable — Ranked Fix Lists

> **Cost / Account / Licence Flag:** **Zero paid assets, zero external accounts, and zero third-party downloads** are required for any fix below. All fixes are original TypeScript (`apps/web/src/`) and Blender Python (`tools/cricket/`) math running on our existing CC0 MakeHuman/MPFB rig and Colab CPU VM.

## Ranked Fix List — Batting Grip (Visual Gain / Effort)

| Rank | Fix | Files to Change | Key Numbers | Risk | Verification Command |
| :---: | :--- | :--- | :--- | :---: | :--- |
| **1** | **Fix hand orientation basis (~90° grip error) + full 3-axis `orientHand` + update `batQuatFromSockets`** | [rig.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/rig.ts), [poses.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts), [stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts), [anim_bat.py](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bat.py) | Top V `30°`, Bottom V `18°` from spine toward outside edge; palm opposition `162°` | Medium — must update `batQuatFromSockets` & `_place_preview_bat` in lockstep or clipped bat rotates 90° | `node tools/gripcheck.mjs` + `node tools/ikprobe.mjs` + `npm run test` |
| **2** | **Close hand-to-hand gap & raise grip up the handle + call `seatBottomHand` in `poseBatterBody`** | [poses.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts), [stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts), [anim_bat.py](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bat.py) | `HANDLE_GAP: 0.13/0.15 → 0.090 m`; `attachBat` offset `0.06 → 0.105 m` | Low — check `ikprobe.mjs` pull reach stays `0.0 cm` | `node tools/gripcheck.mjs` + `node tools/ikprobe.mjs` |
| **3** | **Add `thumb_01` CMC opposition + graduated finger curl + soft bottom hand on `defend`** | [rig.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/rig.ts), [poses.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts), [anim_bat.py](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bat.py) | `thumb_01` `37°` opp + `17°` abd; MCP `54°–70°`, PIP `74°–87°`, DIP `49°–60°`; bottom ring/pinky `0.65×` on `defend` | Low — verify glove finger rolls don't self-intersect in close-up | `node tools/gripcheck.mjs` + `node tools/batterlook.mjs` |
| **4** | **Forearm axial twist distribution (55/45) + asymmetric batting elbow poles** | [rig.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/rig.ts), [poses.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts) | `55%` axial roll on `lowerarm`, `45%` on `hand`; front elbow pole `(+0.35h, +0.25, +0.75)` | Low — clamp forearm twist to `±80°` | `node tools/ikprobe.mjs` + `node tools/shotstrip.mjs` |
| **5** | **Orthodox stance face angle & 2nd-slip backlift with wrist cock** | [poses.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts), [anim_bat.py](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bat.py) | Backlift `15°–25°` toward 2nd slip, wrist cock `28°`, face open `20°–30°` | Low — keep `Shot_*` contact frame `0.42 s` exact | `node tools/shotstrip.mjs` + `vitest run tests/assets.test.ts` |
| **6** | **Extend `tools/gripcheck.mjs` with automated biomechanical grip assertions** | [gripcheck.mjs](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/gripcheck.mjs) | 6 pass gates (radial `<=2.5 cm`, gap `8–10 cm`, palm opp `140–180°`, V `15–45°`/`5–35°`, thumb `>=35°`) | Very Low | `node tools/gripcheck.mjs` |

## Ranked Fix List — Bowling Action (Visual Gain / Effort)

| Rank | Fix | Files to Change | Key Numbers | Risk | Verification Command |
| :---: | :--- | :--- | :--- | :---: | :--- |
| **1** | **Rebuild `Bowl` (`Bowl_Fast`) with real kinetic chain: 113 ms FFC→BR, 36° hip-shoulder lag, 30° lateral flexion, upper-trunk flexion, foot `COPY_ROTATION`, no mid-air shift reversal** | [anim_bowl.py](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bowl.py) | FFC `0.62 s`, BR `0.7333 s`; FFC sep `36°`; lat lean `30°`; front knee `168°`; `foot_l.z - hand.z = 0.31 m`; `-5.4 cm` slip comp | Medium — rebuilds `bowler.glb` on Colab; must preserve release frame `0.7333 s` and `RELEASE_BEHIND_FOOT` | `node tools/bowlaction.mjs fast2` + `node tools/releaseprobe.mjs` + `vitest run tests/assets.test.ts` |
| **2** | **Author dedicated `Bowl_Spin` clip & wire `BowlerStyle` selection in `stadium.ts`** | [anim_bowl.py](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bowl.py), [stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts), `tests/assets.test.ts` | No bound (`CoM lift <= 3 cm`), FFC `0.58 s`, front-foot pivot `+52°`, wrist snap `-24°→+38°`, release height `1.88–1.95 m` | Medium — updates `bowler.glb` clip count (`3 → 4`) and `ASSET_MANIFEST.md` | `node tools/bowlaction.mjs spin1` + `node tools/releaseprobe.mjs` + `vitest run tests/assets.test.ts` |
| **3** | **Add clavicle elevation/depression, `neck_01` + locked head (`< 8°` drift), and `ball_l`/`ball_r` toe flex** | [anim_bowl.py](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/cricket/anim_bowl.py) | `clavicle_r` `+18°` at BR; `clavicle_l` `-10°` at FFC; Head world yaw `<= 8°` BFC→BR | Low — re-verify `calibrateBowler` scale stays in `[0.95, 1.12]` | `node tools/bowlaction.mjs` + `node tools/releaseprobe.mjs` |
| **4** | **Add inertialization blend across `RunUp → Bowl` and `Bowl → Field_*` transitions** | [rig.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/rig.ts), [stadium.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/stadium.ts) | Critically damped spring `halfLife = 0.12 s` (bypassed in `calibrateBowler` and `debug`) | Low — eliminates 1-frame snap between run-up and gather | `npm run test` + visual playback check |
| **5** | **Fix procedural fallback `poseBowler` (straight arm `r=0.55`, hip-shoulder lag, lateral lean)** | [poses.ts](file:///C:/Users/vsair/OneDrive/Desktop/game/apps/web/src/poses.ts) | `r: 0.49 → 0.55 m`; add `hipTurn` & `sideLean`; FFC `0.62 s` | Low — keeps `?bowlclip=0` consistent with clip | `node tools/bowlaction.mjs proc` (`?bowlclip=0`) |
| **6** | **Extend `bowlaction.mjs` / `releaseprobe.mjs` with Law 21.3 & kinematic pass gates** | [bowlaction.mjs](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/bowlaction.mjs), [releaseprobe.mjs](file:///C:/Users/vsair/OneDrive/Desktop/game/tools/releaseprobe.mjs) | Elbow ext `<= 15°`, FFC sep `25–45°`, front knee `>= 155°`, slip `<= 2 cm`, crease err `<= 3 cm` | Very Low | `node tools/bowlaction.mjs` + `node tools/releaseprobe.mjs 3` |

## Human-Eye & Live-Camera Acceptance Gates (Cannot Be Automated)
Per repository engineering contract, automated probes (`gripcheck.mjs`, `ikprobe.mjs`, `bowlaction.mjs`, `releaseprobe.mjs`) verify geometry and legality, **not** perceived realism. A human must inspect:
1. **Close-up grip inspection (`tools/batterlook.mjs` & in-game `close` camera):** Confirm both gloves wrap cleanly with no mesh interpenetration, thumbs visibly form the "V"s along splice/outside edge, and wrist skin/cuffs don't pinch during pull/cover-drive extremes.
2. **Live-camera batting validation:** Confirm in real webcam play that `poseBatterLive` and `poseBatterBody` (including `seatBottomHand` and asymmetric elbow poles) track real swings without lagging or twisting the bat unnaturally.
3. **Full-speed broadcast & side-on bowling playback (both fast and spin):** Confirm the 113 ms FFC→BR whip reads as explosive rather than snappy/jittery at 60 fps, the `RunUp → Bowl` transition flows smoothly without a hitch, the spinner's pivot looks clearly distinct from pace, and the follow-through feels weighted.
