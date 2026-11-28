"""Prepare the photographed quarry, foliage and sky for the WebGPU range.
Usage: python tools/bake_quarry.py QUARRY_PACK RURAL_AUSTRALIA_PACK JUNKYARD_PACK --gltfpack PATH
Inputs are gen7 assets exports. Requires numpy, OpenCV, OpenEXR, Pillow and gltfpack.
"""

import argparse
import io
import json
import struct
import subprocess
import tempfile
from pathlib import Path

import cv2
import numpy as np
import OpenEXR
from PIL import Image

OUT = Path(__file__).resolve().parents[1] / "public/range"


def albedo(path, size):
    if path.suffix == ".exr":
        channels = OpenEXR.File(str(path)).channels()
        rgb = next(
            value.pixels[:, :, :3]
            for key, value in channels.items()
            if key in ("RGB", "RGBA")
        )
        rgb = cv2.resize(
            rgb.astype("float32"), (size, size), interpolation=cv2.INTER_AREA
        )
        return Image.fromarray(np.uint8(np.clip(rgb, 0, 1) ** (1 / 2.2) * 255))
    with Image.open(path) as source:
        image = source.convert("RGBA")
        image.thumbnail((size, size), Image.Resampling.LANCZOS)
        return image


def photo_model(pack, mesh, name, ratio, tool, scratch):
    simplified = scratch / f"{name}.glb"
    subprocess.run(
        [
            tool,
            "-i",
            str(pack / mesh["file"]),
            "-o",
            str(simplified),
            "-si",
            str(ratio),
            "-sp",
            "-sa",
            "-se",
            "0.045",
            "-kv",
            "-km",
            "-noq",
        ],
        check=True,
    )
    data = simplified.read_bytes()
    length = struct.unpack_from("<I", data, 12)[0]
    doc = json.loads(data[20 : 20 + length])
    blob = bytearray(data[28 + length :])
    doc.update(images=[], textures=[])
    slots = {
        Path(s["json"]).stem: json.loads((pack / s["json"]).read_text())
        for s in mesh["materials"]
    }
    for material in doc["materials"]:
        mapping = slots[material["name"]]["textures"]
        source = next(
            mapping[k]["file"]
            for k in ("Albedo", "BaseColor", "BaseColour", "Base Colour")
            if k in mapping
        )
        img = albedo(pack / source, 768)
        stream = io.BytesIO()
        if slots[material["name"]]["blend_mode"] == "masked":
            material.update(alphaMode="MASK", alphaCutoff=0.32)
            img.save(stream, format="PNG", optimize=True)
            mime = "image/png"
        else:
            img.convert("RGB").save(stream, format="JPEG", quality=85)
            mime = "image/jpeg"
        payload = stream.getvalue()
        view = len(doc["bufferViews"])
        doc["bufferViews"].append(
            dict(buffer=0, byteOffset=len(blob), byteLength=len(payload))
        )
        blob.extend(payload)
        blob.extend(bytes(-len(blob) % 4))
        idx = len(doc["images"])
        doc["images"].append(dict(bufferView=view, mimeType=mime))
        doc["textures"].append(dict(source=idx))
        material["pbrMetallicRoughness"] = dict(
            baseColorTexture=dict(index=idx), metallicFactor=0, roughnessFactor=0.96
        )
        material["doubleSided"] = True
    doc["buffers"][0]["byteLength"] = len(blob)
    info = json.dumps(doc, separators=(",", ":")).encode()
    info += b" " * (-len(info) % 4)
    out = struct.pack("<4sII", b"glTF", 2, 28 + len(info) + len(blob))
    out += (
        struct.pack("<I4s", len(info), b"JSON")
        + info
        + struct.pack("<I4s", len(blob), b"BIN\0")
    )
    (OUT / f"{name}.glb").write_bytes(out + blob)
    print(name, len(blob), flush=True)


def painted_steel(pack):
    rust = albedo(next(pack.rglob("T_Sheet_Metal_Rusty_01_D.exr")), 512)
    rust.convert("L").point(lambda x: min(255, int(72 + x * 1.42))).save(
        OUT / "patina.webp", quality=91
    )
    steel = np.asarray(rust, dtype=np.float32)
    grain = cv2.cvtColor(steel, cv2.COLOR_RGB2GRAY)
    y, x = np.indices(grain.shape)
    radius = np.hypot(x - 255.5, y - 255.5) / 256
    face = np.where(
        (abs(radius - 0.62) < 0.022)[:, :, None], [236, 214, 175], [230, 94, 45]
    )
    # The photographed corrosion breaks up both the paint and its worn rim.
    mottling = np.clip((grain - np.percentile(grain, 55)) * 0.014 + 0.96, 0.48, 1.12)
    wear = np.clip(
        (np.percentile(grain, 12) - grain) * 0.065 + (radius > 0.954) * 0.42, 0, 1
    )
    rng = np.random.default_rng(132)
    for _ in range(80):
        cx, cy = rng.normal(255, 89, 2)
        radius_px = rng.uniform(1.5, 7.8)
        distance = np.hypot(x - cx, (y - cy) * 1.14)
        wear = np.maximum(
            wear,
            np.clip((radius_px - distance + (grain - 100) * 0.021) * 0.81, 0, 0.91),
        )
    rgb = (
        face * mottling[:, :, None] * (1 - wear[:, :, None])
        + (steel * 0.69 + 36) * wear[:, :, None]
    )
    Image.fromarray(np.uint8(np.clip(rgb, 0, 255))).save(
        OUT / "target.webp", quality=93
    )


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("quarry", type=Path)
    parser.add_argument("australia", type=Path)
    parser.add_argument("junkyard", type=Path)
    parser.add_argument("--gltfpack", default="gltfpack")
    args = parser.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as temp:
        for pack, choices in [
            (
                args.quarry,
                [
                    ("ledge", "SM_Qua_Sla_Ledge_Rock_L_01", 0.006),
                    ("shelf", "SM_Qua_Sla_Ledge_Rock_M_03", 0.005),
                    ("boulder", "SM_Qua_Sla_Rock_M_06", 0.004),
                ],
            ),
            (
                args.australia,
                [
                    ("gum", "SM_Tree_M_02", 0.65),
                    ("tussock", "SM_GrassTree_04", 1),
                    ("log", "SM_Log_M_01", 0.20),
                ],
            ),
        ]:
            meshes = {
                Path(m["file"]).stem: m
                for m in json.loads((pack / "index.json").read_text())["meshes"]
            }
            for output, source, ratio in choices:
                photo_model(
                    pack, meshes[source], output, ratio, args.gltfpack, Path(temp)
                )
    painted_steel(args.junkyard)
    gravel = next(args.quarry.rglob("T_Qua_Sla_Ground_Gravel_Rocky_02_D.exr"))
    albedo(gravel, 1024).save(OUT / "gravel.webp", quality=88)
    dirt = next(args.quarry.rglob("T_Qua_Sla_Ground_Tracks_Mud_Rough_01_D.exr"))
    albedo(dirt, 1024).save(OUT / "tracks.webp", quality=88)
    hdr = cv2.imread(
        str(next(args.australia.rglob("HDRI_01.hdr"))), cv2.IMREAD_UNCHANGED
    )
    sky = cv2.resize(hdr, (2048, 1024), interpolation=cv2.INTER_AREA)[:, :, ::-1] * 0.51
    Image.fromarray(np.uint8((sky / (1 + sky)) ** (1 / 2.2) * 255)).save(
        OUT / "sky.webp", quality=89
    )


if __name__ == "__main__":
    main()
