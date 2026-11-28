import { MathUtils } from "three/webgpu";
import { OperatorGait } from "./operator-gait.js";

const { clamp, damp, smoothstep } = MathUtils;

// Travel sets the stride phase. Camera rotation and vertical travel supply inertia.
export class ViewmodelMotion {
  constructor(player) {
    this.previous = player.camera.position.clone();
    this.yaw = player.yaw;
    this.pitch = player.pitch;
    this.footCycle = new OperatorGait();
    this.gait = this.sprint = this.strafe = 0;
    this.lookX = this.lookY = this.lift = 0;
    this.x = this.y = this.roll = 0;
  }

  advance(player, sprinting, dt) {
    if (dt <= 0) return;
    const p = player.camera.position;
    const dx = p.x - this.previous.x, dz = p.z - this.previous.z;
    const distance = Math.hypot(dx, dz);
    const grounded = player.height <= 0.001;
    const speed = distance / dt;
    const rightSpeed = (dx * Math.cos(player.yaw) - dz * Math.sin(player.yaw)) / dt;
    this.sprint = damp(this.sprint, sprinting ? 1 : 0, 9, dt);
    this.gait = damp(this.gait, grounded ? smoothstep(speed, 0.1, 4) : 0, 12, dt);
    this.strafe = damp(this.strafe, clamp(rightSpeed / 4.4, -1, 1), 9, dt);
    this.footCycle.advance({yaw: player.yaw, grounded, crouch: player.eye < 1.4}, dx, dz, dt);
    this.lookX = damp(this.lookX, clamp((player.yaw - this.yaw) / dt * 6, -16, 16), 11, dt);
    this.lookY = damp(this.lookY, clamp((player.pitch - this.pitch) / dt * 4, -9, 9), 11, dt);
    this.lift = damp(this.lift, clamp((p.y - this.previous.y) / dt * 2.6, -9, 10), 9, dt);
    this.previous.copy(p);
    this.yaw = player.yaw;
    this.pitch = player.pitch;

    const phase = this.footCycle.phase * Math.PI;
    const swing = this.gait * Math.sin(phase);
    const step = this.gait * Math.cos(2 * phase);
    this.x = this.lookX - 5 * this.strafe + swing * (5 + 20 * this.sprint);
    this.y = this.lookY + this.lift + this.gait * 5 + this.sprint * 23 + step * (2 + 6 * this.sprint);
    this.roll = swing * (0.012 + 0.056 * this.sprint) - this.strafe * 0.025 + this.lookX * 0.001;
  }
}
