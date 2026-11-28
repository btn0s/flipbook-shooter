"""Bake Python's credited AKM take into the range. Pass the source 60 fps video."""
import argparse
import json
import subprocess
from pathlib import Path

import cv2
import numpy as np
from PIL import Image

from pack_flipbooks import Exposure, OUTPUT, ROOT, write_atlas

SOURCE = ROOT / 'art/akm/sources.json'
SIZE = (960, 540)


def extract(video, frame_ids):
    ids = sorted(set(frame_ids))
    select = '+'.join(f'eq(n\\,{frame})' for frame in ids)
    raw = subprocess.check_output(['ffmpeg', '-v', 'error', '-i', str(video), '-vf',
                                  f'select={select},scale=960:540:flags=lanczos',
                                  '-fps_mode', 'passthrough', '-pix_fmt', 'rgb24', '-f', 'rawvideo', '-'])
    frames = np.frombuffer(raw, np.uint8).reshape(-1, 540, 960, 3)
    return dict(zip(ids, frames, strict=True))


def cutout(rgb, sky_boundary=None):
    r, g, b = rgb.astype(np.int16).transpose(2, 0, 1)
    y, x = np.indices(r.shape)
    # Cloud interiors can be gray. Use the photographed foreground's warmer
    # color, its dark materials, and its position below the open sky.
    # Locate the upper edge separately on each exposure. The reload rises well
    # above the idle pose. A fixed sky cutoff slices through its muzzle.
    central_dark = (x > 340) & (x < 700) & (g < 65) & (b < r + 23)
    dark_rows = np.flatnonzero(central_dark.sum(axis=1) >= 2)
    lower = y >= max(0, int(dark_rows[0]) - 18) if dark_rows.size else np.ones(r.shape, bool)
    possible = lower & (b < r + 22) & (g < 165)
    seed = np.where(possible, cv2.GC_PR_FGD, cv2.GC_PR_BGD).astype(np.uint8)
    seed[lower & (b < r + 10) & (g < 73)] = cv2.GC_FGD
    seed[(b > r + 33) | (g > 192) | ~lower] = cv2.GC_BGD
    seed[(x < 180) & (y < 320)] = cv2.GC_BGD
    if sky_boundary:
        # In these two exposures a gray cloud joins the sleeve at its outer edge.
        px, py = np.array(sky_boundary).T
        seed[(x < px[-1]) & (y < np.interp(x, px, py))] = cv2.GC_BGD
    cv2.grabCut(rgb, seed, None, np.zeros((1,65)), np.zeros((1,65)), 3, cv2.GC_INIT_WITH_MASK)
    coarse = seed % 2
    _, labels, stats, _ = cv2.connectedComponentsWithStats(coarse)
    valid = (stats[:, 4] > 30) & ((stats[:, 1] + stats[:, 3] >= 538) | (stats[:, 0] == 0))
    dark_count = np.bincount(labels.ravel(), weights=(g < 68).ravel(), minlength=len(stats))
    valid &= dark_count > 12
    valid[0] = False
    alpha = cv2.GaussianBlur(np.uint8(valid[labels]) * 255, (3, 3), .55)
    return Image.fromarray(np.dstack((np.where(alpha[:, :, None] > 0, rgb, 0), alpha)))


def register_ads(image, sight):
    # Scale about the bottom edge to bring the photographed sight to the reticle
    # without lifting the sleeve off the bottom of the viewport.
    x, y = sight
    scale = (540 - 270) / (540 - y)
    inv = 1 / scale
    matrix = (inv, 0, x - 480 * inv, 0, inv, y - 270 * inv)
    return image.transform(SIZE, Image.Transform.AFFINE, matrix, Image.Resampling.BICUBIC)


def build(video, review):
    cv2.setNumThreads(2)
    recipe = json.loads(SOURCE.read_text())
    names = list(recipe['frames'])
    photos = extract(video, recipe['frames'].values())
    exposures = []
    board = Image.new('RGB', (5*220, ((len(names)+4)//5)*124), '#706c61')
    for i, name in enumerate(names):
        image = cutout(photos[recipe['frames'][name]], recipe['skyBoundary'].get(name))
        if name in recipe['sights']:
            image = register_ads(image, recipe['sights'][name])
        bounds = image.getchannel('A').getbbox()
        if not bounds:
            raise ValueError(f'Empty exposure {name}')
        exposures.append(Exposure(image.crop(bounds), bounds))
        preview = image.resize((220,124),Image.Resampling.LANCZOS)
        board.paste(preview, (i%5*220,i//5*124), preview)
    if review:
        board.save(review)
    reload_poses = [n for n in names if n.startswith('r')]
    draw = [n for n in names if n.startswith('d')]
    poses = dict(idle=['hip','hip-mid','breath','hip-mid'], fire=['kick','hip'],
                 raise_=['lift1','lift2','lift3','lift4'], ads=['aim','aim-mid','aim-b','aim-mid'],
                 adsFire=['aim-kick','aim'], reload=['hip',*reload_poses,'hip'], draw=[None,*draw])
    poses['raise'] = poses.pop('raise_')
    poses['lower'] = poses['raise'][::-1]
    poses['holster'] = poses['draw'][::-1]
    clips = {k:[None if n is None else names.index(n) for n in seq] for k,seq in poses.items()}
    ms = dict(idle=200, ads=200, fire=60, adsFire=60, reload=140, draw=38, holster=38, lower=65)
    ms['raise'] = ms['lower']
    holds = {k:[ms[k]]*len(seq) for k,seq in clips.items()}
    frame_cells = write_atlas('akm', exposures)
    (OUTPUT/'akm-clips.json').write_text(json.dumps(dict(canvas=SIZE,frames=frame_cells,
            clips=clips,holdsMs=holds), indent=2)+'\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('video',type=Path)
    parser.add_argument('--review',type=Path)
    args = parser.parse_args()
    build(args.video,args.review)
