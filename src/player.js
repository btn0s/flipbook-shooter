import { floorAt, stepHeight, ceilingAt, blocksBody, walkFloor } from "./walk-surfaces.js";
import { MathUtils, Vector2 } from "three/webgpu";

import { touchesFootprint } from "./quarry.js";

export class Player {
  constructor(camera, obstacles, footprints = [], floors = []) {
    this.camera = camera;
    this.setObstacles(obstacles);
    this.footprints = footprints;
    this.floors = floors;
    this.keys = new Set();
    this.velocity = new Vector2();
    this.reset();
  }
  setObstacles(obstacles) {
    this.obstacles = obstacles;
    this.overheads = obstacles.filter(b => b.base > 0 || b.shard);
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
  blocked(x, z, feet, height) {
    return blocksBody(this.obstacles,x,z,feet,height,.31) ||
      this.footprints.some(shape => touchesFootprint(x,z,.31,shape));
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
    const feet = p.y-this.eye;
    const bodyHeight = this.eye+.14;
    const support = floorAt(this.floors,p.x,p.z,feet);
    let movingFeet = feet;
    const move = (x,z) => {
      const floor = walkFloor(this.floors,p.x,p.z,movingFeet,x,z,
        (px,pz,h) => this.blocked(px,pz,h,bodyHeight));
      if (floor === undefined) return;
      p.x = x; p.z = z;
      movingFeet = Math.max(movingFeet,floor);
    };
    move(p.x + dt*this.velocity.x,p.z);
    move(p.x,p.z + dt*this.velocity.y);
    const floor = floorAt(this.floors,p.x,p.z,movingFeet);
    if (this.height || support-floor > stepHeight) this.height = Math.max(0,feet-floor);
    this.verticalSpeed -= 16*dt;
    this.height = Math.max(0,this.height+this.verticalSpeed*dt);
    const ceiling = ceilingAt(this.overheads,p.x,p.z,movingFeet,.31);
    this.eye = Math.min(MathUtils.damp(this.eye,crouch ? 1.08 : 1.68,14,dt),
      ceiling-floor-.14);
    const headroom = Math.max(0,ceiling-floor-this.eye-.14);
    if (this.height > headroom) { this.height = headroom; this.verticalSpeed = 0; }
    if (this.height === 0) this.verticalSpeed = 0;
    p.y = floor + this.eye + this.height;
    this.applyView();
    const forwardTravel = (lastX - p.x) * s + (lastZ - p.z) * c;
    return sprint && forwardTravel > dt * 0.1;
  }
}
