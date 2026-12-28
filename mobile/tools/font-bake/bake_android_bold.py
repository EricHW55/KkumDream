"""Bake the iOS bold of NanumDaHaengCe with the algorithm Android uses.

NanumDaHaengCe ships only a Regular face. For weight 600 and up Android thickens
it with FreeType's FT_Outline_Embolden, always by the same amount, so 600-900 look
identical there. iOS does not, so this applies the same call to every glyph and
saves the result as a font for iOS.

    python -m pip install fonttools freetype-py
    python tools/font-bake/bake_android_bold.py
"""
import ctypes
import os

import freetype as ft
from fontTools.ttLib import TTFont
from fontTools.ttLib.tables import ttProgram
from fontTools.ttLib.tables._g_l_y_f import Glyph, GlyphCoordinates

MOBILE = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
SRC = os.path.join(MOBILE, "src", "assets", "fonts", "NanumDaHaengCe.ttf")
# Outside src/assets, because Gradle packs that whole folder into the Android app.
OUT = os.path.join(MOBILE, "ios", "KkumdreamMobile", "Fonts", "NanumDaHaengCeBold.ttf")
NAME = "NanumDaHaengCeBold"
# Font units (em = 1000), measured against the bold that Android 15 draws.
STRENGTH = 30

# The Regular's vertical metrics stay, as they do under Android's own bold.
font = TTFont(SRC, recalcBBoxes=False)
face = ft.Face(SRC)
glyf, hmtx = font["glyf"], font["hmtx"]
for index, name in enumerate(font.getGlyphOrder()):
    if glyf[name].numberOfContours == 0:
        continue
    face.load_glyph(index, ft.FT_LOAD_NO_SCALE | ft.FT_LOAD_NO_BITMAP)
    outline = face._FT_Face.contents.glyph.contents.outline
    if ft.FT_Outline_Embolden(ctypes.byref(outline), STRENGTH):
        raise RuntimeError("could not thicken " + name)
    points = range(outline.n_points)
    glyph = Glyph()
    glyph.numberOfContours = outline.n_contours
    glyph.endPtsOfContours = [outline.contours[i] for i in range(outline.n_contours)]
    glyph.coordinates = GlyphCoordinates(
        [(outline.points[i].x, outline.points[i].y) for i in points]
    )
    tags = [outline.tags[i] for i in points]
    glyph.flags = bytearray((ord(t) if isinstance(t, bytes) else t) & 1 for t in tags)
    glyph.program = ttProgram.Program()
    glyph.program.fromBytecode(b"")
    glyph.recalcBounds(glyf)
    glyf[name] = glyph
    hmtx[name] = (hmtx[name][0], glyph.xMin)

# iOS finds the face by these names, so they must differ from the Regular's.
names = font["name"]
names.names = [n for n in names.names if n.nameID not in (1, 2, 3, 4, 6, 16, 17)]
for name_id, value in ((1, NAME), (2, "Regular"), (3, NAME), (4, NAME), (6, NAME)):
    names.setName(value, name_id, 3, 1, 0x409)
    names.setName(value, name_id, 1, 0, 0)
font["OS/2"].usWeightClass = 700
os.makedirs(os.path.dirname(OUT), exist_ok=True)
font.save(OUT)
print("saved", OUT)
