import * as T from "three/webgpu";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { abs, mix, positionWorld, sin, smoothstep, texture } from "three/tsl";

function groundMaterial(gravel, tracks) {
  const ground = new T.MeshStandardNodeMaterial({ roughness: 1 });
  const p = positionWorld.xz;
  const track = texture(tracks, p.mul(0.21));
  const stone = texture(gravel, p.mul(0.29));
  const macro = texture(gravel, p.mul(0.039)).r;
  const distance = abs(p.x.add(sin(p.y.mul(0.11)).mul(1.7)).sub(1.1));
  const shoulder = smoothstep(1.2, 5.5, distance.add(macro.mul(4)));
  ground.colorNode = mix(
    track.rgb,
    stone.rgb,
    shoulder.mul(0.78).add(0.12),
  ).mul(macro.mul(0.48).add(0.94));
  return ground;
}

// A ground-level convex outline is sufficient for walking. Shots use the scan triangles.
function convexOutline(points) {
  const sorted = points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  function half(list) {
    const hull = [];
    for (const p of list) {
      while (hull.length >= 2) {
        const [a, b] = hull.slice(-2);
        if ((b[0] - a[0]) * (p[1] - a[1]) > (b[1] - a[1]) * (p[0] - a[0]))
          break;
        hull.pop();
      }
      hull.push(p);
    }
    return hull.slice(0, -1);
  }
  return [...half(sorted), ...half(sorted.reverse())];
}

async function loadScan(name) {
  const { scene } = await new GLTFLoader().loadAsync("/range/" + name + ".glb");
  scene.updateMatrixWorld(true);
  const box = new T.Box3().setFromObject(scene),
    size = box.getSize(new T.Vector3());
  const center = box.getCenter(new T.Vector3());
  const parts = [],
    base = [];
  scene.traverse((part) => {
    if (!part.isMesh) return;
    const geo = part.geometry;
    geo.applyMatrix4(part.matrixWorld);
    geo.translate(-center.x, -box.min.y, -center.z);
    geo.scale(1 / size.x, 1 / size.y, 1 / size.z);
    const pos = geo.getAttribute("position");
    if (["ledge", "boulder", "shelf", "log"].includes(name)) {
      for (let i = 0; i < pos.count; i++) {
        if (pos.getY(i) < 0.5) base.push([pos.getX(i), pos.getZ(i)]);
      }
    }
    part.material.roughness = 0.94;
    if (part.material.alphaTest > 0) {
      part.material.alphaTest = 0.34;
      part.material.alphaToCoverage = true;
    }
    parts.push({ geometry: geo, material: part.material });
  });
  return { name, parts, outline: convexOutline(base) };
}

