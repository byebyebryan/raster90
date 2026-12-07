# Raster 90 — Amazfit Balance package

This directory is an isolated Zepp OS v3 watch-face package for the original
Amazfit Balance.  It is deliberately separate from the Wear OS/WFF Gradle
module.  The target watch was observed by the project owner at Zepp API level
307 (firmware `3.28.8.1`), which corresponds to the v3 API family.  The
package declares `compatible: 3.0.0`, `minVersion: 3.0.0`, and
`target: 3.7.0` and uses Zepp OS v3 modules.

The package uses the native 480x480 Balance coordinate space.  Raster 90's
450x450 active frame remains centered at `(15,15)`, with one source cell
expanded to one solid 3x3 pixel square.  `preview.png` is generated from the
same native composition and reduced deterministically to the 324x324 picker
size.

## Local workflow

From this directory:

```sh
rtk npm ci
rtk npm run generate
rtk npm run check
```

The generator imports the canonical matrices from `fonts/raster90/family.py`,
`icons/raster90/family.py`, and `icons/raster90/animation.py`.
`generate:check` verifies the exact PNG bytes, dimensions, palette, transparent
icon gutter, complete asset closure, and native weather phase map.
Zeus build output is written below the ignored `dist/` directory.

## Native weather mapping

Zepp's documented forecast indices 0–28 are represented by one generated
transparent `weather/NN.png` tile and one opaque-black
`weather-bound/NN.png` replacement plane each.  The native watch-face
`IMG_LEVEL` weather binding uses the replacement planes so a valid condition
cleanly covers the neutral fallback beneath it.  The adapter maps indices to
the nearest authored Raster 90 family: cloudy (0,4,26), rain (1,7,27), snow
(2,8), clear day (3), light rain (5), light snow (6), heavy snow (9,16), heavy
rain (10,18,19,21,24), windy (11,23), mist (14,17,22), sleet (12), fog (13),
thunderstorm (15,20), unknown (25), and clear night (28). The runtime only
displays a condition when the native binding returns a valid 0–28 record. The
neutral icon and `--` invalid image are configured for missing or malformed
native data, but that fallback behavior is not verified on a Balance device.
Weather age is unavailable through these native bindings.

Weather motion uses the canonical eight weather phases at 4 fps. The
native animation restart requests one two-second sequence. The resting icon
stays up until the face confirms normal mode. If a wake is still in progress,
the controller makes up to six checks and can then confirm the pending request
on a screen or resume event. Each phase uses its own `IMG_LEVEL` with the
same native condition ordering. Unknown weather stays neutral through all
eight phases. The resting icon also covers missing data and remains available
if the motion widgets fail.

The interactive face contains time, centered date, weather plus system-unit
temperature, steps, and battery.  Data rows are normal-mode-only; AOD exposes
the time digits and static colon alone.  The battery icon is white above
25%, yellow at 11–25%, and red at 0–10%. The percentage stays white.

The face requests only `data:user.hd.step`, which allows the runtime to format
the current step count as Raster 90's fixed five-digit value with leading
zeroes. If the date or step read is unavailable or invalid, its row shows a
centered double-hyphen marker using the existing compact glyphs. A legitimate
zero step count remains `00000`. Battery percentage remains natively bound,
with the native invalid-value image set to a double-hyphen marker. An invalid
or failed battery read leaves its icon neutral white. Date, step, and battery
read failures are isolated. The date retries on its timer and on resume, while
steps and battery retry on their callbacks and on resume. Condition and
temperature use Zepp's watch-face-native `WEATHER` and
`WEATHER_CURRENT` widget bindings; the deprecated Mini Program `Weather` class
is not used, and the face neither polls weather nor starts geolocation.  Date
refreshes on a bounded 60-second timer, while steps and battery use their v3
`onChange` callbacks.  UI and sensor access use the `@zos/ui` and `@zos/sensor`
modules rather than firmware-injected legacy globals. A
`WIDGET_DELEGATE.resume_call` refreshes the date, steps, and battery when the
face appears or returns. Weather and temperature remain native bindings.
Teardown removes listeners and clears timers and widget references. Debug mode
is disabled in release packages. Lifecycle and build-stage log calls
remain available for a future debug build.

## Tooling boundary

The package pins `@zeppos/zeus-cli` 1.9.3. The dated registry/audit result and
the boundary between CLI dependencies and the watch runtime live in
[Development](../../docs/development.md). Recheck that toolchain before an
upgrade or forced fix; build dependencies are not watch runtime dependencies.

## Distribution

Production `.zab` packages for the original Balance are available from
[GitHub Releases](https://github.com/byebyebryan/raster90/releases). Zepp Store
distribution requires a matching app ID and approval through the
[Zepp watchface submission workflow](https://docs.zepp.com/docs/distribute/watchface/).

## Physical checkpoint and open gates

`app.json` uses the registered Raster 90 watchface appId `1125469`.  The v3
screen-adaptation target is resolved to the current Balance device sources by
Zeus when building or previewing with `--target "Amazfit Balance"`.  Zepp login,
QR preview, simulator, and device actions remain separate explicit steps.

The package has `debug: false` for regular use. The
[2026-08-29 checkpoint](../../docs/checkpoints/2026-08-29-zepp-balance.md)
preserves the earlier owner-provided native screenshot and its exact limits.
The owner subsequently reported reliable use without notable issues; AOD was
unused. Current evidence gaps and the Wear OS comparison belong in
[Validation](../../docs/validation.md). The owner confirmed one-shot playback
with live rain, a return to the static icon, and the same behavior on waking
from the preview's time-only AOD. The runtime tests cover the frame cadence.
The preview trial closed with one live weather condition.

Original artwork is [CC0](../../docs/licensing.md); project code is MIT.
