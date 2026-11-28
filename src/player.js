import { floorAt, stepHeight } from "./walk-surfaces.js";
import { MathUtils, Vector2 } from "three/webgpu";

import { touchesFootprint } from "./quarry.js";

export class Player {
  constructor(camera, obstacles, footprints = [], floors = []) {
    this.camera = camera;
    this.obstacles = obstacles;
    this.footprints = footprints;
    this.floors = floors;
    this.keys = new Set();
    this.velocity = new Vector2();
    this.reset();
  }
  reset() {
    this.keys.clear();
    this.velocity.set(0, 0);
    this.camera.position.set(0, 1.68, 4);
    this.yaw = 0;
    this.pitch = 0;
    this.recoilPitch = this.recoilYaw = this.kickback = this.recoilHold = 0;
    this.height = 0;
    this.verticalSpeed = 0;
    this.eye = 1.68;
    this.camera.rotation.set(0, 0, 0, "YXZ");
  }
  look(x, y, sighted) {
    const gain = sighted ? 0.0016 : 0.0021;
    this.turn(x * gain, y * gain);
  }
  turn(x, y) {
    this.yaw -= x;
    this.pitch = MathUtils.clamp(this.pitch - y, -1.42, 1.42);
  }
  kick(recoil, sighted) {
    const strength = sighted ? 0.7 : 1;
    this.recoilPitch = Math.min(this.recoilPitch + recoil.pitch * strength, 0.12, 1.42 - this.pitch);
    this.recoilYaw = MathUtils.clamp(this.recoilYaw + MathUtils.randFloatSpread(2 * recoil.yaw) * strength, -0.035, 0.035);
    this.kickback = Math.min(this.kickback + recoil.kickback * strength, 0.16);
    this.recoilHold = 0.05;
    this.applyView();
  }

  recover(dt) {
    const decayTime = Math.max(0, dt - this.recoilHold);
    this.recoilHold = Math.max(0, this.recoilHold - dt);
    const decay = Math.exp(-7 * decayTime);
    this.recoilPitch *= decay;
    this.recoilYaw *= decay;
    this.kickback *= Math.exp(-17 * dt);
  }

  applyView() {
    // Keep the player's look input independent of the returning camera kick.
    const pitch = MathUtils.clamp(this.pitch + this.recoilPitch, -1.42, 1.42);
    this.camera.rotation.set(pitch, this.yaw + this.recoilYaw, 0, "YXZ");
  }

  jump() {
    if (this.height === 0) this.verticalSpeed = 5.2;
  }
  blocked(x, z) {
    const r = 0.31;
    return this.obstacles.some(
      (b) => Math.abs(x - b.x) < b.halfX + r && Math.abs(z - b.z) < b.halfZ + r,
    ) || this.footprints.some(shape => touchesFootprint(x,z,r,shape));
  }
  step(dt, sighted, pad, canSprint) {
    const key = (k) => this.keys.has(k);
    const dx = +key("KeyD") - +key("KeyA") + pad.moveX,
      dz = +key("KeyS") - +key("KeyW") + pad.moveZ;
    const len = Math.max(1, Math.hypot(dx, dz));
    const crouch = key("KeyC") || pad.held("crouch"),
      sprint = (key("ShiftLeft") || pad.sprint) && dz < -0.1 && !crouch && canSprint;
    const speed = crouch ? 2 : sighted ? 2.6 : sprint ? 7 : 4.4;
    const c = Math.cos(this.yaw),
      s = Math.sin(this.yaw);
    this.velocity.x = MathUtils.damp(
      this.velocity.x,
      ((dx * c + dz * s) * speed) / len,
      14,
      dt,
    );
    this.velocity.y = MathUtils.damp(
      this.velocity.y,
      ((dz * c - dx * s) * speed) / len,
      14,
      dt,
    );
    const p = this.camera.position;
    const lastX = p.x, lastZ = p.z;
    const support = floorAt(this.floors, p.x, p.z);
    const feet = support + this.height;
    const canStep = (x, z) => floorAt(this.floors, x, z) <= feet + stepHeight && !this.blocked(x, z);
    if (canStep(p.x + dt * this.velocity.x, p.z))
      p.x += dt * this.velocity.x;
    if (canStep(p.x, p.z + dt * this.velocity.y))
      p.z += dt * this.velocity.y;
    const floor = floorAt(this.floors, p.x, p.z);
    if (this.height || support - floor > stepHeight) this.height = Math.max(0, feet - floor);
    this.verticalSpeed -= 16 * dt;
    this.height = Math.max(0, this.height + this.verticalSpeed * dt);
    if (this.height === 0) this.verticalSpeed = 0;
    this.eye = MathUtils.damp(this.eye, crouch ? 1.08 : 1.68, 14, dt);
    p.y = floor + this.eye + this.height;
    this.applyView();
    const forwardTravel = (lastX - p.x) * s + (lastZ - p.z) * c;
    return sprint && forwardTravel > dt * 0.1;
  }
}
