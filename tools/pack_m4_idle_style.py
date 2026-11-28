"""Register the three imgen paintovers, pack the idle override, and build its QA sheet.

Run from any directory with numpy, OpenCV and Pillow installed. Raw imgen
outputs and prompts live beside the study; the photographic atlas is read-only.
"""
import argparse
import json
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
STUDY = ROOT / "art/m4-style-study"
ASSETS = ROOT / "src/assets"
NAMES = ("hip", "hip-mid", "breath")
CROP = (336, 252, 864, 540)
SIZE = (528, 288)
X, Y = np.meshgrid(np.arange(SIZE[0], dtype=np.float32), np.arange(SIZE[1], dtype=np.float32))


def optical_gray(rgb, mask):
    gray = cv2.cvtColor(rgb, cv2.COLOR_RGB2GRAY)
    gray = np.minimum(gray.astype(np.float32) * (182 / max(1, np.percentile(gray[mask], 97))), 210)
    return np.where(mask, gray, 235).astype(np.uint8)


def sample(image, flow):
    return cv2.remap(image, X + flow[:, :, 0], Y + flow[:, :, 1], cv2.INTER_LINEAR,
                     borderMode=cv2.BORDER_REPLICATE)


def flow_between(current, reference):
    return cv2.calcOpticalFlowFarneback(current, reference, None, .5, 4, 17, 5, 5, 1.2, 0)


def registered_paint(raw, source_gray, alpha):
    # The neutral studio background is sampled separately for each imgen edit.
    bg = np.median(raw[:12], axis=(0, 1))
    ink = (np.linalg.norm(raw.astype(float) - bg, axis=2) > 32).astype(np.uint8)
    transform = np.eye(2, 3, dtype=np.float32)
    cv2.findTransformECC((alpha > 127).astype(np.float32), ink.astype(np.float32),
                         transform, cv2.MOTION_AFFINE,
                         (cv2.TERM_CRITERIA_EPS | cv2.TERM_CRITERIA_COUNT, 90, 1e-6))
    flags = cv2.INTER_LINEAR | cv2.WARP_INVERSE_MAP
    aligned = cv2.warpAffine(raw, transform, SIZE, flags=flags, borderMode=cv2.BORDER_REPLICATE)
    mask = cv2.warpAffine(ink, transform, SIZE, flags=cv2.INTER_NEAREST | cv2.WARP_INVERSE_MAP) > 0
    flow = flow_between(source_gray, optical_gray(aligned, mask)).clip(-5, 5)
    # Extend painted edge colors before applying the original fractional alpha.
    _, labels = cv2.distanceTransformWithLabels((~mask).astype(np.uint8), cv2.DIST_L2, 5,
                                                 labelType=cv2.DIST_LABEL_PIXEL)
    colors = np.zeros((int(labels.max()) + 1, 3), np.uint8)
    colors[labels[mask]] = aligned[mask]
    return sample(colors[labels], flow)


def gritty_palette(hero, source):
    # Retain the photographed watch face. The painted exposure invented digits.
    watch = ((X - 182) / 18) ** 2 + ((Y - 238) / 23) ** 2 < 1
    hero[watch] = np.clip(source[:, :, :3][watch].astype(float) * [1.45, 1.48, 1.36], 0, 255)
    swatches = hero[source[:, :, 3] > 200]
    return Image.fromarray(swatches.reshape(-1, 1, 3)).quantize(32, method=Image.Quantize.MEDIANCUT)


def gritty_frames(source, raw):
    gray = [optical_gray(s[:, :, :3].copy(), s[:, :, 3] > 127) for s in source]
    paint = [registered_paint(r, g, s[:, :, 3]) for r, g, s in zip(raw, gray, source)]
    hero = paint[0]
    palette = gritty_palette(hero, source[0])
    for i, candidate in enumerate(paint):
        anchor = hero if i == 0 else sample(hero, flow_between(gray[i], gray[0]))
        # Keep local edit detail only where its color agrees with the registered
        # anchor. A missing watch or a differently lit receiver stays anchored.
        error = np.abs(candidate.astype(float) - anchor).max(axis=2)
        weight = .38 * np.clip(1 - error / 38, 0, 1)[:, :, None]
        rgb = Image.fromarray(np.uint8(anchor + weight * (candidate.astype(float) - anchor)))
        rgb = rgb.resize((264, 144), Image.Resampling.BOX).quantize(
            palette=palette, dither=Image.Dither.NONE).convert("RGB").resize(SIZE, Image.Resampling.NEAREST)
        yield rgb


