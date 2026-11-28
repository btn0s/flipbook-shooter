// One distance clock drives both the sound of a planted foot and its exposure.
export class OperatorGait {
  constructor() {
    this.phase = 0.45;
    this.speed = 0;
    this.clip = null;
    this.grounded = true;
  }

  get frame() { return Math.floor(this.phase * 4) % 8; }

  advance(p, dx, dz, seconds) {
    const distance = Math.hypot(dx, dz);
    const grounded = p.grounded !== false;
    if (seconds < 0 || seconds > 0.45 || distance > 3) {
      this.phase = 0.45;
      this.speed = 0;
      this.clip = null;
    } else if (!grounded) {
      // Hold the takeoff exposure through the jump.
    } else if (!this.grounded) {
      this.phase = 0.12;
    } else if (seconds > 0) {
      const measured = Math.min(7, distance / seconds);
      this.speed += (measured - this.speed) * (1 - Math.exp(-seconds / 0.105));
      if (measured <= 0.24 || p.useAt != null) {
        this.clip = null;
      } else {
        const right = dx * Math.cos(p.yaw) - dz * Math.sin(p.yaw);
        const forward = -dx * Math.sin(p.yaw) - dz * Math.cos(p.yaw);
        if (Math.abs(right) > Math.abs(forward) * 1.1) {
          this.clip = right > 0 ? (p.crouch ? "crouchRight" : "right") : (p.crouch ? "crouchLeft" : "left");
        } else if (forward < 0) {
          this.clip = p.crouch ? "crouchBack" : "back";
        } else if (p.crouch) {
          this.clip = "crouch";
        } else if (this.speed > 5.35 || (p.action === "sprint" && this.speed > 3)) {
          this.clip = "sprint";
        } else {
          this.clip = this.speed > 3.4 ? "jog" : "walk";
        }
        const next = this.phase + distance / (p.crouch ? 1.06 : 1.25 + 0.13 * this.speed);
        const contact = Math.floor(next) !== Math.floor(this.phase);
        this.phase = next % 2;
        return contact;
      }
    }
    this.grounded = grounded;
    return false;
  }
}
