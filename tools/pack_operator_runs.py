"""Key and register whole-body run exposures. Each row of an edit is one facing."""
import argparse
import json
from pathlib import Path

import numpy as np
from PIL import Image
from pack_operators import CELL, ROOT, cut_sheet


def pack(artifacts):
    recipe = json.loads((ROOT / "art/operators/runs.json").read_text())
    for team, kits in recipe["teams"].items():
        atlas = Image.new("RGBA", (CELL * 8, CELL * 12))
        for kit_index, kit in enumerate(recipe["kits"]):
            for pair, sheet in enumerate(kits[kit]):
                source = next(artifacts.glob(f"**/{sheet['job']}/image-01.png"))
                poses = cut_sheet(source, (4, 2))
                for row in range(2):
                    facing = 2 * pair + row
                    cycle = poses[row*4:row*4+4]
                    # Use a single scale across the whole stride. The contact
                    # exposures set body height; a lifted boot stays lifted.
                    y = sheet["headY"][row*4:row*4+4]
                    scale = (208 - np.mean(y[::2])) / np.mean([p.height for p in cycle[::2]])
                    for phase, pose in enumerate(cycle):
                        pose = pose.resize((round(pose.width*scale), round(pose.height*scale)), Image.Resampling.LANCZOS)
                        alpha = np.asarray(pose.getchannel("A"))
                        # Register the belt, never the variable extremities.
                        xs = np.where(alpha[round(.43*pose.height):round(.51*pose.height)] > 140)[1]
                        pivot = round(float(np.median(xs)))
                        cell = Image.new("RGBA", (CELL, CELL))
                        top = y[phase] if phase % 2 else 208 - pose.height
                        cell.alpha_composite(pose, (108 - pivot, top))
                        atlas.paste(cell, (facing * CELL, (kit_index * 4 + phase)*CELL))
        atlas.save(ROOT / f"public/operators/{team}-run.webp", method=6, quality=91, alpha_quality=100)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("artifacts", type=Path)
    pack(parser.parse_args().artifacts)
