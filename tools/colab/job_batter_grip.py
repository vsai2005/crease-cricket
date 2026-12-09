"""Colab VM job for the batter animation clips and previews."""
import sys

sys.path[:0] = ["/content/game/tools/colab", "/content/game/tools/cricket"]
from animation_job import build_character_clip

expected = ['Stance', 'Shot_straight', 'Shot_cover', 'Shot_pull', 'Shot_sweep', 'Shot_defend', 'Shot_loft']
try:
    from anim_bat import CLIPS
except ImportError as error:
    raise SystemExit(f"Batter baker could not be loaded. Upload the matching tools/cricket sources. ({error})") from None
if sorted(CLIPS) != sorted(expected):
    raise SystemExit(f"Batter baker declares unexpected clips: {list(CLIPS)}")

build_character_clip('batter', 'anim_bat', expected)
