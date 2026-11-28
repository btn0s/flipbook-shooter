// CS:S weapon script values. Spread and inaccuracy are tangent-plane offsets.
// KickBack rows: base up/side, growth up/side, limits up/side (degrees), flip odds.
export const sourceGuns = {
  m4a1: {
    cycleMs: 90, spread: .00060, stand: .00700, crouch: .00525, move: .06872,
    jump: .34151, land: .06830, fire: .01266, recovery: .37762, crouchRecovery: .26973,
    kick: { stand: [.65,.35,.25,.015,3.5,2.25,7], crouch: [.6,.3,.2,.0125,3.25,2,7],
      move: [1,.45,.28,.045,3.75,3,7], jump: [1.2,.5,.23,.15,5.5,3.5,6] },
  },
  ak47: {
    cycleMs: 100, spread: .00060, stand: .00916, crouch: .00687, move: .09222,
    jump: .43044, land: .08609, fire: .01158, recovery: .48815, crouchRecovery: .34868,
    kick: { stand: [1,.375,.175,.0375,5.75,1.75,8], crouch: [.9,.35,.15,.025,5.5,1.5,9],
      move: [1.5,.45,.225,.05,6.5,2.5,7], jump: [2,1,.5,.35,9,6,5] },
  },
  usp: {
    cycleMs: 150, spread: .004, stand: .008, crouch: .006, move: .01724,
    jump: .28725, land: .05745, fire: .03495, recovery: .28045, crouchRecovery: .23371, pistolPunch: 2,
  },
  p228: {
    cycleMs: 150, spread: .004, stand: .011, crouch: .00825, move: .01710,
    jump: .285, land: .057, fire: .03318, recovery: .27631, crouchRecovery: .23026, pistolPunch: 2,
  },
};

const rad = Math.PI / 180;
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// Source's uniform stream (Park–Miller with a 32-entry shuffle).
function shotRandom(seed) {
  const table = new Int32Array(32);
  let value = seed;
  const next = () => value = value * 16807 % 2147483647;
  for (let i = 39; i >= 0; --i) {
    next();
    if (i < 32) table[i] = value;
  }
  let current = table[0];
  return () => {
    const slot = Math.floor(current / 67108864);
    current = table[slot];
    table[slot] = next();
    return Math.min(current / 2147483647, 1 - 1.2e-7);
  };
}

export class Gunfire {
  constructor(seed = 0) {
    this.seed = seed;
    this.serial = 0;
    this.last = this.takeoff = this.landing = -Infinity;
    this.grounded = true;
    this.up = this.side = this.burst = this.penalty = 0;
    this.sign = -1;
  }

  ground(onGround, now) {
    if (onGround === this.grounded) return;
    this.grounded = onGround;
    if (onGround) this.landing = now;
    else this.takeoff = now;
  }

  punchAt(now) {
    const length = Math.hypot(this.up, this.side);
    if (!length) return [0, 0];
    // Integrate CS movement's return speed, 10 + 0.5 * length degrees/sec.
    const remaining = Math.max(0, (length + 20) * Math.exp(-.0005 * Math.max(0, now - this.last)) - 20);
    if (!remaining) return [0, 0];
    return [this.up * remaining / length, this.side * remaining / length];
  }

  firingPenalty(gun, now, recovery) {
    return this.gun === gun ? this.penalty * .1 ** (Math.max(0, now - this.last) / recovery) : 0;
  }

  inaccuracy(gun, now, stance) {
    const recovery = 1000 * (stance.crouch ? gun.crouchRecovery : gun.recovery);
    const movement = clamp((stance.speed / 7 - .34) / .66, 0, 1);
    const transition = this.grounded ? this.landing : this.takeoff;
    const jump = (this.grounded ? gun.land : gun.jump) * .1 ** (Math.max(0, now - transition) / recovery);
    return (stance.crouch ? gun.crouch : gun.stand) + gun.move * movement + jump + this.firingPenalty(gun, now, recovery);
  }

  shoot(gun, now, stance, aimYaw, aimPitch) {
    const random = shotRandom(((this.seed + ++this.serial) & 255) + 1);
    const radius = this.inaccuracy(gun, now, stance) * random();
    const angle = random() * Math.PI * 2;
    const spread = gun.spread * random();
    const scatter = random() * Math.PI * 2;
    const x = radius * Math.cos(angle) + spread * Math.cos(scatter);
    const y = radius * Math.sin(angle) + spread * Math.sin(scatter);
    const [up, side] = this.punchAt(now);
    const yaw = aimYaw + 2 * side * rad, pitch = aimPitch + 2 * up * rad;
    const sy = Math.sin(yaw), cy = Math.cos(yaw), sp = Math.sin(pitch), cp = Math.cos(pitch);
    const length = Math.hypot(1, x, y);
    const direction = [(-sy * cp + cy * x + sy * sp * y) / length,
      (sp + cp * y) / length, (-cy * cp - sy * x + cy * sp * y) / length];

    const expired = Math.max(0, 1 + Math.floor((now - this.last - 400) / 22.5));
    this.burst = 1 + (this.gun === gun ? Math.max(0, this.burst - expired) : 0);
    const recovery = 1000 * (stance.crouch ? gun.crouchRecovery : gun.recovery);
    this.penalty = this.firingPenalty(gun, now, recovery) + gun.fire;
    if (gun.kick) {
      const posture = stance.speed > .13 ? "move" : !this.grounded ? "jump" : stance.crouch ? "crouch" : "stand";
      const [vertical, lateral, addUp, addSide, maxUp, maxSide, flip] = gun.kick[posture];
      const growth = this.burst === 1 ? 0 : this.burst;
      this.up = Math.min(maxUp, up + vertical + growth * addUp);
      this.side = clamp(side + this.sign * (lateral + growth * addSide), -maxSide, maxSide);
      if (random() < 1 / (flip + 1)) this.sign *= -1;
    } else {
      this.up = up + gun.pistolPunch;
      this.side = side;
    }
    this.last = now;
    this.gun = gun;
    return direction;
  }
}
