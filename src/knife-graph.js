// Both attacks visit the same filmed contact exposure. Quick use hands off
// at the clear frame before the knife hand would return to its ready pose.
export class KnifeGraph {
  constructor(weapon, onSwing, onContact) {
    this.weapon = weapon;
    this.onSwing = onSwing;
    this.onContact = onContact;
    this.stowRequested = false;
    this.releaseInput();
    this.enter("idle");
  }

  enter(state) {
    this.state = state;
    this.index = 0;
    this.elapsed = 0;
    if (state === "slash" || state === "quickSlash") this.onSwing();
  }

  releaseInput() { this.held = false; }
  trigger(down) {
    if (down && !this.held && this.state === "idle" && !this.stowRequested) this.enter("slash");
    this.held = down;
  }

  get clip() { return this.state === "quickSlash" ? "slash" : this.state; }
  get frame() { return this.state === "stowed" ? null : this.weapon.animation.clips[this.clip][this.index]; }
  get switching() { return this.stowRequested || ["draw", "holster", "stowed", "quickSlash"].includes(this.state); }
  get canSprint() { return this.state === "idle" && !this.switching; }
  get motionWeight() { return this.canSprint ? 0.75 : 0; }

  advance(ms) {
    const { holdsMs, contactIndex, quickEndIndex } = this.weapon.animation;
    while (this.state !== "stowed") {
      if ((this.state === "draw" && this.stowRequested) || (this.state === "holster" && !this.stowRequested)) {
        const oldHold = holdsMs[this.clip][this.index];
        this.state = this.stowRequested ? "holster" : "draw";
        this.index = holdsMs[this.clip].length - 1 - this.index;
        this.elapsed = oldHold - this.elapsed;
      } else if (this.state === "idle" && this.stowRequested) this.enter("holster");

      const holds = holdsMs[this.clip];
      const left = holds[this.index] - this.elapsed;
      if (ms < left) {
        this.elapsed += ms;
        return 0;
      }
      ms -= left;
      this.elapsed = 0;
      this.index++;
      if (this.clip === "slash" && this.index === contactIndex) this.onContact();
      if (this.state === "quickSlash" && this.index === quickEndIndex) this.enter("stowed");
      else if (this.index === holds.length) this.enter(this.state === "holster" ? "stowed" : "idle");
    }
    return ms;
  }
}
