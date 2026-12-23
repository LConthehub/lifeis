"""Makes the font files the message cards are drawn with, from the fonts already in this repo.

    python3 frontend/scripts/make-card-fonts.py      (needs: pip install fonttools brotli)

The iPhone's Messages extension can't use the pages' fonts (.woff2, some of them variable), so each one becomes a plain
.ttf in frontend/ios/App/Messages/Fonts, named "LifeIsCard-<file>" inside so it can't be mixed up with another copy.
The picture drawn in the pages (src/cardPicture.js) needs one extra: Fraunces with its Soft setting on, which a canvas
can't ask for. Run it again only when a theme's fonts change. Which theme uses which is in scripts/themes.mjs.
"""
from pathlib import Path
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

FRONT = Path(__file__).resolve().parent.parent
OUT = FRONT / "ios/App/Messages/Fonts"
SRC = FRONT / "src/fonts"
PUB = FRONT / "public/fonts"

# name of the finished file: (where it comes from, the settings to fix for a variable font)
FONTS = {
    "fraunces-600": (PUB / "fraunces-soft.woff2", {"wght": 600, "SOFT": 100}),
    "nunito-600": (PUB / "nunito.woff2", {"wght": 600}),
    "nunito-800": (PUB / "nunito.woff2", {"wght": 800}),
    **{name: (SRC / f"{name}.woff2", None) for name in (
        "inter-500", "inter-800", "space-mono-700", "space-grotesk-500", "space-grotesk-700", "lexend-800",
        "atkinson-400", "atkinson-700", "vt323-400", "plex-mono-500", "plex-mono-700", "fredoka-700")},
    "my-print-bold": (SRC / "my-print-bold.ttf", None),
}

OUT.mkdir(parents=True, exist_ok=True)
for name, (source, settings) in FONTS.items():
    font = TTFont(source, recalcTimestamp=False)
    if settings:
        font = instantiateVariableFont(font, settings)
    called = f"LifeIsCard-{name}"
    table = font["name"]
    for number, words in ((1, called), (2, "Regular"), (3, called), (4, called), (6, called)):
        table.removeNames(nameID=number)
        table.setName(words, number, 3, 1, 0x409)
        table.setName(words, number, 1, 0, 0)
    for number in (16, 17, 21, 22, 25):
        table.removeNames(nameID=number)
    font.flavor = None
    font.save(OUT / f"{name}.ttf")
    if name == "fraunces-600":
        font.flavor = "woff2"
        font.save(SRC / "fraunces-card-600.woff2")
    print(f"{name}: {(OUT / f'{name}.ttf').stat().st_size // 1024} KB")
