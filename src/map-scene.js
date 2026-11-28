import * as T from "three/webgpu";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import { tracks } from "./foley.js";
import { mapObstacles } from "./walk-surfaces.js";
import { panelView } from "./panel-view.js";
import { useRadius } from "./arena.js";

const turn = Math.PI / 2;
const yardAssets =
  "coach cab bogie wheel track drums brickworks mill stack tank gate fence pylon window".split(
    " ",
  );

async function model(loader, url) {
  const { scene } = await loader.loadAsync(url);
  scene.updateMatrixWorld(true);
  const bounds = new T.Box3().setFromObject(scene);
  const size = bounds.getSize(new T.Vector3()),
    center = bounds.getCenter(new T.Vector3());
  const parts = [];
  scene.traverse((node) => {
    if (!node.isMesh) return;
    const geo = node.geometry.clone().applyMatrix4(node.matrixWorld);
    geo.translate(-center.x, -bounds.min.y, -center.z);
    geo.scale(1 / size.x, 1 / size.y, 1 / size.z);
    parts.push({ geo, mat: node.material });
  });
  return parts;
}

async function photo(url, tiles = true) {
  const map = await new T.TextureLoader().loadAsync(url);
  map.colorSpace = T.SRGBColorSpace;
  if (tiles) {
    map.wrapS = map.wrapT = T.RepeatWrapping;
    map.anisotropy = 4;
  }
  return map;
}

function lighting(scene, sky) {
  sky.mapping = T.EquirectangularReflectionMapping;
  scene.background = sky;
  scene.backgroundRotation.y = 0.4;
  scene.backgroundIntensity = 0.85;
  scene.fog = new T.FogExp2(
    0xa6b1ae,
    0.015,
  );
  scene.add(
    new T.HemisphereLight(
      0xdce6ee,
      0x8a8274,
      1.45,
    ),
  );
  const sun = new T.DirectionalLight(
    0xffe8d1,
    1.85,
  );
  sun.position.set(24, 21, 14);
  sun.castShadow = true;
  Object.assign(sun.shadow.camera, {
    left: -39,
    right: 39,
    top: 39,
    bottom: -39,
    far: 105,
  });
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.025;
  scene.add(sun, sun.target);
}

// Accumulate repeated scanned props and draw each material in one batch.
function propBatch(scene, models, walls) {
  const sets = new Map();
  const dummy = new T.Object3D();
  function put(name, x, y, z, w, h, d, yaw = 0, tint = 0xffffff, pitch = 0) {
    if (!sets.has(name)) sets.set(name, []);
    dummy.position.set(x, y, z);
    dummy.scale.set(w, h, d);
    dummy.rotation.set(pitch, yaw, 0, "YXZ");
    dummy.updateMatrix();
    sets.get(name).push([dummy.matrix.clone(), new T.Color(tint)]);
  }
  function flush() {
    for (const [name, items] of sets)
      for (const { geo, mat } of models[name]) {
        const mesh = new T.InstancedMesh(geo, mat, items.length);
        items.forEach(([matrix, color], i) => {
          mesh.setMatrixAt(i, matrix);
          mesh.setColorAt(i, color);
        });
        mesh.castShadow = mesh.receiveShadow = true;
        mesh.userData.surface = [
          "coach",
          "cab",
          "wheel",
          "bogie",
          "drums",
          "track",
          "gate",
          "pylon",
          "tank",
        ].includes(name)
          ? "metal"
          : "stone";
        scene.add(mesh);
        walls.push(mesh);
      }
  }
  return { put, flush };
}

function makeBuilder(scene, walls, plaster, normal) {
  const materials = new Map();
  const batches = new Map();
  function box(x, base, z, w, h, d, color, map = null, tile = 2.7, surface = "stone") {
    const key = surface + "-" + color + "-" + (map?.uuid || "");
    if (!materials.has(key))
      materials.set(
        key,
        new T.MeshStandardMaterial({
          color,
          map,
          roughness: 0.97,
          normalMap: map === plaster ? normal : null,
          normalScale: new T.Vector2(0.46, -0.46),
        }),
      );
    const geo = new T.BoxGeometry(w, h, d);
    const uv = geo.attributes.uv;
    for (let f = 0; map && tile && f < 6; f++) {
      const sx = f < 2 ? d : w,
        sy = f === 2 || f === 3 ? d : h;
      for (let j = 0; j < 4; j++) {
        const i = f * 4 + j;
        uv.setXY(
          i,
          (uv.getX(i) * sx) / tile + x * 0.11,
          (uv.getY(i) * sy) / tile + z * 0.13,
        );
      }
    }
    geo.translate(x, base + h / 2, z);
    if (!batches.has(key)) batches.set(key, []);
    batches.get(key).push(geo);
  }
  function flush() {
    for (const [key, geometries] of batches) {
      const mesh = new T.Mesh(mergeGeometries(geometries), materials.get(key));
      mesh.userData.surface = key.split("-")[0];
      mesh.castShadow = mesh.receiveShadow = true;
      scene.add(mesh);
      walls.push(mesh);
    }
  }
  return { box, flush };
}

