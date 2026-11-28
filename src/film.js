import {
  LinearFilter, Mesh, MeshLambertNodeMaterial, Vector2, Vector3, PlaneGeometry, SRGBColorSpace, TextureLoader,
} from "three/webgpu";
import { cameraViewMatrix, cameraWorldMatrix, mix, positionView, screenUV, smoothstep, vec3, vec4 } from "three/tsl";
import { createRetroFilm } from "./retro.js";

export function setSightLens(camera, aimAmount) {
  const zoom = 1 + 0.28 * aimAmount;
  if (camera.zoom === zoom) return;
  camera.zoom = zoom;
  camera.updateProjectionMatrix();
}

async function loadAtlas(url) {
  const texture = await new TextureLoader().loadAsync(url);
  texture.colorSpace = SRGBColorSpace;
  texture.generateMipmaps = false;
  texture.minFilter = texture.magFilter = LinearFilter;
  return texture;
}

// A camera-space plate shares the range's GPU pass. Every cell keeps its
// original position on the filmed canvas, including during aspect changes.
export class WeaponFilm {
  static async load(camera, weapon) {
    const atlas = await loadAtlas(weapon.atlas);
    return new WeaponFilm(camera, atlas, weapon.animation);
  }

  constructor(camera, atlas, animation) {
    this.animation = animation;
    this.camera = camera;
    this.pixel = new Vector2();
    this.pivotX = animation.canvas[0] * 0.55;
    this.atlas = atlas;
    const material = new MeshLambertNodeMaterial({
      map: atlas, transparent: true, depthTest: false, depthWrite: false,
      toneMapped: false, fog: false,
    });
    // Light the photograph as a soft upward-facing surface. Its baked glove
    // folds and metal highlights already supply the fine-scale shading.
    const skyward = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz;
    material.normalNode = skyward.add(vec3(-0.16, 0, 0.23)).normalize();
    material.color.multiplyScalar(1.35);

    // Give the shadow receiver some reach while keeping the filmed silhouette
    // exactly registered. Screen coordinates stay stable as atlas cells change.
    const depth = mix(0.74, 0.28, smoothstep(0.46, 1, screenUV.y));
    const receiver = positionView.mul(depth.div(positionView.z.negate()));
    material.receivedShadowPositionNode = cameraWorldMatrix.mul(vec4(receiver, 1)).xyz;
    this.originalMaterial = material;
    this.retro = createRetroFilm(atlas);
    this.retroMaterial = material.clone();
    this.retroMaterial.colorNode = this.retro.color;
    this.plate = new Mesh(new PlaneGeometry(1, 1), material);
    this.plate.receiveShadow = true;
    this.plate.renderOrder = 100;
    this.plate.visible = false;
    camera.add(this.plate);
  }

  setRetro(enabled) {
    this.plate.material = enabled ? this.retroMaterial : this.originalMaterial;
    this.plate.material.color.copy(this.originalMaterial.color);
  }

  // Sprites and emitters use the same transform in the original film canvas.
  screenPoint(x, y) {
    const dx = x - this.pivotX, dy = y - this.animation.canvas[1];
    const px = this.pivotX + this.offsetX + this.cos * dx - this.sin * dy;
    const py = this.animation.canvas[1] + this.offsetY + this.sin * dx + this.cos * dy;
    const [width, height] = this.animation.canvas;
    // A push toward the lens enlarges the plate around the optical center.
    return this.pixel.set(
      (px - width / 2) * this.zoom + width / 2,
      (py - height / 2) * this.zoom + height / 2,
    );
  }

  socket([x, y], depth) {
    const [width, height] = this.animation.canvas;
    const p = this.screenPoint(x, y);
    const units = 2 * depth * Math.tan(this.camera.fov * Math.PI / 360) / height;
    return this.camera.localToWorld(new Vector3(
      (p.x - width / 2) * units, (height / 2 - p.y) * units, -depth,
    ));
  }

  coverViewport() {
    // The hands enter through both side edges. Cover the viewport on wide
    // displays and keep the photographed sleeve ends anchored to the bottom.
    const { camera, plate, animation } = this;
    if (!plate.visible) return;
    const cover = Math.max(1, camera.aspect * animation.canvas[1] / animation.canvas[0]);
    const halfHeight = -plate.position.z * Math.tan(camera.fov * Math.PI / 360);
    plate.scale.multiplyScalar(cover);
    plate.position.x *= cover;
    plate.position.y = (plate.position.y + halfHeight) * cover - halfHeight;
  }

  setFlash(strength) {
    this.originalMaterial.color.setRGB(1.35+strength*.85, 1.35+strength*.43, 1.35+strength*.12);
    this.retroMaterial.color.copy(this.originalMaterial.color);
  }

  show(index, motion, weight, kickback = 0) {
    this.zoom = 1 + kickback;
    this.plate.visible = index !== null;
    if (index === null) return;
    const [x, y, w, h, left, top] = this.animation.frames[index];
    if (index !== this.index) {
      const { width, height } = this.atlas.image;
      this.atlas.repeat.set(w / width, h / height);
      this.atlas.offset.set(x / width, 1 - (y + h) / height);
      this.retro.setFrame(left, this.animation.canvas[1] - top - h, w, h);
      this.index = index;
    }
    const [canvasW, canvasH] = this.animation.canvas;
    const units = 0.5 * Math.tan(this.camera.fov * Math.PI / 360) / canvasH;
    const roll = motion.roll * weight;
    this.cos = Math.cos(roll);
    this.sin = Math.sin(roll);
    this.offsetX = motion.x * weight;
    // Both ends of the photographed sleeve must continue below the viewport.
    const bottomRoll = Math.min((left - this.pivotX) * this.sin, (left + w - this.pivotX) * this.sin);
    this.offsetY = Math.max((6 + motion.y) * weight, -bottomRoll);
    const center = this.screenPoint(left + w / 2, top + h / 2);
    this.plate.scale.set(w * units * this.zoom, h * units * this.zoom, 1);
    this.plate.position.set((center.x - canvasW / 2) * units, (canvasH / 2 - center.y) * units, -0.25);
    this.plate.rotation.z = -roll;
  }
}
