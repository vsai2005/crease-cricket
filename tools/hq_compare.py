"""Make paired evidence sheets from real browser frames. Run after tools/hqshots.mjs and gfxshot.mjs."""
from pathlib import Path
from PIL import Image, ImageOps, ImageDraw

base = Path("test-results/hq")
out = Path("docs/hq")
out.mkdir(exist_ok=True)
for subject, phase, angle in (("bat", 2, 0), ("ball", 2, 45), ("keeper", 7, 0), ("batter", 7, 90),
                              ("umpire", 7, 0), ("bowler", 7, 0), ("slip", 7, 0), ("game", 6, None)):
    name = f"{subject}-{angle}.png" if angle is not None else "game.png"
    frames = []
    for folder in ("1", str(phase)):
        with Image.open(base / folder / name) as im:
            frames.append(im.convert("RGB"))
    size = (800,450) if angle is None else (560,560)
    sheet = Image.new("RGB", (2*size[0],size[1]+32), "#111b24")
    draw = ImageDraw.Draw(sheet)
    for i, frame in enumerate(frames):
        sheet.paste(ImageOps.contain(frame,size), (i*size[0],32))
        draw.text((i*size[0]+12,8), ("BEFORE", "AFTER")[i], fill="white")
    sheet.save(out / (subject + ".jpg"), quality=91, optimize=True)