function cable(scene, a, b, sag, radius = 0.025) {
  const start = new T.Vector3(...a),
    end = new T.Vector3(...b);
  const mid = start.clone().lerp(end, 0.5);
  mid.y -= sag;
  const curve = new T.QuadraticBezierCurve3(start, mid, end);
  const mesh = new T.Mesh(
    new T.TubeGeometry(curve, 12, radius, 4, false),
    new T.MeshStandardMaterial({ color: 0x3e382b }),
  );
  scene.add(mesh);
}

function sign(scene, label, sub, x, y, z, w, h, angle, market) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = Math.round((512 * h) / w);
  const ctx = canvas.getContext("2d"),
    ch = canvas.height;
  ctx.fillStyle = market ? "#733f2e" : "#314b4b";
  ctx.fillRect(0, 0, 512, ch);
  ctx.strokeStyle = "#cdbf98";
  ctx.lineWidth = 3;
  ctx.strokeRect(8, 8, 496, ch - 16);
  ctx.fillStyle = "#eadbc1";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.font =
    "bold " + Math.round(ch * (sub?.length ? 0.55 : 0.48)) + "px Georgia";
  ctx.fillText(label, 256, ch * (sub?.length ? 0.4 : 0.51), 475);
  if (sub) {
    ctx.font = "bold " + Math.round(ch * 0.16) + "px Arial";
    ctx.fillText(sub.toUpperCase(), 256, ch * 0.82, 470);
  }
  let seed = 827;
  for (let i = 0; i < (canvas.width * ch) / 45; i++) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const px = seed % 512;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    ctx.fillStyle = i % 3 ? "#463a304a" : "#dccbb766";
    ctx.fillRect(px, seed % ch, 1 + (seed % 5), 1);
  }
  const tex = new T.CanvasTexture(canvas);
  tex.colorSpace = T.SRGBColorSpace;
  const panel = new T.Mesh(
    new T.PlaneGeometry(w, h),
    new T.MeshStandardMaterial({ map: tex, roughness: 1, side: T.DoubleSide }),
  );
  panel.position.set(x, y, z);
  panel.rotation.y = angle;
  scene.add(panel);
}

