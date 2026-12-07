# Platform capabilities and validation

Wear OS is the design baseline. On 2026-10-07, the owner reported
regular use of both watch faces without notable issues and now uses Wear OS
more often. AOD was unused on both during that period. This is useful wearer
evidence, separate from the dated package/capture records below.

## Implemented behavior

| Capability | Wear OS / OnePlus Watch 3 | Zepp OS / original Amazfit Balance |
|---|---|---|
| Source artwork | Shared project-owned bitmap fonts and icons | Same canonical glyphs, icons, and weather phases |
| Canvas / source cells | 466×466; 450×450 active frame; solid 3×3 cells | 480×480; 450×450 active frame; solid 3×3 cells |
| Time and date | No seconds; static colon; system 12/24-hour setting | No seconds; static colon; native time binding; bounded date refresh with `--` on failure |
| Information rows | Complete weather/steps/battery rows centered by formatted width | Existing fixed horizontal anchors |
| Temperature | Celsius default; editor Fahrenheit override; provider-unit conversion | Native system unit; no custom override |
| Weather availability | Fresh, stale, unavailable, unknown branches | Independent native icon and temperature bindings with configured neutral and `--` fallbacks. No stale-age semantics. |
| Weather motion | Eight exact frames at 4 fps; one fresh-data `ON_VISIBLE` gesture; return to first frame | Eight phases at 4 fps, once on native restart, with a return to the first frame. Wake and return to rest were observed with live rain. |
| Steps | Formatted five/six-digit boundary handling | Fixed five-digit value on a valid read, `--` on failure |
| Battery | White icon above 25%, yellow at 11–25%, red at 0–10%. White percentage. | Same tint ranges and white percentage. A failed JavaScript sensor read leaves the icon white. |
| Ambient/AOD | Monochrome time only | Time-only AOD layout implemented |
| Packaging | Resource-only WFF v2; no application logic or required companion | Independent Zepp OS v3 package; native UI/sensor bindings |

Implemented behavior is a source contract, not proof that every branch has
been observed on a device. The table does not promise equal platform features.
Sunrise/sunset display is [deferred](sunrise-sunset-spike.md). Rare color events
and additional complications are not scheduled.

## Latest useful evidence

| Record | What it establishes | Limits |
|---|---|---|
| Balance 0.2.0 battery tints | Runtime tests confirm white at 50% and 26%, yellow at 25% and 11%, and red at 10% and 0%. The production package contains the three tint assets. | Sensor readings were mocked. Physical transitions remain unverified. |
| 2026-12-06 Balance wake resume | The owner confirmed that the first wake after a longer idle played again in diagnostic preview 0.1.8. An earlier build had discarded a wake request when a confirmation callback ran 6,154 ms after the request. | Owner observation on the instrumented preview. Regression tests cover suspended timers, late lifecycle callbacks, and the two-second sequence. |
| 2026-12-01 Balance motion preview | The owner reported one rain animation on wake, matching current weather, followed by a static icon. AOD showed only the time, and waking from it played the same one-shot sequence. | Cadence was checked with mocked time. The owner chose to close the preview trial with one live condition. |
| [2026-11-21 Wear OS battery tints](checkpoints/2026-11-21-review-fixes.md#wear-os-battery-tint-follow-up) | The 466×466 emulator rendered white at 50% and 26%, yellow at 25% and 11%, and red at 10%. The percentage stayed white. | Battery capacity was emulator-controlled. |
| [2026-11-21 compact text registration](checkpoints/2026-11-21-review-fixes.md#compact-text-registration-follow-up) | The native preview and 466×466 emulator render place compact text on the shared 3×3 grid. The 454×454 reference renders the complete composition. | Interactive emulator captures with unavailable weather. |
| [2026-11-21 review fixes](checkpoints/2026-11-21-review-fixes.md) | Wear OS interactive rendering on both emulator targets and time-only Dozing on the native emulator. A synthetic fixture verifies marker placement and fresh-weather playback. Balance sensor and lifecycle behavior exercised with mocks. | The weather fixture supplies synthetic inputs. The updated Balance package needs native capture and lifecycle validation. |
| [2026-10-07 centered rows](checkpoints/2026-10-07-centered-rows.md) | Centered-row build rendered on both Wear emulators and the physical Watch 3. The physical capture matches clear-night frame eight. Emulator captures show `100%` and red `9%` battery rows. | Trigger, cadence, and return to rest require a recording. The checkpoint predates the stale-marker placement correction. |
| [2026-08-29 Amazfit](checkpoints/2026-08-29-zepp-balance.md) | Owner-provided native 480×480 interactive appearance with live weather, date/time, steps, battery | Captured debug-enabled package predates the metadata-only debug-disabled rebuild; no AOD or simulator matrix |
| [2026-08-26 weather refresh](checkpoints/2026-08-26-weather-icons.md) | Earlier static WFF tree's physical interactive rendering with refreshed icons and live night weather | Historical tree; no sustained AOD or tint-transition evidence |
| [2026-08-21 simulated weather](checkpoints/2026-08-21-simulated-weather.md) | Earlier WFF tree's native emulator available-weather rendering and confirmed time-only Dozing | Simulated location; predates weather refresh, animation, and centering |
| [2026-08-20 clean chamfer](checkpoints/2026-08-20-clean-chamfer.md) | Earlier time cut's native interactive and Dozing rendering | Predates final steps/icon promotion |
| Reliable regular use, reported 2026-10-07 | Both platforms worked well over the reported period | Not an exact-package capture or controlled battery study; AOD unused |

The centered-row tree is the runtime committed at `ac8e6fa`. Its built and
installed APK SHA-256 is
`9d3b9efe5865a8dc955cd3a447169bf4dc8b8c195a84fff127f697c964f32cf2`.
Its source/asset, 56-test, build/lint, WFF schema, and memory gates passed at
that checkpoint. Maximum active/ambient memory was 1,863,648 / 155,520 bytes.
Those results apply to the October build.

## Remaining evidence gaps

- Retained motion footage confirming WFF trigger, cadence, and return to rest
  beyond the sampled non-rest frame.
- Live stale-weather behavior on the physical watch.
- Sustained physical AOD on either watch. The Balance preview has a brief
  owner check of its time-only display.
- Controlled physical battery tint transitions and battery impact.
- Exact-package Amazfit debug-disabled capture and controlled native unavailable
  weather, 12/24-hour, and lifecycle checks. Mocked sensor and lifecycle tests
  cover the JavaScript adapter.
- Frame timing measured on the Balance and physical playback across a live
  condition change within the same installed build.
- Explicit optical acceptance of the centering change at wrist distance and
  relevant brightness levels. Reliable routine use should inform this judgment
  rather than being discarded, but it is not a recorded decision on every edit.

These are validation limits, not automatically scheduled development work.
Physical screenshots establish sampled rendering; synthetic previews and
source tests establish their own narrower contracts. Preserve that distinction
when choosing public images or updating status text.
