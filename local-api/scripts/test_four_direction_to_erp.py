#!/usr/bin/env python3
"""Forward test for the deterministic four-direction panorama projector."""

import json
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent))
from four_direction_to_erp import compose


def main() -> None:
    colors = {
        "front": (220, 30, 30),
        "right": (30, 200, 60),
        "back": (30, 80, 220),
        "left": (220, 180, 30),
    }
    with tempfile.TemporaryDirectory(prefix="stylematch-panorama-test-") as directory:
        root = Path(directory)
        inputs = {}
        for direction, color in colors.items():
            path = root / f"{direction}.png"
            Image.new("RGB", (320, 240), color).save(path)
            inputs[direction] = path
        output = root / "panorama.png"
        mask = root / "mask.png"
        manifest_path = root / "manifest.json"
        manifest = compose(inputs, output, mask, manifest_path, 800, 400, 100.0, 8.0)
        with Image.open(output) as image:
            assert image.size == (800, 400)
            assert image.mode == "RGBA"
            pixels = image.load()
            samples = {
                "front": pixels[400, 200][:3],
                "right": pixels[600, 200][:3],
                "back": pixels[0, 200][:3],
                "left": pixels[200, 200][:3],
            }
            for direction, expected in colors.items():
                actual = samples[direction]
                assert max(abs(actual[index] - expected[index]) for index in range(3)) <= 2, (direction, actual, expected)
            assert pixels[400, 0][3] == 0
        assert manifest["workflow_version"] == "stylematch-panorama-4dir-v1"
        assert manifest["ordered_directions"] == ["front", "right", "back", "left"]
        assert manifest["recommended_stitch_mode"] == "ai_polar_4dir"
        assert manifest["viewer_constraints"]["pitch_locked"] is True
        assert -40 <= manifest["valid_pitch_bounds"]["min_pitch_deg"] <= -20
        assert 20 <= manifest["valid_pitch_bounds"]["max_pitch_deg"] <= 40
        assert 0 < manifest["mask"]["coverage_ratio"] < 1
        assert json.loads(manifest_path.read_text(encoding="utf-8"))["projection"] == "equirectangular_2_1"

        # Verify aligned 4-direction stitch recommends pitch_locked_4dir
        aligned_inputs = {}
        for idx, direction in enumerate(("front", "right", "back", "left")):
            p = root / f"aligned-{direction}.png"
            Image.new("RGB", (320, 240), (190 + idx, 180, 170)).save(p)
            aligned_inputs[direction] = p
        man_aligned = compose(aligned_inputs, root / "p4a.png", root / "m4a.png", root / "j4a.json", 800, 400, 100.0, 8.0)
        assert man_aligned["recommended_stitch_mode"] == "pitch_locked_4dir"
        assert man_aligned["viewer_constraints"]["pitch_locked"] is True

        # Verify pitch_locked_4dir (--fill-gaps) eliminates vertical barcode column-copy streaks on aligned captures
        # even when horizontal_gap_ratio == 0.0 and high-contrast vertical stripes touch the bottom edge.
        striped_inputs = {}
        for idx, direction in enumerate(("front", "right", "back", "left")):
            p = root / f"striped-{direction}.png"
            im = Image.new("RGB", (320, 240), (225 - idx * 2, 220, 210 + idx * 2))
            draw = ImageDraw.Draw(im)
            for bx in range(40, 280, 40):
                draw.rectangle([bx, 120, bx + 18, 239], fill=(35 + idx, 25, 20))
            im.save(p)
            striped_inputs[direction] = p
        rgb_fill = root / "p4-fill-rgb.png"
        man_fill = compose(
            striped_inputs,
            root / "p4-fill.png",
            root / "m4-fill.png",
            root / "j4-fill.json",
            800,
            400,
            100.0,
            8.0,
            fill_horizontal_gaps=True,
            rgb_output=rgb_fill,
        )
        assert man_fill["horizontal_gap_ratio"] == 0.0
        assert man_fill["recommended_stitch_mode"] == "pitch_locked_4dir"
        assert man_fill["erp_metrics"]["known_preserved_mae"] == 0.0
        assert man_fill["erp_metrics"]["y_last_std"] <= 15.0, man_fill["erp_metrics"]
        with Image.open(rgb_fill) as im_fill:
            arr_fill = np.asarray(im_fill, dtype=np.float32)
            # Bottom polar row must be smoothly inpainted rather than vertical-barcode copied stripes.
            assert float(arr_fill[-1].std(axis=0).max()) <= 15.0, float(arr_fill[-1].std(axis=0).max())
            # Eye-level center stripe pixel inside front view remains dark (known real pixels untouched).
            assert arr_fill[210, 400].mean() < 80.0, arr_fill[210, 400]

        # Verify 6-direction full-sphere stitch (front/right/back/left + ceiling/floor)
        six_inputs = dict(inputs)
        six_colors = {**colors, "ceiling": (240, 240, 235), "floor": (120, 90, 60)}
        for pole, color in [("ceiling", six_colors["ceiling"]), ("floor", six_colors["floor"])]:
            p = root / f"{pole}.png"
            Image.new("RGB", (320, 320), color).save(p)
            six_inputs[pole] = p
        out6 = root / "panorama6.png"
        rgb6 = root / "panorama6-rgb.png"
        mask6 = root / "mask6.png"
        man6_path = root / "manifest6.json"
        man6 = compose(six_inputs, out6, mask6, man6_path, 800, 400, 100.0, 8.0, rgb_output=rgb6)
        assert man6["workflow_version"] == "stylematch-panorama-6dir-v1"
        assert man6["input_count"] == 6
        assert man6["has_ceiling"] is True and man6["has_floor"] is True
        assert man6["missing_ratio_after_sliver_fill"] == 0.0
        assert man6["recommended_stitch_mode"] == "full_6dir_stitch"
        assert man6["viewer_constraints"] == {"pitch_locked": False, "min_pitch_deg": -90, "max_pitch_deg": 90}
        with Image.open(rgb6) as im6:
            assert im6.mode == "RGB"
            px6 = im6.load()
            for x_top, expected in [(400, six_colors["ceiling"])]:
                actual = px6[x_top, 5]
                assert max(abs(actual[i] - expected[i]) for i in range(3)) <= 2, ("ceiling", actual, expected)
            for x_bot, expected in [(400, six_colors["floor"])]:
                actual = px6[x_bot, 394]
                assert max(abs(actual[i] - expected[i]) for i in range(3)) <= 2, ("floor", actual, expected)

        for invalid in [{**inputs, "right": inputs["front"]}, {"front": inputs["front"]}]:
            try:
                compose(invalid, output, mask, manifest_path, 800, 400, 100.0, 8.0)
                raise AssertionError("Invalid directional inputs were accepted")
            except ValueError:
                pass
    print("Four-direction panorama projection passed.")


if __name__ == "__main__":
    main()