function yardScene(scene, map, put, box, brick, gravel) {
  for (const [x, start, end] of tracks) {
    box(
      x,
      -0.09,
      (start + end) / 2,
      3.72,
      0.14,
      end - start + 10,
      0xbdb6a6,
      gravel,
      2.65,
    );
    for (let z = start; z <= end; z += 10)
      put("track", x, -0.036, z, 10, 0.29, 3.35, turn);
  }
  // Volunteer grass collects along the fence and at track shoulders.
  for (let i = 0; i < 80; i++) {
    const r = Math.sin(i * 88.41) * 0.5 + 0.5,
      z = -24 + 48 * ((i * 0.6180339) % 1);
    const x = [-24.4, 24.3, -12.2, 13.4][i % 4] + (r - 0.5) * 0.86;
    put(
      "tussock",
      x,
      -0.05,
      z,
      0.45 + r * 0.65,
      0.27 + r * 0.35,
      0.5 + r * 0.48,
      i * 1.31,
      0xbfa98c,
    );
  }
  for (const c of map.covers) {
    const { x, z, w, h, d, kind } = c;
    if (kind === "coach") {
      const cap = 2.3,
        body = d - 2 * cap,
        n = Math.round(body / 1.7);
      for (let j = 0; j < n; j++)
        put(
          "coach",
          x,
          1.13,
          z - body / 2 + ((j + 0.5) * body) / n,
          body / n,
          h - 1.13,
          w,
          turn,
        );
      for (const s of [-1, 1]) {
        put(
          "cab",
          x,
          1.03,
          z + (s * (d - cap)) / 2,
          cap,
          h - 1.03,
          w,
          s * turn,
        );
        put("bogie", x, 0.13, z + s * d * 0.31, 3.1, 1.02, w * 0.79, turn);
        for (const dz of [-0.85, 0.85])
          put("wheel", x, 0.08, z + s * d * 0.31 + dz, 1.05, 1.05, 2.2, turn);
      }
    }
    if (kind === "oil") put("drums", x, 0, z, w, h, d);
    if (kind === "cabin") {
      box(x, 0, z, w, h, d, 0xdbbfaa, brick, 3.1);
      box(x, h, z, w + 0.45, 0.24, d + 0.5, 0x736d60);
      box(x + 0.15, h + 0.24, z, w * 0.72, 0.22, d * 0.73, 0x79736a);
      for (const side of [-1, 1]) {
        for (const shift of [-0.24, 0.24]) {
          put(
            "window",
            x + w * shift,
            h * 0.47,
            z + side * (d * 0.5 + 0.04),
            1.45,
            1.4,
            0.17,
            side === 1 ? 0 : Math.PI,
          );
          put(
            "window",
            x + side * (w * 0.5 + 0.04),
            h * 0.47,
            z + d * shift,
            1.35,
            1.4,
            0.17,
            side * turn,
          );
        }
      }
      put("gate", x, 0, z + d / 2 + 0.045, 1.35, 2.25, 0.12);
    }
    if (kind === "shop") {
      box(x, 0, z, w, h, d, 0xc2a999, brick, 3.7);
      box(x, h, z, w + 0.45, 0.19, d + 0.5, 0x615b51);
      for (const s of [-1, 1])
        put(
          "gate",
          x,
          0,
          z + s * (d / 2 + 0.03),
          w * 0.68,
          h * 0.82,
          0.15,
          s === 1 ? 0 : Math.PI,
        );
    }
    if (kind === "yard-edge") {
      const along = w > d,
        length = along ? w : d,
        n = Math.ceil(length / 4.4);
      for (let j = 0; j < n; j++) {
        const q = ((j + 0.5) * length) / n - length / 2;
        put(
          "fence",
          x + (along ? q : 0),
          0,
          z + (along ? 0 : q),
          length / n,
          h,
          0.33,
          along ? 0 : turn,
        );
      }
    }
  }
  for (const [name, x, z, w, h, d, yaw] of [
    ["brickworks", -17, -35, 27, 14, 15, 0],
    ["mill", 13, -37, 22, 13, 21, turn],
    ["mill", 35, 3, 20, 11, 25, 0],
    ["brickworks", -35, 5, 26, 12, 13, turn],
    ["brickworks", 9, 36, 26, 12, 13, 0],
    ["tank", -30, 27, 8, 13, 8, 0],
    ["tank", -38, 23, 7, 15, 7, 0],
    ["tank", 29, -23, 8, 14, 8, 0],
    ["brickworks", -40, -18, 20, 10, 10, turn],
    ["brickworks", 2, 43, 24, 11, 15, 0],
    ["stack", -26, -38, 4, 27, 4, 0],
    ["stack", 30, 30, 3, 22, 3, 0],
  ])
    put(name, x, 0, z, w, h, d, yaw);
  for (const z of [-18, 2, 19]) {
    for (const x of [-25.9, 25.9]) put("pylon", x, 0, z, 3.1, 9, 3.5, 0);
    for (const dz of [-0.65, 0.65])
      cable(scene, [-25.9, 8.4, z + dz], [25.9, 8.4, z + dz], 2, 0.033);
  }
  for (const [x, z] of [
    [-29, -23],
    [30, 16],
    [-28, 19],
  ])
    put("gum", x, 0, z, 8, 10, 8);
  sign(scene, "←  A     B  →", null, -0.8, 3.55, 16.29, 2.4, 0.43, 0, false);
  sign(scene, "←  B     A  →", null, 1, 2.6, -11.36, 2.4, 0.5, Math.PI, false);
  sign(scene, "CARRIAGE WORKS", null, -0.8, 4.6, 16.28, 5.65, 0.72, 0, false);
}

