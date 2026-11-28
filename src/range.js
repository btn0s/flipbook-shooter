import * as T from "three/webgpu";

import { loadQuarry } from "./quarry.js";

export async function buildRange(scene, multiplayer = false) {
  const {
    ground: floorMaterial,
    patina,
    targetFace,
    blockers: walls,
    footprints,
  } = await loadQuarry(scene);
  const targets = [],
    obstacles = [];
  const material = (color, map = null) =>
    new T.MeshStandardMaterial({ color, map, roughness: 0.94 });
  const steel = material(0x91867f, patina),
    paint = material(0xdebe87, patina);
  const box = (x, y, z, w, h, d, mat, solid = false) => {
    const mesh = new T.Mesh(new T.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    mesh.userData.surface = mat === steel ? "metal" : "wood";
    if (mat !== paint) walls.push(mesh);
    if (solid) {
      obstacles.push({ x, z, halfX: w / 2, halfZ: d / 2, top: y + h / 2 });
    }
    return mesh;
  };
  scene.fog = new T.FogExp2(0xc3cbd0, 0.013);
  scene.add(new T.HemisphereLight(0xe9f2ff, 0xaca398, 1.77));
  const sun = new T.DirectionalLight(0xffe6c1, 1.85);
  sun.position.set(-15, 23, 7);
  sun.target.position.z = -8;
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, {
    left: -28,
    right: 28,
    top: 27,
    bottom: -27,
    far: 75,
  });
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.025;
  scene.add(sun, sun.target);
  const ground = new T.Mesh(new T.PlaneGeometry(100, 100), floorMaterial);
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
  walls.push(ground);

  // The quarry perimeter contains the range even between separate cliff scans.
  for (const x of [-14.9, 14.9])
    obstacles.push({ x, z: -4, halfX: 0.3, halfZ: 20 });
  for (const z of [-24.3, 15.3])
    obstacles.push({ x: 0, z, halfX: 15, halfZ: 0.3 });

  // Survey paint marks the firing line and individual lanes on the gravel.
  box(0, 0.009, 3.1, 26, 0.014, 0.12, paint);
  for (const x of [-11, -5.5, 0, 5.5, 11]) {
    for (let z = -17; z < 3; z += 3.5)
      box(x, 0.01, z, 0.075, 0.014, 0.6, paint);
  }
  const timber = material(0xa29885, patina);
  for (const z of [7.2, 13.1]) {
    box(0, 3.72, z, 27, 0.31, 0.22, timber);
    for (const x of [-13, -6.5, 6.5, 13])
      box(x, 1.85, z, 0.2, 3.7, 0.2, steel, true);
  }
  for (let x = -13; x <= 13; x += 1.4)
    box(x, 3.96, 10.15, 0.12, 0.22, 6.4, timber);
  box(0, 4.12, 10.15, 27, 0.1, 6.5, steel);
  if (multiplayer) return { targets, walls, obstacles, footprints, patina };
  const plateGeometry = new T.CylinderGeometry(0.72, 0.72, 0.12, 48);
  const plateMaterials = [steel, material(0xffffff, targetFace), steel];
  for (const [x, y, z] of [
    [0, 1.68, -7],
    [-4.1, 2.25, -12],
    [4, 2.15, -10],
    [-8.1, 2.7, -17],
    [8.4, 2.7, -18],
    [0.8, 3.25, -21],
  ]) {
    box(x, y / 2 - 0.16, z + 0.11, 0.14, y - 0.32, 0.14, steel);
    box(x, 0.055, z + 0.12, 0.94, 0.11, 0.58, steel);
    box(x, y - 0.42, z + 0.15, 0.54, 0.09, 0.12, steel);
    const plate = new T.Mesh(plateGeometry, plateMaterials);
    plate.rotation.x = Math.PI / 2;
    plate.position.set(x, y, z);
    plate.castShadow = true;
    scene.add(plate);
    targets.push(plate);
  }
  return { targets, walls, obstacles, footprints };
}