export async function loadQuarry(scene) {
  const loader = new T.TextureLoader();
  async function photo(name, repeat = false) {
    const map = await loader.loadAsync("/range/" + name + ".webp");
    map.colorSpace = T.SRGBColorSpace;
    if (repeat) {
      map.wrapS = map.wrapT = T.RepeatWrapping;
      map.anisotropy = 4;
    }
    return map;
  }
  const names = ["ledge", "boulder", "shelf", "log", "gum", "tussock"];
  const [gravel, tracks, sky, patina, targetFace, ...scans] = await Promise.all(
    [
      photo("gravel", true),
      photo("tracks", true),
      photo("sky"),
      photo("patina"),
      photo("target"),
      ...names.map(loadScan),
    ],
  );
  sky.mapping = T.EquirectangularReflectionMapping;
  scene.background = sky;
  scene.backgroundRotation.y = 0.72;

  const placements = Object.fromEntries(names.map((n) => [n, []]));
  const add = (kind, x, y, z, w, h, d, angle = 0) =>
    placements[kind].push({ x, y, z, w, h, d, angle });
  // Exposed working face, spoil piles and a higher ridge beyond the pit.
  for (let i = 0; i < 7; i++) {
    const x = -29 + i * 9.1,
      t = Math.sin(i * 1.81);
    add("ledge", x, -1.15, -29 + 2 * t, 13.6, 7 + 2.2 * t, 8.4, t * 0.42);
    add(
      "shelf",
      x + 1,
      -0.45,
      -23.9 + t * 1.35,
      9.1,
      2 + 0.65 * t,
      4.2,
      2.4 + i * 0.84,
    );
    add(
      "boulder",
      x + 1,
      1.55,
      -36 - (i % 3) * 2,
      15,
      9 + 3 * Math.cos(i * 1.7),
      10,
      i * 0.89,
    );
  }
  for (let i = 0; i < 9; i++) {
    const x = -62 + i * 15;
    add(
      "shelf",
      x,
      -2,
      -56 + Math.sin(i * 3) * 4,
      28,
      12 + 6 * Math.sin(i * 0.93),
      20,
      i * 1.4,
    );
  }
  for (const side of [-1, 1]) {
    for (let i = 0; i < 7; i++) {
      const z = -23 + i * 6.4,
        lift = Math.sin(i * 2.4 + side);
      add(
        "ledge",
        side * (18.6 + lift),
        -0.7,
        z,
        9.5,
        5.1 + 1.75 * lift,
        7.2,
        -side * 1.55 + lift * 0.22,
      );
      add(
        "shelf",
        side * (15.6 + lift),
        -0.5,
        z + 1.4,
        5.1 + lift,
        2.4 + lift,
        3.5,
        i * 1.2,
      );
      if (i % 2 === 0)
        add(
          "gum",
          side * (19.8 + lift),
          1.8,
          z - 2,
          8.2,
          10.5 + lift,
          8,
          i * 0.74,
        );
    }
    add("ledge", side * 9, -1.1, 20, 18, 5.2, 7.5, Math.PI + side * 0.34);
  }
  add("boulder", -11.7, -0.45, -16.7, 5.1, 3.9, 3.3, -0.42);
  add("shelf", 6.4, -0.12, -12.8, 3.8, 1.24, 2.45, 0.31);
  add("log", -7.7, -0.09, -8.7, 5.1, 0.83, 1.42, -0.28);
  add("log", -7.9, -0.13, -7.75, 4.6, 0.67, 1.12, -0.18);
  add("gum", -12.8, -0.25, 2.2, 8.8, 8.7, 8.3, 0.47);
  add("gum", 12.6, -0.15, -10.6, 6.4, 7.8, 6.1, -1);
  add("gum", 8.6, 0.12, -26.7, 8.1, 10.8, 8.5, -2);
  add("gum", -11.5, 3, -32.3, 9.5, 12, 9.5, -0.85);
  add("gum", -4.1, 1.4, -36, 6, 8, 6, 1.1);

  // Stable clumps of ground cover along the verge, leaving the plate lanes clear.
  let seed = 1701;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  function grass(x, z, s) {
    add(
      "tussock",
      x,
      -0.045,
      z,
      s * (0.9 + random() * 0.23),
      s * (0.52 + random() * 0.24),
      s,
      random() * 6.28,
    );
  }
  for (let i = 0; i < 85; i++) {
    const side = i % 2 ? 1 : -1,
      x = side * (9.2 + random() * 5.9),
      z = -23 + random() * 37;
    const scale = 0.46 + random() * 1.05;
    grass(x, z, scale);
    if (i % 3 === 0) grass(x + 0.48, z + 0.32, scale * 0.62);
    if (i % 5 === 0)
      add(
        "boulder",
        x + 0.3,
        -0.17,
        z - 1.2,
        scale * 1.46,
        scale * 0.67,
        scale * 1.1,
        random() * 6,
      );
  }
  for (let i = 0; i < 24; i++)
    grass(-12 + random() * 24, -21 - random() * 3, 0.6 + random());
  for (const [x, z] of [
    [-6, -8],
    [-8.4, -7.4],
    [7.5, -12.4],
    [5.1, -13.6],
  ])
    grass(x, z, 0.8);

  const blockers = [],
    footprints = [];
  const transform = new T.Object3D();
  for (const { name, parts, outline } of scans) {
    const items = placements[name];
    const batches = parts.map(({ geometry, material }) => {
      const mesh = new T.InstancedMesh(geometry, material, items.length);
      mesh.userData.surface = name === "log" || name === "gum" ? "wood" : "stone";
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
      if (outline.length || (name === "gum" && !material.alphaTest))
        blockers.push(mesh);
      return mesh;
    });
    items.forEach(({ x, y, z, w, h, d, angle }, i) => {
      transform.position.set(x, y, z);
      transform.rotation.y = angle;
      transform.scale.set(w, h, d);
      transform.updateMatrix();
      for (const mesh of batches) mesh.setMatrixAt(i, transform.matrix);
      if (name === "gum" && y <= 0.3) {
        const radius = 0.032 * w;
        const pts = Array.from({ length: 8 }, (_, j) => [
          x + radius * Math.cos((j * Math.PI) / 4),
          z + radius * Math.sin((j * Math.PI) / 4),
        ]);
        footprints.push({
          pts, top:y+h,
          minX: x - radius,
          maxX: x + radius,
          minZ: z - radius,
          maxZ: z + radius,
        });
      }
      if (
        outline.length &&
        y <= 0.3 &&
        y + h > 0.3 &&
        Math.abs(x) < 19 &&
        z > -26 &&
        z < 17
      ) {
        const pts = outline.map(([a, b]) => [
          x + Math.cos(angle) * a * w + Math.sin(angle) * b * d,
          z - Math.sin(angle) * a * w + Math.cos(angle) * b * d,
        ]);
        const xs = pts.map((p) => p[0]),
          zs = pts.map((p) => p[1]);
        footprints.push({
          pts, top:y+h,
          minX: Math.min(...xs),
          maxX: Math.max(...xs),
          minZ: Math.min(...zs),
          maxZ: Math.max(...zs),
        });
      }
    });
    for (const mesh of batches) mesh.computeBoundingSphere();
  }
  return {
    ground: groundMaterial(gravel, tracks),
    patina,
    targetFace,
    blockers,
    footprints,
  };
}
export function touchesFootprint(x, z, r, shape) {
  if (
    x < shape.minX - r ||
    x > shape.maxX + r ||
    z < shape.minZ - r ||
    z > shape.maxZ + r
  )
    return false;
  const pts = shape.pts;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [ax, az] = pts[i],
      [bx, bz] = pts[j],
      dx = bx - ax,
      dz = bz - az;
    const t = Math.max(
      0,
      Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)),
    );
    if ((x - ax - t * dx) ** 2 + (z - az - t * dz) ** 2 < r * r) return true;
    if (az > z !== bz > z && x < ax + ((z - az) * dx) / dz) inside = !inside;
  }
  return inside;
}
