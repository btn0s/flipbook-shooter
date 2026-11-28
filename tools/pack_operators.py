"""Rebuild the two directional sprite atlases from their original imgen PNGs."""

import argparse
import json
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[1]
CELL = 216
FLOOR = 8


def cut_sheet(path, grid=None):
    image = Image.open(path).convert("RGB")
    if grid:
        cols, rows = grid
        poses = []
        for row in range(rows):
            for col in range(cols):
                # Discard the generated sheet dividers before extracting each view.
                tile = image.crop((col * image.width // cols + 4, row * image.height // rows + 4,
                                   (col + 1) * image.width // cols - 4, (row + 1) * image.height // rows - 4))
                poses.append(max(cut_figures(np.array(tile)), key=lambda p: p.getchannel("A").histogram()[255]))
        return poses
    return cut_figures(np.array(image))


def cut_figures(rgb):
    r, g, b = rgb.astype(np.float32).transpose(2, 0, 1)
    key = np.minimum(r, b) - g
    blue_stage = np.median(key[:5]) < 70
    if blue_stage:
        background = np.median(rgb[:4], axis=(0, 1))
        key = 85 - np.linalg.norm(rgb.astype(np.float32) - background, axis=2)
    count, labels, stats, centers = cv2.connectedComponentsWithStats(np.uint8(key < 58))
    area = rgb.shape[0] * rgb.shape[1]
    figures = [i for i in range(1, count) if stats[i, 4] > area * .005]
    figures.sort(key=lambda i: (round(centers[i, 1] / rgb.shape[0] * 2 - .5), centers[i, 0]))
    poses = []
    for i in figures:
        x, y, w, h, _ = stats[i]
        region = np.s_[y:y+h, x:x+w]
        color = rgb[region].copy()
        alpha = np.clip((67 - key[region]) / 56, 0, 1) * ((labels[region] == i) * 255)
        fringe = (alpha > 0) & (alpha < 255)
        for channel in ([2] if blue_stage else [0, 2]):
            color[:, :, channel][fringe] = np.minimum(color[:, :, channel][fringe], color[:, :, 1][fringe] + 14)
        pose = Image.fromarray(color)
        pose.putalpha(Image.fromarray(alpha.astype(np.uint8)))
        poses.append(pose)
    return poses


def lift_arm(pose, correction):
    # Landmarks are measured on the 181-pixel standing sprite. Move the hand
    # and prop together, with the edit tapering into the shoulder and waist.
    start, end, lift = correction
    unit = pose.height / 181
    y, x = np.indices((pose.height, pose.width), dtype=np.float32)
    arm = np.clip((x / unit - start) / (end - start), 0, 1)
    upper = np.clip((72 - y / unit) / 20, 0, 1)
    source_y = y + np.rint(arm * upper * lift * unit)
    return Image.fromarray(cv2.remap(np.asarray(pose), x, source_y, cv2.INTER_NEAREST))


def seat_sights(pose, correction):
    lift, outline = correction
    unit = pose.height / 181
    pixels = np.array(pose)
    mask = np.zeros(pixels.shape[:2], dtype=np.uint8)
    cv2.fillPoly(mask, [np.rint(np.asarray(outline) * unit).astype(np.int32)], 255)
    head = pixels.copy()
    head[mask == 0] = 0
    pixels[mask != 0] = 0
    y, x = np.indices(mask.shape, dtype=np.float32)
    upper = np.clip((88 - y / unit) / 40, 0, 1)
    torso = cv2.remap(pixels, x, y + np.rint(upper * lift * unit), cv2.INTER_NEAREST)
    return Image.alpha_composite(Image.fromarray(head), Image.fromarray(torso))


def build(assets, output):
    clips = json.loads((ROOT / "src/operator-clips.json").read_text())
    output.mkdir(parents=True, exist_ok=True)

    @lru_cache(maxsize=2)
    def load(job, grid=None):
        return cut_sheet(next(assets.glob(f"**/{job}/image-01.png")), grid)

    for team in ("usa", "opposition"):
        recipe = json.loads((ROOT / f"art/operators/{team}.json").read_text())["actions"]
        atlas = Image.new("RGBA", (CELL * clips["directions"], CELL * len(clips["poses"])))
        for row, name in enumerate(clips["poses"]):
            action = recipe[name]
            for column, cell in enumerate(action["cells"]):
                if "sheets" in action:
                    sheet, index = cell
                    job, grid = action["sheets"][sheet]
                    source = load(job, tuple(grid))
                else:
                    index = cell
                    source = load(action["job"])
                # Negative entries are the reflected view of index (-index - 1).
                cell_index = index if index >= 0 else -index - 1
                pose = source[cell_index]
                if "sheets" in action:
                    key = f"{sheet}/{cell_index}"
                    if key in action.get("armLift", {}):
                        pose = lift_arm(pose, action["armLift"][key])
                    if key in action.get("sightSeat", {}):
                        pose = seat_sights(pose, action["sightSeat"][key])
                if index < 0:
                    pose = ImageOps.mirror(pose)
                height = {"crouch": 128, "stride": 174}.get(name, 181)
                scale = min(height / pose.height, (CELL - 8) / pose.width)
                waist = action.get("waistFraction")
                if waist:
                    scale = min(99 / (pose.height * waist), (CELL - 8) / pose.width)
                pose = pose.resize((round(pose.width * scale), round(pose.height * scale)), Image.Resampling.LANCZOS)
                pixels = np.array(pose)
                pelvis = pixels[int(pose.height*.5):int(pose.height*.73), :, 3] > 170
                top = CELL - FLOOR - pose.height
                if waist:
                    belt = round(waist * pose.height)
                    pelvis = pixels[belt-10:belt, :, 3] > 170
                    top = 128 - belt
                xs = np.where(pelvis)[1]
                pivot = int(np.median(xs)) if len(xs) else pose.width // 2
                if waist:
                    # Keep gear beside the hips. The animated trousers replace the legs.
                    pixels[belt:,:,3] = 0
                    wings = np.abs(np.arange(pose.width) - pivot) > 19
                    pixels[belt:belt+12,wings,3] = np.asarray(pose)[belt:belt+12,wings,3]
                    pixels = pixels[:belt+12]
                pixels[:, :, :3] = np.clip((pixels[:, :, :3].astype(np.int16) // 6) * 6 + 2, 0, 255)
                left = max(1, min(CELL - pose.width - 1, CELL // 2 - pivot))
                atlas.paste(Image.fromarray(pixels), (column * CELL + left, row * CELL + top))
        atlas.save(output / f"{team}.webp", quality=89, method=5, alpha_quality=100)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("artifacts", type=Path, help="imgen artifact directory containing the recorded job IDs")
    parser.add_argument("--output", type=Path, default=ROOT / "public/operators")
    args = parser.parse_args()
    build(args.artifacts, args.output)
