"""Colab VM job for the bowler animation clips and previews."""
import sys

sys.path.insert(0, "/content/game/tools/colab")
from animation_job import build_character_clip

build_character_clip('bowler', 'anim_bowl', ['RunUp', 'Bowl', 'Bowl_Spin'])
