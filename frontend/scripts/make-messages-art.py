"""
Makes the Messages app's icon set (the iMessage App Icon) from the owner's one mushroom file.

Run again whenever the mushroom is redrawn (from the frontend folder, needs Python with Pillow):

    python scripts/make-messages-art.py

Like make-ios-art.py it only resizes and places public/art/mushroom.png on the flat cream the Android icon uses
(#F1E5C8). It draws nothing. The pictures are not square (Messages icons are 4:3), have no transparency, and go in
ios/App/Messages/Assets.xcassets/iMessage App Icon.stickersiconset together with their Contents.json.
"""
import json
from pathlib import Path
from PIL import Image

HERE = Path(__file__).resolve().parent.parent
SOURCE = HERE / "public" / "art" / "mushroom.png"
SET = HERE / "ios" / "App" / "Messages" / "Assets.xcassets" / "iMessage App Icon.stickersiconset"
CREAM = (0xF1, 0xE5, 0xC8)

# (idiom, platform or None, points wide, points high, scale)
ENTRIES = [
    ("iphone", None, 29, 29, 2), ("iphone", None, 29, 29, 3),
    ("iphone", None, 60, 45, 2), ("iphone", None, 60, 45, 3),
    ("ipad", None, 67, 50, 2), ("ipad", None, 74, 55, 2), ("ipad", None, 29, 29, 2),
    ("universal", "ios", 27, 20, 2), ("universal", "ios", 27, 20, 3),
    ("universal", "ios", 32, 24, 2), ("universal", "ios", 32, 24, 3),
    ("ios-marketing", "ios", 1024, 768, 1),
    ("ios-marketing", None, 1024, 1024, 1),
]


def place(width, height, height_share=0.7):
    art = Image.open(SOURCE).convert("RGBA")
    h = round(min(width, height) * height_share)
    w = round(art.width * h / art.height)
    art = art.resize((w, h), Image.LANCZOS)
    canvas = Image.new("RGB", (width, height), CREAM)
    canvas.paste(art, ((width - w) // 2, (height - h) // 2), art)
    return canvas


SET.mkdir(parents=True, exist_ok=True)
for old in SET.glob("*.png"):
    old.unlink()
images = []
for idiom, platform, pw, ph, scale in ENTRIES:
    name = f"messages-{idiom}-{pw}x{ph}@{scale}x.png"
    place(pw * scale, ph * scale).save(SET / name)
    entry = {"filename": name, "idiom": idiom, "scale": f"{scale}x", "size": f"{pw}x{ph}"}
    if platform:
        entry["platform"] = platform
    images.append(entry)
(SET / "Contents.json").write_text(json.dumps({"images": images, "info": {"author": "xcode", "version": 1}}, indent=2) + "\n", encoding="utf-8")
(SET.parent / "Contents.json").write_text(json.dumps({"info": {"author": "xcode", "version": 1}}, indent=2) + "\n", encoding="utf-8")
print("Made", len(images), "Messages icons from", SOURCE.name)
