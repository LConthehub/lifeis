"""
Makes the iPhone app icon and launch (splash) pictures from the owner's one mushroom file.

Run again whenever the mushroom is redrawn (from the frontend folder, needs Python with Pillow):

    python scripts/make-ios-art.py

It only resizes and places public/art/mushroom.png on the flat cream the Android icon uses (#F1E5C8).
It draws nothing. Outputs, in ios/App/App/Assets.xcassets:
  AppIcon.appiconset/AppIcon-512@2x.png   1024 x 1024, no transparency (Apple requires that)
  Splash.imageset/splash-2732x2732*.png   2732 x 2732, the same picture for 1x, 2x and 3x

The Android heart is not drawn here: it exists only inside the finished Android icon, not as a file of its own.
"""
from pathlib import Path
from PIL import Image

HERE = Path(__file__).resolve().parent.parent
SOURCE = HERE / "public" / "art" / "mushroom.png"
ASSETS = HERE / "ios" / "App" / "App" / "Assets.xcassets"
CREAM = (0xF1, 0xE5, 0xC8)


def place(size, height_share):
    art = Image.open(SOURCE).convert("RGBA")
    h = round(size * height_share)
    w = round(art.width * h / art.height)
    art = art.resize((w, h), Image.LANCZOS)
    canvas = Image.new("RGB", (size, size), CREAM)
    canvas.paste(art, ((size - w) // 2, (size - h) // 2), art)
    return canvas


icon = place(1024, 0.62)
icon.save(ASSETS / "AppIcon.appiconset" / "AppIcon-512@2x.png")

splash = place(2732, 0.24)
for name in ("splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"):
    splash.save(ASSETS / "Splash.imageset" / name)

print("Made the icon and the launch picture from", SOURCE.name)
