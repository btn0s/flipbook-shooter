"""Bake Switchyard scenery from the train-yard asset export.

python tools/bake_maps.py FAB_CACHE --gltfpack PATH
Uses the dependencies listed in bake_quarry.py. Shared albedos stream once per map.
"""
import argparse
import json
import struct
import subprocess
import tempfile

from pathlib import Path

from bake_quarry import albedo

ROOT = Path(__file__).resolve().parents[1] / "public/maps"
PACKS = {
    "train-yard": {
        "coach": "SM_tr_wagon_01", "cab": "SM_tr_wagon_end_01_cabin",
        "bogie": "SM_tr_trolley_01", "wheel": "SM_tr_wheels_01",
        "track": "SM_rails_10m", "drums": "SM_barrel_set_01",
        "brickworks": "SM_build_vista_02", "mill": "SM_build_vista_04",
        "stack": "SM_chimney_01", "tank": "SM_barrel_vista_02",
        "gate": "SM_large_doors_03", "fence": "SM_concrete_fence_01",
        "pylon": "SM_pillar_01", "window": "SM_window_02",
    },
}
KEYS = ["Albedo", "T_Train_Body_D", "DiffuseTexture", "Diffuse", "Diffuse A"]


def bake(pack, mesh, dest, name, tool, scratch):
    src = pack / mesh["file"]
    with src.open("rb") as f:
        f.seek(12)
        size, _ = struct.unpack("<II", f.read(8))
        doc = json.loads(f.read(size))
    tris = sum(doc["accessors"][p["indices"]]["count"] // 3 for m in doc["meshes"] for p in m["primitives"])
    out = scratch / (name + ".glb")
    subprocess.run([tool, "-i", str(src), "-o", str(out), "-si", str(min(1, 2800 / tris)),
                    "-se", "0.04", "-sp", "-sa", "-kv", "-km", "-noq"], check=True, stdout=subprocess.DEVNULL)
    raw = out.read_bytes()
    size = struct.unpack_from("<I", raw, 12)[0]
    doc = json.loads(raw[20:20 + size])
    if any("TEXCOORD_0" not in prim["attributes"] for mesh in doc["meshes"] for prim in mesh["primitives"]):
        raise ValueError(f"Missing atlas coordinates in {name}")
    binary = raw[20 + size:]
    slots = {Path(s["json"]).stem: json.loads((pack / s["json"]).read_text()) for s in mesh["materials"] if s["json"]}
    doc.update(images=[], textures=[], samplers=[{"wrapS": 10497, "wrapT": 10497}])
    for mat in doc["materials"]:
        meta = slots[mat["name"]]
        tex = meta["textures"]
        src = pack / next(tex[k]["file"] for k in KEYS if k in tex and tex[k]["file"])
        target = dest / (src.stem.lower() + ".jpg")
        if not target.exists():
            albedo(src, 768).convert("RGB").save(target, quality=85)
        idx = len(doc["images"])
        doc["images"].append({"uri": target.name})
        doc["textures"].append({"source": idx, "sampler": 0})
        mat.update(doubleSided=True, pbrMetallicRoughness={"baseColorTexture": {"index": idx},
                   "roughnessFactor": 0.96, "metallicFactor": 0})
        mat.pop("alphaMode", None)
    info = json.dumps(doc, separators=(",", ":")).encode()
    info += b" " * (-len(info) % 4)
    out = struct.pack("<4sIIII", b"glTF", 2, 20 + len(info) + len(binary), len(info), 0x4E4F534A)
    (dest / (name + ".glb")).write_bytes(out + info + binary)
    print(name, flush=True)


if __name__ == "__main__":
    cli = argparse.ArgumentParser()
    cli.add_argument("cache", type=Path)
    cli.add_argument("--gltfpack", default="gltfpack")
    args = cli.parse_args()
    with tempfile.TemporaryDirectory() as scratch:
        for prefix, meshes in PACKS.items():
            pack = next(args.cache.glob(prefix + "-*"))
            dest = ROOT / prefix
            dest.mkdir(parents=True, exist_ok=True)
            index = {Path(m["file"]).stem: m for m in json.loads((pack / "index.json").read_text())["meshes"]}
            for name, asset in meshes.items():
                bake(pack, index[asset], dest, name, args.gltfpack, Path(scratch))
            albedo(next(pack.rglob("T_Ground_01_D.png")), 768).convert("RGB").save(dest / "ground.jpg", quality=89)
            albedo(next(pack.rglob("T_Brick_Wall_01_D.png")), 768).convert("RGB").save(dest / "brick.jpg", quality=88)
