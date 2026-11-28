import * as T from "three/webgpu";
import animation from "./assets/grenade-clips.json" with { type: "json" };
import { WeaponFilm } from "./film.js";

export class GrenadeThrow {
  static async load(camera) {
    const film = await WeaponFilm.load(camera, {
      animation, atlas: new URL("./assets/grenade-atlas.webp", import.meta.url).href,
    });
    return new GrenadeThrow(film);
  }

  constructor(film) {
    this.film = film;
    this.reset();
  }

  reset() {
    this.phase = "ready";
    this.film.plate.visible = false;
    this.index = 0;
    this.elapsed = 0;
  }

  request(graph) {
    if (this.phase !== "ready" || graph.switching) return;
    this.phase = "holstering";
    graph.releaseInput();
    graph.stowRequested = true;
  }

  // Called with the game time left after the gun finishes holstering.
  advance(ms, release) {
    this.phase = "throwing";
    const holds = animation.holdsMs.throw;
    while (ms >= holds[this.index] - this.elapsed) {
      ms -= holds[this.index] - this.elapsed;
      this.elapsed = 0;
      this.index++;
      if (this.index === animation.releaseIndex) release();
      if (this.index === holds.length) {
        this.reset();
        return ms;
      }
    }
    this.elapsed += ms;
    return 0;
  }

  show(motion) {
    if (this.phase === "throwing") {
      this.film.show(animation.clips.throw[this.index], motion, 0);
      this.film.coverViewport();
    }
  }
}

export class RangeGrenades {
  constructor(scene, colliders, burst) {
    this.scene = scene;
    this.colliders = colliders;
    this.burst = burst;
    this.flying = [];
    this.geometry = new T.IcosahedronGeometry(0.095, 1);
    this.material = new T.MeshStandardMaterial({color: 0x686346, roughness: 0.8});
    this.ray = new T.Raycaster();
    this.matrix = new T.Matrix4();
    this.normal = new T.Matrix3();
  }

  launch(camera) {
    const mesh = new T.Mesh(this.geometry, this.material);
    mesh.castShadow = true;
    // Stage the projectile at the open hand in the release exposure.
    mesh.position.set(0.13, 0.09, -0.34);
    camera.localToWorld(mesh.position);
    const velocity = camera.getWorldDirection(new T.Vector3()).multiplyScalar(13);
    velocity.y += 3.2;
    this.scene.add(mesh);
    this.flying.push({ mesh, velocity, age: 0, resting: false });
  }

  advance(dt) {
    for (let i = this.flying.length - 1; i >= 0; i--) {
      const item = this.flying[i];
      const { mesh, velocity } = item;
      item.age += dt;
      if (item.age >= 1.65) {
        this.burst(mesh.position);
        mesh.removeFromParent();
        this.flying.splice(i, 1);
        continue;
      }
      if (item.resting || dt <= 0) continue;
      velocity.y -= 14 * dt;
      this.ray.ray.origin.copy(mesh.position);
      this.ray.ray.direction.copy(velocity).normalize();
      this.ray.far = velocity.length() * dt + 0.09;
      const hit = this.ray.intersectObjects(this.colliders, false)[0];
      if (!hit) {
        mesh.position.addScaledVector(velocity, dt);
        continue;
      }
      this.matrix.copy(hit.object.matrixWorld);
      if (hit.instanceId !== undefined) {
        const instance = new T.Matrix4();
        hit.object.getMatrixAt(hit.instanceId, instance);
        this.matrix.multiply(instance);
      }
      const normal = hit.face.normal.clone().applyNormalMatrix(this.normal.getNormalMatrix(this.matrix));
      if (normal.dot(velocity) > 0) normal.negate();
      mesh.position.copy(hit.point).addScaledVector(normal, 0.095);
      velocity.reflect(normal).multiplyScalar(0.38);
      item.resting = normal.y > 0.6 && velocity.length() < 1.2;
    }
  }
}
