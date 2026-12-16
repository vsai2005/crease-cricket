"""Assemble labelled comparisons from captures without retouching the game frames."""
from pathlib import Path
from PIL import Image, ImageOps, ImageDraw

base = Path("test-results/hq/pass2")
out = Path("docs/hq")
out.mkdir(exist_ok=True)


def sheet(name, paths, labels, size):
    width, height = size
    canvas = Image.new("RGB", (len(paths)*width, height+32), "#111b24")
    draw = ImageDraw.Draw(canvas)
    for i, (path, label) in enumerate(zip(paths, labels, strict=True)):
        with Image.open(base / path) as source:
            frame = ImageOps.contain(source.convert("RGB"), size, Image.Resampling.LANCZOS)
        canvas.paste(frame, (i*width+(width-frame.width)//2, 32+(height-frame.height)//2))
        draw.text((i*width+12, 8), label, fill="white")
    canvas.save(out / (name+".jpg"), quality=93, optimize=True)


for subject, angle in (("bat", 0), ("ball", 45), ("white", 45), ("keeper", 0),
                       ("batter", 0), ("umpire", 0), ("bowler", 0)):
    sheet(subject, [f"{state}/{subject}-{angle}.png" for state in ("before", "after")],
          ["BEFORE", "AFTER"], (640, 640))
for name, filename, size in [
    ("game", "game.png", (880, 495)),
    ("slip", "after-slip-crouch-behind-bowler.png", (640, 480)),
    ("drive", "after-contact-side-on.png", (640, 480)),
    ("delivery", "after-bowler-release-side-on.png", (640, 480)),
    ("stance", "pass2-STATE-bowlerEnd.png", (800, 450)),
]:
    sheet(name, [state+"/"+filename.replace("STATE", state) for state in ("before", "after")],
          ["BEFORE", "AFTER"], size)
sheet("ground", ["after/crease.png", "after/rope.png"], ["LANDING AREA", "BOUNDARY"], (800, 450))
for role in ("bat", "ball", "white", "batter", "fielder", "bowler", "umpire", "ground"):
    views = ["front", "side", "three-quarter", "back"]
    sheet("studio-"+role, [f"proofs/{role}-{view}.png" for view in views],
          [view.upper() for view in views], (360, 360))
