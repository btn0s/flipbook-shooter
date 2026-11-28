"""Pack authored RGBA exposures without synthesizing in-between images.

Usage: python tools/bake_poses.py
Requires Pillow. Each source image is a registered 16:9 exposure on transparent
background. Repeated exposures are stored once, including across transitions.
"""
import json
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
ART = ROOT / 'art' / 'poses'
MEDIA = ROOT / 'public' / 'media'
PAGE_SIZE = 4

def pack(weapon, timings, output):
    exposures = list(dict.fromkeys(name for frames in timings.values() for name in frames))
    frames = {}
    for start in range(0, len(exposures), PAGE_SIZE):
        names = exposures[start:start + PAGE_SIZE]
        cells = []
        for name in names:
            image = Image.open(ART / weapon / (name + '.webp')).convert('RGBA')
            bounds = image.getchannel('A').getbbox()
            if bounds is None:
                raise ValueError(f'Empty exposure in {weapon}/{name}')
            cells.append((name, image.crop(bounds), bounds))
        w = max(cell.width for _, cell, _ in cells)
        h = max(cell.height for _, cell, _ in cells)
        sheet = Image.new('RGBA', (2*w, ((len(cells)+1)//2)*h))
        for i,(name,cell,bounds) in enumerate(cells):
            x,y = (i%2)*w,(i//2)*h
            sheet.paste(cell,(x,y))
            frames[name] = [start//PAGE_SIZE,x,y,cell.width,cell.height,*bounds[:2]]
        sheet.save(output / f'{weapon}-{start//PAGE_SIZE}.webp', quality=93, method=5)
    return {'pages': (len(exposures)+PAGE_SIZE-1)//PAGE_SIZE, 'frames': frames, 'states': timings}

def build(output=MEDIA):
    output.mkdir(parents=True,exist_ok=True)
    graph = {}
    for weapon in ('m4','m1911','ak','pm'):
        exposures = json.loads((ART / weapon / 'clips.json').read_text())
        graph[weapon] = pack(weapon,exposures,output)
    (output/'poses.json').write_text(json.dumps(graph,separators=(',',':'))+'\n')

if __name__ == '__main__':
    build()
