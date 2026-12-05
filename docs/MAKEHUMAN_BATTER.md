# MakeHuman batter (CC0)

The batter in `public/assets/batter.glb` is built by `tools/cricket/human_batter.py` (Blender headless build step,
run after `characters`, `rig` and `animations`). It is not stored here: the inputs live in the local Blender install.

- **Body, face, eyes, eyebrows, eyelashes, clothing (male_casualsuit01) and shoes (shoes05), skin (young_asian_male),
  body proxy (male_generic):** MakeHuman system assets pack,
  https://static.makehumancommunity.org/assets/assetpacks/makehuman_system_assets.html
  (`makehuman_system_assets_cc0.zip`, 267 MB, every asset listed as **CC0**, author `makehuman_system`;
  downloaded 2026-12-05).
- **Generator:** MPFB 2.0.18 (Blender extension `mpfb`, extensions.blender.org; MakeHuman plugin for Blender).
  MakeHuman's base mesh and targets are CC0 when used through the default assets.
- **Rig:** the game's existing batter skeleton (Quaternius Universal Base Characters, CC0, see assets/originals/quaternius/SOURCE.md, local), so the
  runtime rig, sockets and clips are unchanged. The MakeHuman body is posed into that skeleton's rest pose, fitted to
  its joints and skinned with MPFB's own game_engine weights.
- **Changes:** clothing recoloured to cricket cream (shirt / trousers split into two materials); skin tinted slightly
  warmer; gloves made from the hand surface; procedural helmet (shell, peak, ear guards, grille); the project's
  equipment pads bound to the shins; opaque / alpha-cut materials for the browser; clothing and shoes decimated.
- **Likeness:** a generic young adult male built from MakeHuman macro sliders (no real person).

To rebuild: install the `mpfb` extension in Blender 5.3, extract the system assets zip into
`%APPDATA%/Blender Foundation/Blender/5.3/extensions/.user/blender_org/mpfb/data`, then run
`blender --background --factory-startup --python-expr "import sys; sys.path[:0]=['<repo>/tools/cricket','<repo>']; import build_all; build_all.run_all(['human_batter'])"`.
Debug renders: set `CREASE_PREVIEW=<dir>`.