function blockoutScene(scene, map) {
  const walls = [];
  const tile = document.createElement("canvas");
  tile.width = tile.height = 128;
  const ctx = tile.getContext("2d");
  ctx.fillStyle = "#eeeeeb"; ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = "#c0c3bd"; ctx.fillRect(0, 0, 128, 2); ctx.fillRect(0, 0, 2, 128);
  const grid = new T.CanvasTexture(tile);
  grid.wrapS = grid.wrapT = T.RepeatWrapping;
  grid.colorSpace = T.SRGBColorSpace;
  grid.anisotropy = 4;
  const {box, flush} = makeBuilder(scene, walls, null, null);
  scene.background = new T.Color(0xc1cfdb);
  scene.add(new T.HemisphereLight(0xfff6e9, 0xc4cfdd, 1.65));
  const sun = new T.DirectionalLight(0xffeee1, 2);
  const [west, east, north, south] = map.bounds;
  const radius = Math.ceil(Math.hypot((east - west) / 2, (south - north) / 2) + 4);
  sun.position.set(-18, 32, 16).setLength(radius + 10);
  Object.assign(sun.shadow.camera, {left:-radius,right:radius,top:radius,bottom:-radius,far:radius*2+20});
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.normalBias = 0.025;
  sun.castShadow = true; scene.add(sun, sun.target);
  box(0, -0.25, 0, 100, 0.25, 100, 0x899196, grid, 1);
  for (const c of map.covers) {
    if (c.panel) continue;
    const siteB = ["hall-wall","hall-roof"].includes(c.kind);
    const color = c.kind === "gallery" || c.kind === "gallery-stair" ? 0x9baeb0 :
      c.kind === "gallery-wall" ? 0xa2afb1 : c.walkable ? 0xc4b38b : siteB ? 0x819ca8 :
      c.h < 2 ? 0x9b9e9d : c.kind === "town-edge" ? 0x939a9c : 0xc2c4c4;
    box(c.x, c.base, c.z, c.w, c.h, c.d, color, grid, 1,c.surface);
  }
  flush();
  for (const s of map.sites) {
    sign(scene, s.id, s.name, s.signX, (s.y ?? 0) + 2.55, s.signZ, 1.85, 1.34, s.angle, true);
    const disc = new T.Mesh(new T.RingGeometry(useRadius - 0.12, useRadius, 48),
      new T.MeshBasicMaterial({color: s.id === "A" ? 0xf2bc95 : 0xb6e1ed}));
    disc.rotation.x = -turn; disc.position.set(s.x, (s.y ?? 0) + 0.025, s.z); scene.add(disc);
  }
  return {targets: [], walls, obstacles: mapObstacles(map.covers), footprints: [], panels: panelView(scene,map,walls)};
}

export async function buildMap(scene, map, blockout = false) {
  if (map.graybox || blockout) return blockoutScene(scene, map);
  const dir = "/maps/train-yard/";
  const loader = new GLTFLoader();
  const [sky, ground, masonry, gravel, ...models] = await Promise.all([
    photo("/range/sky.webp", false), photo(dir + "ground.jpg"),
    photo(dir + "brick.jpg"), photo("/range/gravel.webp"),
    ...yardAssets.map(name => model(loader, dir + name + ".glb")),
    model(loader, "/range/gum.glb"), model(loader, "/range/tussock.glb"),
  ]);
  const walls = [],
    architecture = makeBuilder(scene, walls, masonry, null),
    box = architecture.box;
  const batch = propBatch(
    scene,
    Object.fromEntries(
      [...yardAssets, "gum", "tussock"].map((n, i) => [
        n,
        models[i],
      ]),
    ),
    walls,
  );
  lighting(scene, sky);
  box(
    0,
    -0.24,
    0,
    110,
    0.24,
    110,
    0xbaafa0,
    ground,
    4.6,
  );
  yardScene(scene, map, batch.put, box, masonry, gravel);
  batch.flush();
  for (const s of map.sites) {
    box(s.signX, 0, s.signZ, 0.14, 2.3, 0.14, 0x474941);
    for (const dir of [-1, 1])
      sign(scene, s.id, s.name, s.signX, 1.92, s.signZ + dir * 0.085,
        1.44, 1.04, dir === 1 ? s.angle : s.angle + Math.PI, false);
    const ring = new T.Mesh(
      new T.RingGeometry(useRadius - 0.095, useRadius, 56),
      new T.MeshBasicMaterial({
        color: 0xd9b774,
        transparent: true,
        opacity: 0.62,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -turn;
    ring.position.set(s.x, 0.052, s.z);
    scene.add(ring);
  }
  architecture.flush();
  return { targets: [], walls, obstacles: mapObstacles(map.covers), footprints: [] };
}
