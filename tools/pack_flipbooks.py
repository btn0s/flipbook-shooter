"""Pack the photographed 1911 and M4 exposures into their registered GPU atlases."""

import json
from dataclasses import dataclass
from itertools import accumulate
from pathlib import Path

from PIL import Image, ImageChops

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / "art/reload-study/qa"
OUTPUT = ROOT / "src/assets"


@dataclass
class Exposure:
    pixels: Image.Image
    bounds: tuple


def write_atlas(weapon, exposures):
    # One transparent pixel around each cell isolates spatial texture filtering.
    cell_w = max(frame.pixels.width for frame in exposures) + 2
    cell_h = max(frame.pixels.height for frame in exposures) + 2
    columns = 4
    rows = (len(exposures) + columns - 1) // columns
    sheet = Image.new("RGBA", (columns * cell_w, rows * cell_h))
    frames = []
    for index, frame in enumerate(exposures):
        x = index % columns * cell_w + 1
        y = index // columns * cell_h + 1
        sheet.paste(frame.pixels, (x, y))
        frames.append([x, y, *frame.pixels.size, *frame.bounds[:2]])

    OUTPUT.mkdir(exist_ok=True)
    atlas = OUTPUT / f"{weapon}-atlas.webp"
    sheet.save(atlas, lossless=True, exact=True)
    with Image.open(atlas) as saved:
        if ImageChops.difference(sheet, saved.convert("RGBA")).getbbox(alpha_only=False):
            raise ValueError("Atlas failed lossless round-trip")
    return frames


def build():
    exposures = []
    slots = {}
    clips = {}

    def store(rgba):
        bounds = rgba.getchannel("A").getbbox()
        if not bounds:
            raise ValueError("Empty flipbook exposure")
        pixels = rgba.crop(bounds)
        # Animated WebP can retain stale RGB underneath zero alpha.
        clear = pixels.getchannel("A").point(lambda a: 255 if a == 0 else 0)
        pixels.paste((0, 0, 0, 0), mask=clear)
        key = (bounds, pixels.tobytes())
        if key not in slots:
            slots[key] = len(exposures)
            exposures.append(Exposure(pixels, bounds))
        return slots[key]

    for state in ("idle", "fire", "reload"):
        path = SOURCE / f"1911-{state}-5fps-transparent.webp"
        clips[state] = []
        with Image.open(path) as animation:
            for index in range(animation.n_frames):
                animation.seek(index)
                rgba = animation.convert("RGBA")
                if rgba.size != (960, 540) or animation.info["duration"] != 200:
                    raise ValueError(f"Unexpected registration or timing in {path} frame {index}")
                clips[state].append(store(rgba))

    ads = ROOT / "art/1911-ads"
    poses = {}
    for name in ("lift1", "lift2", "lift3", "aim", "aim-mid", "aim-b", "aim-kick"):
        with Image.open(ads / f"{name}.webp") as image:
            poses[name] = store(image.convert("RGBA"))
    clips["raise"] = [poses[name] for name in ("lift1", "lift2", "lift3")]
    clips["lower"] = list(reversed(clips["raise"]))
    clips["ads"] = [poses[name] for name in ("aim", "aim-mid", "aim-b", "aim-mid")]
    clips["adsFire"] = [poses["aim-kick"], poses["aim"]]

    draw = {}
    for source_frame in (57, 59, 61, 63, 65):
        with Image.open(ROOT / "art/1911-sprint" / f"{source_frame}.webp") as image:
            draw[source_frame] = store(image.convert("RGBA"))
    with Image.open(ROOT / "art/1911-sprint/54.webp") as image:
        tip = store(image.convert("RGBA"))
    clips["holster"] = [draw[i] for i in (65, 63, 61, 59, 57)] + [tip, None]
    clips["draw"] = clips["holster"][::-1]

    frames = write_atlas("1911", exposures)
    # The middle cut in reload-holds.html, authored on a 30 fps timeline.
    reload_ticks = [3, 4, 4, 5, 5, 5, 5, 6, 6, 5, 5, 4, 3, 3]
    if len(reload_ticks) != len(clips["reload"]):
        raise ValueError("Reload timing must cover every exposure")
    holds_ms = {state: [200] * len(sequence) for state, sequence in clips.items()}
    for state in ("raise", "lower"):
        holds_ms[state] = [80] * len(clips[state])
    holds_ms["fire"] = holds_ms["adsFire"] = [40, 40]
    holds_ms["holster"] = [32] * len(clips["holster"])
    holds_ms["draw"] = holds_ms["holster"][::-1]
    # Round cumulative boundaries so individual holds never accumulate drift.
    boundaries = [round(tick * 1000 / 30) for tick in accumulate(reload_ticks, initial=0)]
    holds_ms["reload"] = [end - start for start, end in zip(boundaries, boundaries[1:])]
    data = dict(canvas=[960, 540], holdsMs=holds_ms, frames=frames, clips=clips)
    (OUTPUT / "1911-clips.json").write_text(json.dumps(data, indent=2) + "\n")


def build_m4():
    root = ROOT / "art/m4/frames"
    poses = {
        "idle": ["hip", "hip-mid", "breath", "hip-mid"],
        "fire": ["kick", "hip"],
        "raise": ["lift1", "lift2", "lift3"],
        "ads": ["aim", "aim-mid", "aim-b", "aim-mid"],
        "adsFire": ["aim-kick", "aim"],
        "holster": ["turn1", "turn2", "turn3", "carry1", "carry2", "carry3", "carry4", "carry5", "tip"],
        "reload": ["hip", *[f"reload-{n:02}" for n in range(1, 16)], "hip"],
    }
    poses["lower"] = poses["raise"][::-1]
    names = list(dict.fromkeys(name for sequence in poses.values() for name in sequence))
    clips = {state: [names.index(name) for name in seq] for state, seq in poses.items()}
    exposures = []
    for name in names:
        with Image.open(root / f"{name}.webp") as image:
            if image.size != (960, 540):
                raise ValueError(f"Bad M4 registration in {name}")
            bounds = image.getchannel("A").getbbox()
            exposures.append(Exposure(image.crop(bounds), bounds))
    clips["holster"].append(None)
    clips["draw"] = clips["holster"][::-1]
    frames = write_atlas("m4", exposures)
    hold = {"idle": 200, "ads": 200, "raise": 80, "lower": 80,
            "reload": 145, "holster": 32, "draw": 32}
    holds = {state: [hold[state]] * len(seq) for state, seq in clips.items() if state in hold}
    holds["fire"] = holds["adsFire"] = [50, 70]
    data = dict(canvas=[960, 540], holdsMs=holds, frames=frames, clips=clips)
    (OUTPUT / "m4-clips.json").write_text(json.dumps(data, indent=2) + "\n")


if __name__ == "__main__":
    build()
    build_m4()
