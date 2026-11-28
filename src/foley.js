import { OperatorGait } from "./operator-gait.js";

// Ground features shared with the scenery builder. Rail gauge and sleeper
// spacing are in world meters after scaling the ten-meter track mesh.
export const tracks = [
  [-10, -30, 30],
  [11.2, -30, 30],
  [19, -30, 0],
];
export function surfaceAt(map, x, z) {
  if (map === "spice-court") return "stone";
  if (map === "switchyard") {
    for (const [center, start, end] of tracks) {
      const across = Math.abs(x - center);
      if (across > 1.86 || z < start - 5 || z > end + 5) continue;
      if (Math.abs(across - 0.872) < 0.12) return "metal";
      if (across <= 1.67 && Math.abs(z - Math.round(z)) >= 0.27) return "wood";
      return "gravel";
    }
    return "dirt";
  }
  return Math.abs(x + Math.sin(z * 0.11) * 1.7 - 1.1) < 2.15
    ? "dirt"
    : "gravel";
}

// Exposure indices within each filmed reload clip, in playback order.
const reloadFrames = {
  m4: [3, 9, 13],
  akm: [3, 10, 15],
  pistol: [2, 8, 11],
  makarov: [4, 11, 16],
};
const reloadParts = ["out", "in", "close"];
const clamp = (n, lo, hi) => Math.max(lo, Math.min(hi, n));
const angle = (n) => Math.atan2(Math.sin(n), Math.cos(n));

export class PerformerFoley {
  constructor(map, pose, now) {
    this.map = map;
    this.x = pose.x;
    this.z = pose.z;
    this.footYaw = pose.yaw;
    this.lastYaw = pose.yaw;
    this.grounded = true;
    this.gait = new OperatorGait();
    this.serial = 0;
    this.foot = 1;
    this.footTakes = [0, 0];
    this.last = now;
    this.lastPivot = -Infinity;
    this.action = "idle";
    this.weapon = pose.weapon;
    this.frame = -1;
  }

  update(p, now, emit) {
    const seconds = (now - this.last) / 1000;
    const dx = p.x - this.x, dz = p.z - this.z;
    const distance = Math.hypot(dx, dz);
    const stepped = this.gait.advance(p, dx, dz, seconds);
    this.last = now;
    this.x = p.x;
    this.z = p.z;
    const event = (sample, voice, level, x = p.x, y = p.y - 0.28, z = p.z, take) => {
      const sequence = ++this.serial;
      emit({
        kind: "sound",
        id: p.id,
        sample,
        voice,
        level,
        x,
        y,
        z,
        sequence,
        take,
      });
    };
    const contact = (type, volume, foot = -this.foot) => {
      this.foot = foot;
      const x = p.x + Math.cos(p.yaw) * 0.13 * this.foot,
        z = p.z - Math.sin(p.yaw) * 0.13 * this.foot;
      const surface = surfaceAt(this.map, x, z);
      const side = foot < 0 ? 0 : 1;
      const take = type === "land" ? undefined : 2 * this.footTakes[side]++ + side;
      event(
        surface + "-" + type,
        type,
        volume * (surface === "rug" ? 0.52 : 1),
        x,
        (p.ground ?? 0) + 0.12,
        z,
        take,
      );
    };
    const grounded = p.grounded !== false;
    if (seconds > 0.45 || distance > 3 || !grounded) {
      this.footYaw = p.yaw;
    } else if (!this.grounded) {
      contact("land", p.crouch ? 0.62 : 1);
    } else if (seconds > 0) {
      if (this.gait.clip) {
        this.footYaw = p.yaw;
        if (stepped) {
          const speed = this.gait.speed;
          const foot = this.gait.phase < 1 ? -1 : 1;
          contact(speed > 5.35 ? "run" : "walk", p.crouch ? 0.3 : clamp(0.43 + 0.083 * speed, 0.45, 1.04), foot);
        }
      } else {
        const twist = angle(p.yaw - this.footYaw);
        if (p.yaw !== this.lastYaw && Math.abs(twist) > Math.PI / 3 && now - this.lastPivot >= 320) {
          contact("pivot", p.crouch ? 0.32 : 0.65);
          this.footYaw = p.yaw;
          this.lastPivot = now;
        }
      }
    }
    this.grounded = grounded;
    this.lastYaw = p.yaw;

    if (p.weapon !== this.weapon || p.action !== this.action) {
      this.action = p.action;
      this.weapon = p.weapon;
      this.frame = -1;
      if (p.action === "draw" || p.action === "holster") {
        const kit = ["pistol", "makarov"].includes(p.weapon)
          ? "sidearm"
          : p.weapon === "knife"
            ? "knife"
            : "rifle";
        event(kit + "-" + p.action, "handling", 0.72);
      }
      if (p.action === "throw") event("gear", "handling", 0.86);
    }
    const marks = reloadFrames[p.weapon];
    if (p.action === "reload" && marks && Number.isInteger(p.reloadFrame)) {
      for (const [i, frame] of marks.entries()) {
        if (this.frame < frame && frame <= p.reloadFrame)
          event(p.weapon + "-" + reloadParts[i], "handling", 1);
      }
      this.frame = Math.max(this.frame, p.reloadFrame);
    }
  }
}
