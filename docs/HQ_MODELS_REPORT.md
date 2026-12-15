# HQ models review

## 1. Audit

The fixed stance has a 39.6 cm foot span. At 0.18 the straight drive reaches its measured backlift. The 0.42 contact frame stretches the base to 120.7 cm. The pads read as a single bright shell, the gloves merge into the sleeves and the keeper has exposed fingers. The same face, hair and suit recur across the field. The skin has diffuse detail but lacks pore relief. Shirt folds survive close inspection better than the cuffs and waist. The bowler has no distinct wrist trim. The umpire needs role-specific details beyond the hat. Willow is flat tan and the live seam is an oversized smooth hoop. The baked outfield pattern dominates the subtle surface detail.

| Installed asset | Bytes | Triangles | Texture inventory |
|---|---:|---:|---|
| Batter | 4,322,520 | 49,652 | 3 × 2048, 2 × 1024, 2 × 512 |
| Bowler | 4,275,964 | 41,408 | as batter plus 2048 hair |
| Fielder and keeper | 4,555,680 | 39,822 | as bowler |
| Fielder LOD | 3,628,128 | 14,995 | as bowler |
| Umpire | 4,429,980 | 44,672 | as bowler |
| Equipment | 313,908 | 8,998 | none. Bat 1,322 and ball 2,236 |
| Stadium | 18,639,456 | 307,443 | up to 4096 |

The counts describe unique GLB meshes. See [full inventory](../test-results/hq/1/audit.json) and [joint measurements](../test-results/hq/1/before-angles.json). Performance baseline at 1280 × 720 was 205 calls, 997,274 triangles and 33.3 ms median at 0.7 scale. Ultra broadcast still recorded 257 calls.

![Baseline](../test-results/hq/1/contact.jpg)
