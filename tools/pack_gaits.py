"""Bake the team cutouts on sampled UAL hip, knee, ankle and toe tracks.

Run sample_gaits.mjs to change the source exposures. Pixel positions use the
same 216-pixel stage and ground line as pack_operators.py.
"""
import json
from functools import lru_cache
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
PUBLIC = ROOT / "public/operators"
STAGE, FLOOR, SCALE = 216, 208, 100
MOTION = json.loads((ROOT / "art/operators/gaits.json").read_text())["motion"]


def spans(alpha):
    xs = np.flatnonzero(alpha > 95)
    return [s for s in np.split(xs, np.where(np.diff(xs) > 1)[0] + 1) if len(s) >= 3]


def make_leg(source, column, screen_leg):
    # Separate the planted legs at the inner trouser seam. In profile the
    # near leg supplies the cloth and boot texture for both depth layers.
    leg = source.copy()
    profile = column in (2, 6)
    for y in range(108, STAGE):
        groups = spans(leg[y, :, 3])
        if not groups or profile:
            continue
        middle = (groups[0][-1] + groups[-1][0]) / 2 if len(groups) > 1 else (groups[0][0] + groups[0][-1]) / 2
        if screen_leg == 0:
            leg[y, int(middle) + 1:] = 0
        else:
            leg[y, :int(middle) + 1] = 0

    def center(y):
        xs = np.flatnonzero(leg[y, :, 3] > 95)
        return (float(np.mean(xs)), y)

    hip, knee, ankle = [center(y) for y in (122, 158, 193)]
    toe_x = ankle[0] + np.sin(column * np.pi / 4) * 15
    toe = (toe_x, 203)
    parts = []
    for top, bottom, start, end in [(111, 163, hip, knee), (153, 194, knee, ankle), (185, 208, ankle, toe)]:
        xs = np.where(leg[top:bottom + 1, :, 3] > 0)[1]
        left, right = xs.min(), xs.max() + 1
        part = leg[top:bottom + 1, left:right].copy()
        origin = np.array([left, top])
        parts.append((part, np.array(start) - origin, np.array(end) - origin))
    return parts


def warp(part, start, end, is_boot):
    pixels, a, b = part
    ab, uv = b - a, end - start
    length = np.linalg.norm(ab)
    axis = ab / length
    dst_length = max(1.0, np.linalg.norm(uv))
    direction = uv / dst_length
    # For a foot coming straight at camera, depth travel projects into little
    # or no length. Keep the ankle and sole upright in that view.
    if is_boot:
        direction = uv / max(0.001, np.linalg.norm(uv))
        dst_length = np.clip(dst_length, 0.65 * length, 1.18 * length)
    perp = np.array([-axis[1], axis[0]])
    dest_perp = np.array([-direction[1], direction[0]])
    linear = np.outer(direction * dst_length / length, axis) + np.outer(dest_perp, perp)
    matrix = np.column_stack((linear, start - linear @ a))
    return cv2.warpAffine(pixels, matrix, (STAGE, STAGE), flags=cv2.INTER_NEAREST)


def bake(team):
    source = np.array(Image.open(PUBLIC / f"{team}.webp").convert("RGBA"))
    @lru_cache(None)
    def parts(column, leg):
        tile = source[:STAGE, column*STAGE:(column+1)*STAGE]
        return make_leg(tile, column, leg)

    cells = []
    names = {}
    for name, frames in MOTION.items():
        names[name] = len(cells)
        for joints in frames:
            joints = np.asarray(joints)
            for col in range(8):
                ang = col * np.pi / 4
                c, s = np.cos(ang), np.sin(ang)
                screen = np.column_stack((108 + SCALE * (joints[:, 0] * c + joints[:, 2] * s),
                                          FLOOR - SCALE * joints[:, 1]))
                depth = joints[:, 2] * c - joints[:, 0] * s
                canvas = Image.new("RGBA", (STAGE, STAGE))
                legs = sorted((1, 5), key=lambda i: depth[i:i + 4].mean())
                for order, i in enumerate(legs):
                    screen_leg = int((i == 1) == (c >= 0))
                    limb = parts(col, screen_leg)
                    hip, knee, ankle, ball = screen[i:i + 4]
                    # The toe joint is above the sole in the rig, especially
                    # on heel strike. Preserve a little boot thickness below it.
                    tip = ball + [0, 3.5]
                    if abs(s) < 0.01:
                        tip = ankle + [np.clip((ball[0] - ankle[0]) * 0.45, -5, 5), 10]
                    elif abs(s) < 0.8:
                        tip[1] = max(ankle[1] + 2, tip[1])
                    for k, (a, b) in enumerate(((hip, knee), (knee, ankle), (ankle, tip))):
                        pix = warp(limb[k], a, b, k == 2)
                        if order == 0:
                            pix[:,:,:3] = (pix[:,:,:3] * 0.82).astype(np.uint8)
                        canvas.alpha_composite(Image.fromarray(pix))
                bounds = canvas.getbbox()
                if not bounds:
                    raise ValueError((team, name, col))
                cells.append((canvas.crop(bounds), bounds))
    # Variable rectangles keep the directional library small in GPU memory.
    atlas = Image.new("RGBA", (2048, 4096))
    rects = [None] * len(cells)
    x, y, row_h = 1, 1, 0
    for i in sorted(range(len(cells)), key=lambda i: -cells[i][0].height):
        cell, bounds = cells[i]
        if x + cell.width + 1 >= atlas.width:
            x, y, row_h = 1, y + row_h + 2, 0
        atlas.paste(cell, (x, y))
        rects[i] = [x, y, cell.width, cell.height, *bounds[:2]]
        x += cell.width + 2
        row_h = max(row_h, cell.height)
    height = y + row_h + 1
    if height > atlas.height:
        raise ValueError("Gait atlas overflow")
    atlas.crop((0, 0, atlas.width, height)).save(PUBLIC / f"{team}-gaits.webp", quality=91, method=5)
    hips = {k: [[round(x, 4) for x in pose[0]] for pose in v] for k, v in MOTION.items()}
    return dict(frames=rects, starts=names, hips=hips)


if __name__ == "__main__":
    for team in ("usa", "opposition"):
        metadata = bake(team)
        (PUBLIC / f"{team}-gaits.json").write_text(json.dumps(metadata, separators=(",", ":")) + "\n")
