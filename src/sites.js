import * as T from "three/webgpu";
import { covers, sites, useRadius } from "./arena.js";

function stencil(letter) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#e3cbb0";
  ctx.fillRect(0, 0, 128, 128);
  ctx.strokeStyle = "#453d32";
  ctx.lineWidth = 4;
  ctx.strokeRect(6, 6, 116, 116);
  ctx.fillStyle = "#39362f";
  ctx.textAlign = "center";
  ctx.font = "bold 100px Arial";
  ctx.fillText(letter, 64, 100);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  return new T.MeshStandardMaterial({ map, roughness: 1, side: T.DoubleSide });
}

export function addSites(scene, range, patina) {
  const concrete = new T.MeshStandardMaterial({
    map: patina,
    color: 0xb4a792,
    roughness: 0.97,
  });
  const rim = new T.MeshStandardMaterial({ color: 0x635b49, roughness: 0.9 });
  for (const c of covers) {
    const mesh = new T.Mesh(new T.BoxGeometry(c.w, c.h, c.d), concrete);
    mesh.position.set(c.x, c.h / 2, c.z);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    range.walls.push(mesh);
    range.obstacles.push({
      x: c.x,
      z: c.z,
      halfX: c.w / 2,
      halfZ: c.d / 2,
      top: c.h,
    });
    for (const side of [-1, 1]) {
      const strip = new T.Mesh(
        new T.BoxGeometry(c.w + 0.015, 0.09, c.d + 0.015),
        rim,
      );
      strip.position.y = side * (c.h / 2 - 0.14);
      mesh.add(strip);
    }
  }
  for (const [i, site] of sites.entries()) {
    const c = covers[i],
      material = stencil(site.id);
    for (const sign of [-1, 1]) {
      const panel = new T.Mesh(new T.PlaneGeometry(0.85, 0.85), material);
      panel.position.set(c.x, 0.85, c.z + sign * (c.d / 2 + 0.012));
      panel.rotation.y = sign === 1 ? 0 : Math.PI;
      scene.add(panel);
    }
    const ring = new T.Mesh(
      new T.RingGeometry(useRadius - 0.09, useRadius, 48),
      new T.MeshBasicMaterial({
        color: 0xbca681,
        transparent: true,
        opacity: 0.63,
        depthWrite: false,
      }),
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(site.x, 0.035, site.z);
    scene.add(ring);
  }
}
