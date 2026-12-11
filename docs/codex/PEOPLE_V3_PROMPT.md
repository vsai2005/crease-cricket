# Codex task: Graphics V3 "People" — quality-first MakeHuman players (scripts only)

Repo `C:\Users\vsair\OneDrive\Desktop\game`, branch `feature/graphics-v3`. You write Blender (bpy) scripts and one
Colab job. You do NOT run Blender, Colab, git commits or the full test suite. Claude (lead) reviews your diff, runs the
job on a Colab VM and verifies in the game.

The player asked for a massive visual upgrade with "best quality, no need to optimize". Budgets in
`tests/assets.test.ts` were already raised (character 80k triangles, batter 120k, 20 materials, textures up to 4096).

## Read first
- `tools/cricket/human_batter.py` (MakeHuman/MPFB fitting onto the game skeleton; `build_scene`, `_fix_alpha`,
  `_decimate`, `_cap_textures`, `ASSETS`, `TRI_TARGETS`, `TEXTURE_LIMIT`)
- `tools/cricket/human_players.py` (bowler / fielder / umpire roles, `_cap`, `_hat`, `_build_role`)
- `tools/colab/job_human_g4a.py` (MPFB + CC0 MakeHuman system assets install on the VM), `tools/colab/job_all.py`,
  `tools/colab/animation_job.py`, `tools/colab/job_bowler_v2.py`, `job_batter_grip.py`, `job_fieldclips.py`,
  `job_umpclips.py`, `tools/cricket/build_all.py`
- `tests/assets.test.ts` (`EXPECTED_CHARACTER_CLIPS`, required rig nodes, material names, height 1.80 m)

## Changes
1. **Detail (no aggressive decimation).**
   - `human_batter.py`: `TEXTURE_LIMIT` 1024 -> 2048. Batter `TRI_TARGETS` high enough that the MakeHuman clothes,
     shoes and eyes are kept essentially at source resolution (e.g. clothes 40000, shoes 8000, eyes 4000).
   - `human_players.py`: `TRI_TARGETS` raised so a bowler / fielder / umpire lands at about 45-70k triangles in total
     (stay under 80k): body not decimated, clothes ~25000, shoes ~6000, eyes ~3000, hair ~15000.
2. **Hair for bowler, fielders and umpires (they are bald today).**
   - Add an MPFB hair proxy from the CC0 MakeHuman system assets for those roles (the batter wears a helmet: leave
     the batter without hair). Short men's cricket haircut. The exact asset names on the VM are unknown: pick the
     FIRST that exists from a candidate list (e.g. `short02/short02.mhclo`, `short04/short04.mhclo`,
     `short01/short01.mhclo`, `short03/short03.mhclo`), searching MPFB's data `hair/` folder; print which one was used.
     Load it the same way `_make_human` loads eyebrows / eyelashes (follow MPFB's service API already used there).
   - The hair goes through the same fitting as every other part (shape keys collapsed, posed to the game rest pose,
     displaced by the joint offsets, rebound to the game armature).
   - Hair material: alpha CUTOUT (glTF alphaMode MASK) via `_fix_alpha(..., cutout=True)`; never BLEND. Name it
     `<Prefix>_Hair`. Darken it to a natural dark brown / black if the texture is very light.
   - A fielder wears the cap over the hair: the cap must still sit on the skull (cap fitted from the head vertices as
     now; if hair pokes through the cap, delete hair faces whose centre lies inside the cap's volume).
3. **Umpire hat redesign** (`_hat`): today a straight-sided cylinder reads as a top hat / chef's hat.
   - Low rounded crown: a dome (sphere section) rising only ~6-7 cm above the top of the skull, slightly pinched.
   - Wide soft brim ~7 cm, drooping ~1.5 cm at the edge (curved down), some thickness (not a paper disk).
   - A thin dark hat band at the base of the crown as a second material `Umpire_HatBand`.
   - Bound rigidly to the head as now.
4. **Skin and kit detail:** keep MPFB's normal / roughness maps where the skin and clothes provide them (do not drop
   them in `_cream_texture`; it rewrites only the base colour image). If MPFB clothes have no normal map, that's fine.
5. **One Colab job `tools/colab/job_people_v3.py`** (runs ON the VM like the other jobs) that does the whole people
   chain in order and fails loudly at any step:
   1. Ensure MPFB + system assets (reuse the install part of `job_human_g4a.py`; do not duplicate it if you can import
      or `runpy` it without triggering its rebuild part — refactor `job_human_g4a.py` into a guard function if needed,
      keeping its current behaviour when run as a script).
   2. `build_all.run_all(['characters','rig','animations','equipment','human_batter','human_players','lod'])`.
   3. Bake the clips onto the new meshes: batter (`anim_bat`, expected clips as in `job_batter_grip.py`), bowler
      (`anim_bowl`: RunUp, Bowl, Bowl_Spin), fielder (`anim_field`), umpire (`anim_umpire`). Check each module's
      `build()` signature and what it reads / writes. The expected clip names for every GLB must equal
      `EXPECTED_CHARACTER_CLIPS` in `tests/assets.test.ts` (read them from there or mirror them, and assert).
   4. KTX2-compress batter, bowler, fielder, fielder_lod, umpire like `job_all.py` (uastc for normal / ORM, etc1s for
      base colour), plus copy equipment.glb. Write `/content/out/files.txt` with the output names, and a
      `/content/out/people_v3_report.json` with per-GLB triangles, materials, clip names and the hair asset used.
   5. Optional but wanted: 3 Cycles preview renders (front, 3/4, face close-up) of bowler, fielder and umpire into
      `/content/out/prev_people/*.png`, listed in files.txt.

## Invariants (must not break)
- Game skeleton and bone names unchanged; `Socket_*` nodes kept; `Root_Motion` kept.
- Material names the game and tests use: `Batter_*` (KitWhite, Trousers, Shoes, Gloves, Pads, Helmet), `Bowler_*`
  (KitWhite, Trousers, Shoes), `Fielder_*` (TeamKit, Trousers, Shoes, Cap), `Umpire_*`. New materials are additions.
- Every mesh part has an identity transform (`apps/web/src/stadium.ts` mergeSkinned binds with the first mesh's bind
  matrix). Character height 1.80 m +/- 5 cm.
- No BLEND materials. No paid / non-CC0 assets. No network except what job_human_g4a already downloads.
- Do not touch `apps/web` or the animation key poses.

## Check before you finish
- `python -m py_compile` on every changed / new .py file.
- `npx vitest run tests/assets.test.ts` must still pass with the current (old) GLBs.
- Report: files changed, the hair candidate list, the TRI_TARGETS chosen and why, anything you were unsure about.
