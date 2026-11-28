// Edges are evaluated in order. "end" fires only after the last exposure's hold.
const transitions = {
  idle: { reload: "reload", trigger: "fire", end: "idle" },
  raise: { end: "ads" },
  ads: { trigger: "adsFire", end: "ads" },
  adsFire: { trigger: "adsFire", end: "ads" },
  lower: { end: "idle" },
  fire: { trigger: "fire", end: "idle" },
  reload: { end: "idle" },
  sprint: { reload: "reload", trigger: "fire", end: "sprint" },
  holster: { end: "stowed" },
  draw: { end: "idle" },
};

export class WeaponGraph {
  constructor(weapon, onShot) {
    this.weapon = weapon;
    this.onShot = onShot;
    const { firing, magazine, animation } = weapon;
    this.shotIntervalMs = 60_000 / firing.roundsPerMinute;
    if (!Number.isFinite(this.shotIntervalMs) || this.shotIntervalMs <= 0 ||
        !["auto", "semi"].includes(firing.triggerMode)) {
      throw new Error(`Invalid firing settings for ${weapon.name}`);
    }
    if (!Number.isInteger(magazine.capacity) || magazine.capacity < 1 ||
        !Number.isFinite(magazine.reloadMs) || magazine.reloadMs <= 0) {
      throw new Error(`Invalid magazine settings for ${weapon.name}`);
    }
    const authoredReloadMs = animation.holdsMs.reload.reduce((sum, hold) => sum + hold, 0);
    this.reloadScale = magazine.reloadMs / authoredReloadMs;
    this.reset();
  }

  reset() {
    this.stowRequested = false;
    this.ammo = this.weapon.magazine.capacity;
    this.timeMs = 0;
    this.nextShotMs = 0;
    this.releaseInput();
    this.enter("idle");
  }

  releaseInput() {
    this.aimHeld = false;
    this.sprinting = false;
    this.held = false;
    this.tap = false;
    this.reloadRequested = false;
  }

  trigger(down) {
    if (this.switching) return;
    if (down && !this.held && this.state !== "reload" && this.ammo > 0) this.tap = true;
    this.held = down;
  }

  reload() {
    if (!this.switching && this.state !== "reload") this.reloadRequested = true;
  }

  get switching() {
    return this.stowRequested || ["draw", "holster", "stowed"].includes(this.state);
  }

  get clip() { return this.state === "sprint" ? "idle" : this.state; }

  get motionWeight() {
    if (this.sighted || this.state === "stowed") return 0;
    if (this.state === "reload") return 0.35;
    const progress = (this.index + this.elapsed / this.holdMs) / this.weapon.animation.clips[this.clip].length;
    if (this.state === "raise" || this.state === "holster") return 1 - progress;
    if (this.state === "lower" || this.state === "draw") return progress;
    return 1;
  }

  get frame() {
    if (this.state === "stowed") return null;
    return this.weapon.animation.clips[this.clip][this.index];
  }

  get sighted() {
    return this.state === "ads" || this.state === "adsFire";
  }

  get aimAmount() {
    if (this.sighted) return 1;
    if (this.state === "raise" || this.state === "lower") return 1 - this.motionWeight;
    return 0;
  }

  get canSprint() {
    return (this.state === "idle" || this.state === "sprint") &&
      !this.switching && !this.aimHeld && !this.held && !this.tap && !this.reloadRequested;
  }

  get holdMs() {
    const hold = this.weapon.animation.holdsMs[this.clip][this.index];
    return this.state === "reload" ? hold * this.reloadScale : hold;
  }

  enter(state) {
    this.state = state;
    this.index = 0;
    this.elapsed = 0;
    if (state === "reload") {
      this.reloadRequested = false;
      this.tap = false;
    }
  }

  get wantsShot() {
    if (!transitions[this.state]?.trigger || this.ammo === 0 || this.reloadRequested || this.stowRequested) return false;
    if (this.aimHeld !== this.sighted) return false;
    return this.tap || (this.weapon.firing.triggerMode === "auto" && this.held);
  }

  shoot(state) {
    this.enter(state);
    this.tap = false;
    this.ammo--;
    this.nextShotMs = this.timeMs + this.shotIntervalMs;
    this.onShot();
  }

  resolveInput() {
    const edges = transitions[this.state];
    const wantAim = this.aimHeld && !this.reloadRequested && !this.stowRequested;
    const wantSprint = this.sprinting && this.canSprint;
    let reverse;
    if (this.state === "holster" && !this.stowRequested) reverse = "draw";
    if (this.state === "draw" && this.stowRequested) reverse = "holster";
    if (this.state === "raise" && !wantAim) reverse = "lower";
    if (this.state === "lower" && wantAim) reverse = "raise";
    if (reverse) {
      // Both directions use identical photographs in reverse order.
      this.state = reverse;
      this.index = this.weapon.animation.clips[reverse].length - 1 - this.index;
      this.elapsed = this.holdMs - this.elapsed;
    } else if (this.stowRequested && (this.clip === "idle" || this.state === "reload")) {
      this.enter("holster");
    } else if (edges.reload && this.reloadRequested) this.enter(edges.reload);
    else if (this.state === "ads" && !wantAim) this.enter("lower");
    else if (this.clip === "idle" && wantAim) this.enter("raise");
    else if (this.wantsShot && this.timeMs >= this.nextShotMs) this.shoot(edges.trigger);
    else if (this.clip === "idle") this.state = wantSprint ? "sprint" : "idle";
  }

  advance(dtMs, startMs = this.timeMs) {
    this.timeMs = startMs;
    const endMs = startMs + dtMs;
    // Visit both timelines in order, including shots between two exposures.
    while (this.state !== "stowed") {
      this.resolveInput();
      const untilFrame = this.holdMs - this.elapsed;
      const untilShot = this.wantsShot ? this.nextShotMs - this.timeMs : Infinity;
      const step = Math.min(endMs - this.timeMs, untilFrame, untilShot);
      this.elapsed += step;
      this.timeMs += step;

      if (step === untilFrame) {
        this.elapsed = 0;
        this.index++;
        if (this.index === this.weapon.animation.clips[this.clip].length) {
          if (this.state === "reload") this.ammo = this.weapon.magazine.capacity;
          this.enter(transitions[this.state].end);
        }
      } else if (step !== untilShot) {
        break;
      }
    }
    return endMs - this.timeMs;
  }
}
