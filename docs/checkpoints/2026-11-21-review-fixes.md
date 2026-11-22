# Raster 90 review fixes — 2026-11-21

The Wear OS stale marker now starts at source cell `(13, 0)` in both the face
and the generated specimen. The placement test checks the XML position and
all 17 static weather matrices. Both font inspectors use the runtime advances.
The Balance picker uses the native sunny condition. The Balance adapter shows
`--` for unavailable date and steps and uses a white battery icon when the
JavaScript battery read fails. Mocked callbacks exercise failure, recovery,
teardown, and rebuild.

## Wear OS emulator evidence

- The rebuilt Wear OS debug APK passed assembly, lint, WFF v2 schema validation,
  and the official memory gate. Its SHA-256 was
  `5bf2bc4d808ac6dd7eddd5e31f93deef57fd82613de27da57e957085591c87d9`.
  Installed bytes matched on both identity-verified API 34 emulators. The
  unobscured interactive captures show unavailable weather, a red `9%`
  battery row at 466×466, and a white `100%` battery row at 454×454.
  After the ordinary display timeout on the 466×466 target, confirmed Dozing
  showed only the time and a system status dot.
- A separate, temporary APK on `wear5-opw3` supplied synthetic clear-night
  weather at `13°C`. It switched between stale and fresh based on the
  emulator's controlled battery percentage. The stale 48×48 crop matched the
  expected composed tile within three RGB levels per channel, with both
  marker cells inside the drawable field. Fresh samples after wake followed
  the eight-phase sequence and returned to the first frame by the sample
  at 2.393 seconds after the wake command. Phases four and six have the same
  pixels. The fixture APK was removed after testing.

The fixture checks the renderer with synthetic inputs. The
[October physical capture](2026-10-07-centered-rows.md#weather-frame-identification-2026-11-21)
provides separate evidence of a non-rest frame. Live stale weather, physical
playback timing, sustained AOD, and battery impact remain open.

Local captures and their provenance are retained under
`outputs/raster90/captures/2026-11-21-review-fixes-emulators/`. The synthetic
fixture source and build are under
`outputs/raster90/studies/wear-review-weather-fixture-20261121/`.

## Balance package evidence

Zeus 1.9.3 built the updated Balance ZAB with SHA-256
`445a209903c580ee406ab4044772c89928b1cbed06240616c2d92c9d1cdea97a`.
The asset checker verified the regenerated picker and the complete 119-PNG
closure. The updated package awaits native capture.

## Compact text registration follow-up

The Wear OS compact text moved from 13 to 12 pixels below the top of each
information band. The generated 466×466 face went from 366 mixed 3×3 blocks to
zero. The packaged XML and picker preview were the two resource changes.

The new debug APK passed assembly, lint, WFF v2 schema validation, and the
memory gate. On both API 34 emulators, installed bytes matched the built SHA-256
`08e807abceb2e25a4534515771e8a3def989ae8c5e52c9051c6779192af750e5`.
The 466×466 capture confirms the new positions for unavailable weather, date,
steps, and battery. The scaled 454×454 capture shows the complete composition.
Both interactive captures used unavailable weather and emulator-set battery
values. Physical-watch acceptance remains open.

The captures, provenance, and prior debug APK are retained under
`outputs/raster90/captures/2026-11-21-compact-text-grid/`.

## Wear OS battery tint follow-up

The Wear OS battery icon stays white above 25%, turns yellow at 11–25%, and
turns red at 0–10%. The percentage remains white. The Balance generator
verified the existing 119-PNG asset closure byte for byte.

The updated debug APK passed assembly, lint, WFF v2 validation, and the
memory gate. The installed bytes on `wear5-opw3` (API 34, 466×466) matched
SHA-256 `3178528cfd790a7f0f0754eea2da36bb93eb9ae7a62919c883caf6720e251c32`.
In the unobscured Awake captures, the icon was white at 50% and 26%, yellow
at 25% and 11%, and red at 10%. Percentage text stayed white in all five
cases. The 10% capture followed dismissal of the system Battery Saver
notification.

The controlled emulator captures, provenance, and previous debug APK are
retained under `outputs/raster90/captures/2026-11-21-wear-battery-bands/`.
The [25% emulator capture](../media/raster90-interactive-wear5-opw3-battery25-466.png)
is published byte for byte with its hash in the [media manifest](../media/manifest.json).
Physical battery behavior remains open.
