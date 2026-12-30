# Font baking: the iOS bold of NanumDaHaengCe

NanumDaHaengCe ships only a Regular face. Android thickens it by itself for
`fontWeight` 600 and up, always by the same amount: 600, 700, 800 and 900 look
identical, and 500 looks like Regular. iOS does not thicken it, so the iOS app
bundles one bold face baked with the call Android uses, FreeType's
`FT_Outline_Embolden`.

- `bake_android_bold.py` writes `ios/KkumdreamMobile/Fonts/NanumDaHaengCeBold.ttf`.
- `handwritingFont(weight)` in `src/theme/typography.ts` uses that face on iOS from
  600 up, and Regular plus `fontWeight` on Android.
- Keep the file out of `src/assets/fonts`: Gradle packs that folder into the
  Android app, which never uses it.

```bash
python -m pip install fonttools freetype-py
python tools/font-bake/bake_android_bold.py
```

## Previous iOS weights (backup)

`previous-ios-weights/` holds the five faces used until 2026-12, one per weight.
Neither app bundles them. Next to Android's bold, 600 was too thin (83% of the ink)
and 900 too thick (115%). `bake_bold.py` and `pin_metrics.py` made them with
FontForge.

To bring them back, copy them to `ios/KkumdreamMobile/Fonts/`, add each file to
`UIAppFonts` in `Info.plist` and to the Xcode project, and map the weights in
`handwritingFont`. The old `NanumDaHaengCeBold` has the same name as the current
face and replaces it.
