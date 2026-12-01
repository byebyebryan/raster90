#!/usr/bin/env python3
"""Focused contract tests for the Balance asset adapter."""

from __future__ import annotations

import importlib.util
import hashlib
import json
import re
import sys
import tempfile
import unittest
from pathlib import Path


PACKAGE_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = PACKAGE_ROOT.parents[1]
ADAPTER_PATH = REPO_ROOT / "tools" / "generate_raster90_zepp_assets.py"
spec = importlib.util.spec_from_file_location("raster90_zepp_asset_generator", ADAPTER_PATH)
if spec is None or spec.loader is None:
    raise RuntimeError(f"unable to load asset adapter: {ADAPTER_PATH}")
adapter = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = adapter
spec.loader.exec_module(adapter)

LEGACY_STATIC_PNG_MANIFEST_SHA256 = "c6e01e6ff7e319c80af365bce2bdec6c00ff548f34936344656fe402cc2ee226"


class Raster90ZeppAssetTests(unittest.TestCase):
    def test_zepp_weather_mapping_is_complete_and_explicit(self) -> None:
        self.assertEqual(set(adapter.ZEPP_WEATHER_TO_FAMILY), set(range(29)))
        self.assertEqual(adapter.ZEPP_WEATHER_TO_FAMILY[3], "clear_day")
        self.assertEqual(adapter.ZEPP_WEATHER_TO_FAMILY[12], "sleet")
        self.assertEqual(adapter.ZEPP_WEATHER_TO_FAMILY[25], "unknown")
        self.assertEqual(adapter.ZEPP_WEATHER_TO_FAMILY[28], "clear_night")

    def test_picker_weather_matches_a_mapped_native_condition(self) -> None:
        condition = adapter.PICKER_WEATHER_CONDITION
        self.assertIn(condition, adapter.ZEPP_WEATHER_TO_FAMILY)
        self.assertEqual(adapter.ZEPP_WEATHER_TO_FAMILY[condition], "clear_day")

        preview = adapter._preview_pixels()
        weather = adapter.decode_png(adapter.expected_assets()[f"weather/{condition:02d}.png"])[2]
        origin_x, origin_y = adapter.ACTIVE_ORIGIN
        weather_x = origin_x + 162
        weather_y = origin_y + 45
        for y, row in enumerate(weather):
            for x, pixel in enumerate(row):
                expected = pixel if pixel[3] else adapter.OPAQUE_BLACK
                self.assertEqual(preview[weather_y + y][weather_x + x], expected, (x, y))

    def test_generated_closure_is_byte_exact(self) -> None:
        expected = adapter.expected_assets()
        self.assertEqual(len(expected), 204)
        self.assertEqual(len(adapter.expected_animation_driver_assets()), 8)
        self.assertEqual(len(expected) + len(adapter.expected_animation_driver_assets()), 212)
        adapter.validate_expected(REPO_ROOT, expected)

    def test_original_119_png_manifest_remains_byte_identical(self) -> None:
        original = adapter._base_expected_assets()
        self.assertEqual(len(original), 119)
        self.assertEqual(sum(map(len, original.values())), 19440)
        manifest = b"".join(name.encode("utf-8") + b"\0" + original[name] for name in sorted(original))
        self.assertEqual(hashlib.sha256(manifest).hexdigest(), LEGACY_STATIC_PNG_MANIFEST_SHA256)
        for name, data in original.items():
            self.assertEqual(
                (REPO_ROOT / adapter.IMAGE_ROOT_REL / name).read_bytes(),
                data,
                name,
            )

    def test_weather_banks_reuse_static_and_prior_identical_assets(self) -> None:
        expected = adapter.expected_assets()
        banks = adapter.expected_weather_frame_banks()
        self.assertEqual(len(banks), 8)
        self.assertTrue(all(len(bank) == 29 for bank in banks))
        self.assertEqual(
            banks[0],
            tuple(f"images/weather-bound/{condition:02d}.png" for condition in range(29)),
        )

        for phase, bank in enumerate(banks):
            for condition, path in enumerate(bank):
                self.assertTrue(path.startswith("images/"), path)
                relative = path[len("images/"):]
                self.assertIn(relative, expected, (phase, condition, path))
                family = adapter.ZEPP_WEATHER_TO_FAMILY[condition]
                if family == "unknown":
                    self.assertEqual(path, "images/weather-bound/25.png")
                    continue
                canonical = adapter.WEATHER_ANIMATION_FRAMES[family][phase]
                self.assertEqual(
                    expected[relative],
                    adapter.encode_png(adapter._weather_replacement_pixels(canonical)),
                    (phase, condition, family, path),
                )

        payload_paths = {}
        for condition in range(29):
            payload_paths.setdefault(
                expected[f"weather-bound/{condition:02d}.png"],
                f"images/weather-bound/{condition:02d}.png",
            )
        for phase in range(1, 8):
            for condition in range(29):
                family = adapter.ZEPP_WEATHER_TO_FAMILY[condition]
                if family == "unknown":
                    continue
                payload = adapter.encode_png(
                    adapter._weather_replacement_pixels(
                        adapter.WEATHER_ANIMATION_FRAMES[family][phase]
                    )
                )
                expected_path = payload_paths.get(payload)
                if expected_path is None:
                    expected_path = f"images/weather-motion/{family}_{phase}.png"
                    payload_paths[payload] = expected_path
                self.assertEqual(banks[phase][condition], expected_path, (phase, condition))

        motion = {name: data for name, data in expected.items() if name.startswith("weather-motion/")}
        self.assertEqual(len(motion), 85)
        self.assertEqual(sum(map(len, motion.values())), 15831)
        module_path = PACKAGE_ROOT / "watchface" / "balance" / "weather-frames.js"
        module = module_path.read_bytes()
        self.assertEqual(module, adapter.expected_weather_frame_module())
        flattened_paths = re.findall(rb'"(images/[^"\n]+\.png)"', module)
        expected_paths = [path.encode("ascii") for bank in banks for path in bank]
        self.assertEqual(flattened_paths, expected_paths)

    def test_native_driver_has_all_eight_canonical_clear_day_frames(self) -> None:
        driver = adapter.expected_animation_driver_assets()
        self.assertEqual(
            sorted(driver),
            [f"anim/clear_day_{phase}.png" for phase in range(8)],
        )
        self.assertEqual(sum(map(len, driver.values())), 1558)
        for phase in range(8):
            self.assertEqual(
                driver[f"anim/clear_day_{phase}.png"],
                adapter.encode_png(
                    adapter._weather_replacement_pixels(
                        adapter.WEATHER_ANIMATION_FRAMES["clear_day"][phase]
                    )
                ),
            )
            width, height, pixels = adapter.decode_png(driver[f"anim/clear_day_{phase}.png"])
            self.assertEqual((width, height), (48, 48))
            self.assertTrue(all(pixel[3] == 255 for row in pixels for pixel in row))

    def test_check_rejects_module_drift_and_unexpected_pngs(self) -> None:
        expected = adapter.expected_assets()
        generation = adapter._expected_generation()
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            adapter._write_expected(root, expected, generation=generation)
            adapter.validate_expected(root, expected, generation=generation)

            module_path = root / adapter.WEATHER_FRAME_MODULE_REL
            module_path.write_bytes(module_path.read_bytes() + b"// drift\n")
            with self.assertRaisesRegex(ValueError, "weather-frame module drift"):
                adapter.validate_expected(root, expected, generation=generation)

            module_path.write_bytes(generation[3])
            extra = root / adapter.ASSET_ROOT_REL / "images" / "unexpected.png"
            extra.write_bytes(b"not a PNG")
            with self.assertRaisesRegex(ValueError, "unexpected PNG assets"):
                adapter.validate_expected(root, expected, generation=generation)

    def test_native_and_picker_dimensions(self) -> None:
        expected = adapter.expected_assets()
        for relative, encoded in expected.items():
            width, height, _pixels = adapter.decode_png(encoded)
            if relative == "preview.png":
                self.assertEqual((width, height), (324, 324), relative)
            elif relative.startswith("time/"):
                self.assertEqual((width, height), (30 if relative.endswith("colon.png") else 78, 96), relative)
            elif relative.startswith("text/"):
                if relative.endswith("space.png"):
                    expected_width = 6
                elif relative.endswith("double-minus.png"):
                    expected_width = 36
                else:
                    expected_width = 18
                self.assertEqual((width, height), (expected_width, 21), relative)
            elif relative.startswith("unit/"):
                self.assertEqual((width, height), (36, 21), relative)
            else:
                self.assertTrue(
                    relative.startswith(("utility/", "weather/", "weather-bound/", "weather-motion/")),
                    relative,
                )
                self.assertEqual((width, height), (48, 48), relative)

    def test_preview_and_runtime_share_the_centered_frame(self) -> None:
        self.assertEqual(adapter.CANVAS, 480)
        self.assertEqual(adapter.ACTIVE_ORIGIN, (15, 15))
        self.assertEqual(adapter.ACTIVE_SIZE, 450)
        self.assertEqual(adapter.TIME_WIDTH, 342)
        self.assertEqual(adapter.TIME_HEIGHT, 96)
        preview = adapter.expected_assets()["preview.png"]
        width, height, pixels = adapter.decode_png(preview)
        self.assertEqual((width, height), (324, 324))
        self.assertTrue(all(pixel[3] == 255 for row in pixels for pixel in row))

    def test_app_declares_balance_v3_target(self) -> None:
        app = json.loads((PACKAGE_ROOT / "app.json").read_text(encoding="utf-8"))
        self.assertEqual(app["configVersion"], "v3")
        self.assertEqual(app["app"]["appId"], 1125469)
        self.assertEqual(app["app"]["appType"], "watchface")
        self.assertEqual(app["permissions"], ["data:user.hd.step"])
        self.assertEqual(app["runtime"]["apiVersion"]["target"], "3.7.0")
        self.assertEqual(app["targets"]["balance"]["designWidth"], 480)
        self.assertFalse(app["debug"])
        self.assertEqual(
            app["targets"]["balance"]["module"]["watchface"]["path"],
            "watchface/balance/index",
        )

    def test_runtime_uses_generated_weather_manifest(self) -> None:
        runtime = (PACKAGE_ROOT / "watchface" / "balance" / "index.js").read_text(encoding="utf-8")
        motion = (PACKAGE_ROOT / "watchface" / "balance" / "weather-motion.js").read_text(encoding="utf-8")
        self.assertIn("import { mountWeatherMotion } from './weather-motion'", runtime)
        self.assertIn("import { WEATHER_FRAME_BANKS } from './weather-frames'", motion)
        self.assertIn("anim_path: 'anim'", motion)
        self.assertIn("anim_prefix: 'clear_day'", motion)
        self.assertIn("WEATHER_FRAME_BANKS.slice(1)", motion)

    def test_time_glyph_geometry_and_static_colon_contract(self) -> None:
        runtime = (PACKAGE_ROOT / "watchface" / "balance" / "index.js").read_text(encoding="utf-8")
        self.assertIn("hmUI.widget.IMG_TIME", runtime)
        self.assertIn("minute_zero: 1", runtime)
        self.assertIn("minute_startX: ORIGIN_X + 240", runtime)
        self.assertIn("minute_startY: ORIGIN_Y + 177", runtime)
        self.assertIn("minute_array: [", runtime)
        self.assertIn("image('time/colon.png')", runtime)
        self.assertNotIn("minute_follow", runtime)

    def test_runtime_sensor_lifecycle_uses_module_events_and_resume_refresh(self) -> None:
        runtime = (PACKAGE_ROOT / "watchface" / "balance" / "index.js").read_text(encoding="utf-8")
        self.assertIn("import * as hmUI from '@zos/ui'", runtime)
        self.assertIn("import { Battery, Step, Time } from '@zos/sensor'", runtime)
        self.assertIn("import { log } from '@zos/utils'", runtime)
        self.assertIn("timeSensor = new Time()", runtime)
        self.assertIn("stepSensor = new Step()", runtime)
        self.assertIn("batterySensor = new Battery()", runtime)
        self.assertIn("timeSensor.getDate()", runtime)
        self.assertIn("timeSensor.getMonth()", runtime)
        self.assertIn("timeSensor.getDay()", runtime)
        self.assertIn("stepSensor.getCurrent()", runtime)
        self.assertIn("batterySensor.getCurrent()", runtime)
        self.assertIn("dateTimer = setInterval(updateDate, 60 * 1000)", runtime)
        self.assertIn("hmUI.widget.WIDGET_DELEGATE", runtime)
        self.assertIn("resume_call", runtime)
        self.assertIn("updateDate()\n      updateSteps()\n      updateBattery()", runtime)
        self.assertIn("stepSensor.onChange(stepChangeCallback)", runtime)
        self.assertIn("stepSensor.offChange(stepChangeCallback)", runtime)
        self.assertIn("batterySensor.onChange(batteryChangeCallback)", runtime)
        self.assertIn("batterySensor.offChange(batteryChangeCallback)", runtime)
        self.assertNotIn("new Weather()", runtime)
        self.assertNotIn("getForecastWeather", runtime)
        self.assertNotIn("updateWeather", runtime)
        self.assertNotIn("weatherTimer", runtime)
        self.assertNotIn("hmSensor", runtime)

    def test_runtime_weather_uses_native_watchface_binding(self) -> None:
        runtime = (PACKAGE_ROOT / "watchface" / "balance" / "index.js").read_text(encoding="utf-8")
        motion = (PACKAGE_ROOT / "watchface" / "balance" / "weather-motion.js").read_text(encoding="utf-8")
        self.assertIn("weatherMotion = mountWeatherMotion", runtime)
        self.assertIn("image_array: paths", motion)
        self.assertIn("image_length: paths.length", motion)
        self.assertIn("type: hmUI.data_type.WEATHER", motion)
        self.assertIn("type: hmUI.data_type.WEATHER_CURRENT", runtime)
        self.assertIn("src: WEATHER_FRAME_BANKS[0][UNKNOWN_WEATHER_INDEX]", motion)

    def test_runtime_date_widths_and_steps_preserve_fixed_width_text(self) -> None:
        runtime = (PACKAGE_ROOT / "watchface" / "balance" / "index.js").read_text(encoding="utf-8")
        self.assertIn("var widths = [18, 18, 18, 6, 18, 18, 6, 18, 18, 18]", runtime)
        self.assertIn("var DATE_UNAVAILABLE = '    --    '", runtime)
        self.assertIn("w: 90", runtime)
        self.assertIn("stepUnavailableWidget = createImage(", runtime)
        self.assertIn("image('text/double-minus.png')", runtime)
        self.assertIn("stepText.setProperty(hmUI.prop.TEXT, '')", runtime)
        self.assertIn("hmUI.prop.VISIBLE", runtime)
        self.assertIn("while (result.length < 5) result = '0' + result", runtime)
        self.assertIn("Math.min(99999, Math.floor(current))", runtime)

    def test_runtime_has_no_copied_shared_polyfills(self) -> None:
        app_source = (PACKAGE_ROOT / "app.js").read_text(encoding="utf-8")
        self.assertNotIn("shared/", app_source)
        self.assertFalse((PACKAGE_ROOT / "shared").exists())

    def test_asset_surface_has_no_animation_or_stale_resources(self) -> None:
        names = adapter.expected_assets()
        self.assertFalse(any("animation" in name for name in names))
        self.assertFalse(any("stale" in name for name in names))
        weather = sorted(name for name in names if name.startswith("weather/"))
        self.assertEqual(weather, [f"weather/{index:02d}.png" for index in range(29)])
        weather_bound = sorted(name for name in names if name.startswith("weather-bound/"))
        self.assertEqual(weather_bound, [f"weather-bound/{index:02d}.png" for index in range(29)])
        for name in weather_bound:
            _width, _height, pixels = adapter.decode_png(names[name])
            self.assertTrue(all(pixel[3] == 255 for row in pixels for pixel in row), name)


if __name__ == "__main__":
    unittest.main()
