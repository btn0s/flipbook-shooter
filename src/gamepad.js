// W3C standard layout. Keep actions with an edge (jump, reload, menu)
// separate from actions held across frames (aim, fire, crouch).
const button = { jump: 0, crouch: 1, reload: 2, swap: 3, aim: 6, fire: 7, menu: 9, sprint: 10, grenade: 5, use: 4, knife: 12, quickKnife: 11, left: 14, right: 15 };
const mask = Object.fromEntries(Object.entries(button).map(([name, i]) => [name, 1 << i]));

function stick(x = 0, y = 0, exponent = 1) {
  const magnitude = Math.hypot(x, y);
  const deadZone = 0.15;
  if (magnitude <= deadZone) return [0, 0];
  const strength = ((Math.min(1, magnitude) - deadZone) / (1 - deadZone)) ** exponent;
  return [x * strength / magnitude, y * strength / magnitude];
}

export class GamepadInput {
  index = null;
  down = 0;
  pressed = 0;
  suppressed = 0;
  sprint = false;
  moveX = 0;
  moveZ = 0;
  lookX = 0;
  lookY = 0;

  poll(pads) {
    const standard = Array.from(pads).filter(p => p?.connected && p.mapping === "standard");
    const pad = standard.find(p => p.index === this.index) ?? standard[0];
    const index = pad?.index ?? null;
    const disconnected = this.index !== null && index !== this.index;
    if (index !== this.index) {
      this.down = this.suppressed = 0;
      this.sprint = false;
    }
    this.index = index;
    let down = 0;
    if (pad) {
      for (const i of Object.values(button)) {
        const b = pad.buttons[i];
        if (b?.pressed || b?.value > 0.45) down |= 1 << i;
      }
    }
    this.suppressed &= down;
    this.pressed = down & ~this.down & ~this.suppressed;
    this.down = down;
    const axes = pad?.axes ?? [];
    [this.moveX, this.moveZ] = stick(axes[0], axes[1]);
    [this.lookX, this.lookY] = stick(axes[2], axes[3], 1.6);
    if (this.justPressed("sprint")) this.sprint = true;
    if (this.moveZ >= -0.1 || this.held("aim") || this.held("crouch")) this.sprint = false;
    return disconnected;
  }

  release() {
    this.suppressed = this.down;
    this.pressed = 0;
    this.sprint = false;
  }

  held(name) { return Boolean(this.down & ~this.suppressed & mask[name]); }
  justPressed(name) { return Boolean(this.pressed & mask[name]); }
}
