#!/bin/sh
# Graphics V2 step 2 (runs ON the Colab VM in /content): assemble the UBC players, then KTX2 the new textures
# (normal / roughness UASTC, colour ETC1S; existing KTX2 kit maps are skipped) and apply lossless meshopt.
# Inputs: /content/stage/{roles,ubc}, /content/ubc_players.mjs, /content/ubc_finish.mjs. Output: /content/out.
set -e
cd /content
GT=/content/node_modules/.bin/gltf-transform
rm -rf out_raw out && mkdir out
node ubc_players.mjs stage out_raw
for f in out_raw/*.glb; do
  n=$(basename "$f")
  $GT uastc "$f" "t1_$n" --slots "{normalTexture,occlusionTexture,metallicRoughnessTexture}" --level 2 --zstd 18 > /dev/null
  $GT etc1s "t1_$n" "t2_$n" --slots "{baseColorTexture,emissiveTexture}" --quality 160 > /dev/null
  node ubc_finish.mjs "t2_$n" "out/$n"
  echo "$n $(stat -c %s "$f") -> $(stat -c %s "out/$n")"
done
cp out_raw/ubc_report.json out/
