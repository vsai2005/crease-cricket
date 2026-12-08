# Asset provenance audit (handoff)

Scope: compare `assets/manifest.json` with files present in the worktree. No manifest field was changed, because no value could be newly verified without a shell. No download or paid generation was done. No external candidate is accepted.

## Verified by file presence and reading
- Every `public/` path in the manifest exists: 4 GLBs (`stadium`, `athlete`, `equipment`, `quaternius_base`), 5 fonts (`font_0` to `font_4.woff2`), `models/pose_landmarker_lite.task`, and the 6 `public/wasm` files plus `public/wasm/LICENSE`.
- License texts exist: `assets/licenses/cc0-1.0.txt`, `barlowcondensed-OFL.txt`, `inter-OFL.txt`.
- `assets/optimized/quaternius_base.glb` exists (manifest `local_copies`).
- `assets/processing/quaternius-validation.json` matches the `quaternius_base` statistics (70 nodes, 3 meshes, 14318 triangles, 65 joints, 7 images, no external files, 1024 px max texture).

## Not verified (missing evidence)
- SHA-256 and byte counts for all entries were not recomputed (no shell access). The controller `foundation` run and `tools/validate_assets.py` should check them.
- `assets/originals/` is absent from this worktree (Quaternius sources, Innerscene GLB, `.blend` files). Their hashes and sizes are unchecked.
- `innerscene-cricket-kit` claims CC0-1.0 with only a source URL as evidence. There is no saved license page. A reviewer needs to confirm the rights. It is a source reference only, not used at runtime.
- `public/wasm/LICENSE` was not opened, so Apache-2.0 for the MediaPipe entries is unconfirmed here.
- Font entries use the Google Fonts CSS endpoint as `source_url`, and `format` says TrueType while the files are named `.woff2`. This is a possible mismatch and was left unchanged.
