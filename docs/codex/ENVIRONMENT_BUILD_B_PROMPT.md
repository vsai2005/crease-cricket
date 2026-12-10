# Codex task: Environment rebuild B — stadium shell, pavilion, sight screens, ad boards, baked lighting (Phase 3)
# and crowd impostors + floodlights (Phase 4)

Repo `C:\Users\vsair\OneDrive\Desktop\game`, current branch. Same rules as Environment A (AGENTS.md; no commits,
no npm installs, no Blender/Colab/network — write scripts + a Colab job; Claude runs them). Environment A
(lighting, ground, pitch) is already built and installed; do not undo it. 8 GB laptop: run only the named tests.

Plan source: `docs/research/ENVIRONMENT_RESEARCH.md` Phase 3 and Phase 4 (verify claims in the code first).

## Invariants
Same as Environment A (gameplay, ball readability, assets.test contracts, camera-play performance). Stadium
<= 120k tris, <= 24 Stadium* materials, <= 12 MB. Draw calls must not rise in camera play.

## Phase 3 — stadium shell (Blender on Colab)
1. Stands: smoother oval (16 -> 32 sectors within budget), textured warm precast concrete (CC0 ambientCG) instead of
   flat navy, seat rows that read as rows (texture/bump), glass balustrades on upper tiers, vomitories,
   hospitality/media glazing; roof soffit warm grey with steel purlins (keep the existing trusses).
2. Pavilion: integrate it into the bowl (no floating box / roof clash): verandas, mullions, balustrades, eaves,
   readable clock face.
3. Sight screens at BOTH ends: matte off-white panelled (no slats -> no moire behind the bowler's arm). Check that
   the ball stays readable against it (ballshot).
4. Ad boards: original CREASE-themed LED strip texture (no real brands), subtle emissive.
5. Lighting bake: replace vertex-colour AO with a UV2 lightmap (Cycles on Colab; day, plus night if cheap) for the
   static stadium; make sure stadium.ts merging keeps the uv1/uv2 attribute and applies `lightMap`.
6. `tools/colab/job_env_b.py` (like job_env_a.py) + metrics json.

## Phase 4 — crowd + floodlights
1. Crowd impostors: render ~16 MakeHuman spectator variants (seated, standing, clapping) on Colab into a KTX2 atlas
   (+ tint mask); an InstancedMesh of camera-facing quads (alphaTest, not blended), counts per tier
   (Performance ~4k, Balanced ~8k, Ultra ~12k), placed from the stand tiers, never inside the pavilion or sight-screen
   sectors; a cheap vertex-shader idle bob and a cheer on four / six / wicket. Replace the 3D pawn crowd (saves ~320k
   tris in Balanced). Keep the old crowd behind `?crowd=3d` for comparison only if trivial.
2. Floodlights: day = no glow sticker; night = lamp emissive + soft layered glow + 4 faint light-cone meshes (1 draw
   call). Keep tower/lamp positions in sync with stadium.py.

## Tests / checks
`npx tsc --noEmit`; `npx vitest run tests/assets.test.ts` + tests you add (crowd placement never inside excluded
sectors, tier counts, cheer trigger from events); `python -m py_compile` on scripts.

## Final report
Changed files; Colab commands; budgets before/after (tris, draw calls, MB); what Claude must check in the browser
and what needs a human eye.
