import test from "node:test";
import assert from "node:assert/strict";
import { Gunfire, sourceGuns } from "../src/source-fire.js";
import { Match } from "../server/match.js";

const still = {speed: 0, crouch: false};
test("weapon accuracy follows the stance, the shot clock and ground transitions", () => {
  for (const gun of Object.values(sourceGuns)) {
    const fire = new Gunfire(19);
    assert.equal(fire.inaccuracy(gun, 0, still), gun.stand);
    assert.equal(fire.inaccuracy(gun, 0, {...still, crouch:true}), gun.crouch);
    assert.ok(Math.abs(fire.inaccuracy(gun, 0, {...still, speed:7}) - gun.stand - gun.move) < 1e-9);
    fire.shoot(gun, 0, still, 0, 0);
    assert.ok(Math.abs(fire.inaccuracy(gun, gun.recovery * 1000, still) - gun.stand - gun.fire / 10) < 1e-8);
    fire.ground(false, 2000);
    assert.ok(fire.inaccuracy(gun, 2000, still) >= gun.stand + gun.jump);
    fire.ground(true, 2600);
    assert.ok(fire.inaccuracy(gun, 2600, still) >= gun.stand + gun.land);
    assert.deepEqual(fire.punchAt(5000), [0, 0]);
  }
});

test("batched commands resolve the same spray in prediction and on the server", () => {
  const match = new Match("spice-court");
  const p = match.join("usa", 1000);
  const predict = new Gunfire(parseInt(p.id.slice(0, 2), 16) + match.round);
  for (let i = 0; i < 12; i++) {
    const shotAt = 2000 + 90 * i;
    const arrives = i % 2 ? shotAt : shotAt + 90;
    const dir = predict.shoot(sourceGuns.m4a1, shotAt, still, p.yaw, p.pitch);
    match.attack(p, {...p, action:"fire", range:100, shotClock:shotAt - 2000, frameAge:arrives - shotAt}, arrives);
    const shot = match.snapshot(arrives).events.find(e=>e.kind==="shot");
    assert.ok(shot);
    const offset = shot.end.map((v,k)=> v - [p.x,p.y,p.z][k]);
    const length = Math.hypot(...offset);
    assert.ok(dir.every((v,k)=>Math.abs(v-offset[k]/length)<1e-9));
  }
  assert.equal(p.ammo.m4, 18);
});