def tone_ramp(luma, stops, colors):
    # Flat paint between short transitions keeps antialiased photographed edges.
    ramp = np.full((*luma.shape, 3), colors[0], dtype=np.float32)
    for threshold, lower, upper in zip(stops, colors, colors[1:]):
        t = np.clip((luma - threshold) / 5 + .5, 0, 1)
        ramp += t[:, :, None] * (np.array(upper) - lower)
    return ramp


def cel_frame(source):
    # The imgen edit supplies sampled paint colors only. Every color decision
    # uses this exposure's RGB at the same coordinate, including tiny details.
    rgb = source[:, :, :3].astype(np.float32)
    red, green, blue = rgb.transpose(2, 0, 1)
    luma = .213 * red + .715 * green + .072 * blue
    stops = [6, 16, 34, 62, 109, 175]
    metal = tone_ramp(luma, stops, [[9, 13, 22], [14, 21, 37], [36, 48, 64],
                                    [57, 74, 93], [84, 106, 127], [133, 157, 176], [201, 214, 219]])
    cloth = tone_ramp(luma, stops, [[20, 21, 21], [38, 33, 26], [64, 53, 35],
                                    [103, 81, 42], [145, 119, 74], [182, 152, 92], [216, 195, 146]])
    warm = np.clip((red - blue - 2) / 14, 0, 1)[:, :, None]
    paint = metal * (1 - warm) + cloth * warm
    # A small continuous component carries low-contrast engraved and fabric detail.
    paint += (.15 * luma - 4)[:, :, None]
    return Image.fromarray(np.uint8(np.clip(paint, 0, 255)))


def build(style):
    cv2.setNumThreads(2)
    pixelated = style == "gritty-pixels"
    stem = "m4-idle-grit" if pixelated else "m4-idle-cel"
    source = [np.array(Image.open(ROOT / f"art/m4/frames/{n}.webp").convert("RGBA").crop(CROP)) for n in NAMES]
    raw = [np.array(Image.open(STUDY / style / f"raw/{n}.webp").convert("RGB").resize(SIZE, Image.Resampling.LANCZOS)) for n in NAMES]
    frames = gritty_frames(source, raw) if pixelated else map(cel_frame, source)
    atlas = Image.new("RGBA", (3 * (SIZE[0] + 2), SIZE[1] + 2))
    review = Image.new("RGBA", (3 * SIZE[0], 3 * SIZE[1]))
    manifest = json.loads((ASSETS / "m4-clips.json").read_text())
    cells = {}
    for i, (src, rgb) in enumerate(zip(source, frames)):
        rgb.putalpha(Image.fromarray(src[:, :, 3]))
        original_index = manifest["clips"]["idle"][i]
        _, _, w, h, left, top = manifest["frames"][original_index]
        x, y = left - CROP[0], top - CROP[1]
        cell = rgb.crop((x, y, x + w, y + h))
        u, v = i * (SIZE[0] + 2) + 1, 1
        atlas.paste(cell, (u, v))
        cells[str(i)] = [u, v]
        review.paste(Image.fromarray(src), (0, i * SIZE[1]))
        review.paste(Image.fromarray(raw[i]), (SIZE[0], i * SIZE[1]))
        review.paste(rgb, (2 * SIZE[0], i * SIZE[1]))
    atlas.save(ASSETS / f"{stem}.webp", lossless=True, exact=True)
    (ASSETS / f"{stem}.json").write_text(json.dumps({"clip": "idle", "cells": cells}, indent=2) + "\n")
    review_dir = ROOT / "public/review/m4-idle" if pixelated else STUDY / style
    review.save(review_dir / "comparison.webp", lossless=True, exact=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("style", nargs="?", default="gritty-pixels", choices=("gritty-pixels", "cel-shaded"))
    build(parser.parse_args().style)
