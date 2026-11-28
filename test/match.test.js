import assert from "node:assert/strict";
import test from "node:test";
import { Match } from "../server/match.js";
import { defuseMs, plantMs, sites } from "../src/arena.js";

function game() {
  const match = new Match("quarry"),
    a = match.join("opposition", 1000),
    d = match.join("usa", 1000);
  match.tick(4000);
  assert.equal(match.phase, "live");
  return { match, a, d };
}
function pose(match, p, now, use = false) {
  match.pose(p, { ...p, use }, now);
  match.tick(now);
}
function hold(match, p, from, duration) {
  for (let elapsed = 0; elapsed <= duration; elapsed += 50)
    pose(match, p, from + elapsed, true);
}
function plant(match, p, now) {
  Object.assign(p, { x: sites[0].x, z: sites[0].z });
  hold(match, p, now, plantMs);
  assert.equal(match.phase, "planted");
}
test("plant and defuse require uninterrupted proximity and rotate roles", () => {
  const { match, a, d } = game();
  const late = match.join("usa", 4000);
  assert.equal(late.alive, false);
  Object.assign(a, { x: sites[1].x, z: sites[1].z });
  hold(match, a, 4000, 1600);
  pose(match, a, 5650, false);
  assert.equal(a.useAt, null);
  hold(match, a, 5700, plantMs - 50);
  assert.equal(match.phase, "live");
  pose(match, a, 8700, true);
  assert.equal(match.bomb.site, "B");
  Object.assign(d, { x: a.x, z: a.z });
  hold(match, d, 8800, defuseMs);
  assert.equal(match.reason, "Bomb defused");
  const cues = match.events.filter(e => ["plant","defuse","disarmed"].includes(e.sample));
  assert.deepEqual(cues.map(e => e.sample), ["plant", "plant", "defuse", "disarmed"]);
  assert.ok(cues.every(e => e.x === a.x && e.z === a.z));
  assert.equal(match.score.usa, 1);
  match.tick(match.until);
  assert.equal(match.round, 2);
  assert.equal(match.attacking, "usa");
  assert.equal(late.alive, true);
});
test("the live bomb persists after the carrier dies or leaves, then detonates", () => {
  const { match, a } = game();
  plant(match, a, 4500);
  match.leave(a, 7600);
  assert.equal(match.phase, "planted");
  match.tick(match.until);
  assert.equal(match.reason, "Bomb detonated");
  assert.ok(match.events.some(e => e.kind === "burst" && e.sample === "device-blast"));
  assert.equal(match.score.opposition, 1);
});
test("dropped objective transfers to a living teammate in range", () => {
  const { match, a } = game();
  const late = match.join("opposition", 4100);
  late.alive = true;
  late.hp = 100;
  Object.assign(late, { x: a.x, z: a.z });
  match.hurt(a, 100, 4200);
  match.tick(4200);
  assert.equal(match.bomb.carrier, late.id);
});
test("fire resolves against the closest enemy, cover, range and cadence on the server", () => {
  const { match, a, d } = game();
  Object.assign(a, { x: 0, z: 0 });
  Object.assign(d, { x: 0, z: -4 });
  const shoot = (now, range = 100) =>
    match.attack(a, { ...a, action: "fire", yaw: 0, pitch: 0, range }, now);
  shoot(4100);
  assert.equal(d.hp, 100); // center divider
  a.x = d.x = 2;
  shoot(4300, 1);
  assert.equal(d.hp, 100);
  shoot(4500);
  shoot(4510);
  assert.equal(d.hp, 65);
  shoot(4700);
  shoot(4900);
  assert.equal(d.alive, false);
  assert.equal(match.reason, "Defenders eliminated");
});
test("interactions time out when the participant stops sending input", () => {
  const { match, a } = game();
  Object.assign(a, { x: sites[0].x, z: sites[0].z });
  pose(match, a, 4100, true);
  match.tick(8000);
  assert.equal(match.phase, "live");
  assert.equal(a.useAt, null);
  match.tick(match.until);
  assert.equal(match.reason, "Time expired");
});

test("Spice Court shutters stop the breaking shot, then open for movement and fire", () => {
  const match = new Match("spice-court");
  const a = match.join("opposition", 1000), d = match.join("usa", 1000);
  match.tick(4000);
  Object.assign(a, {x:-11.1, z:39.25, yaw:Math.PI/2});
  Object.assign(d, {x:-14, z:39.25});
  const shoot = now => match.attack(a, {...a,action:"fire",range:100},now);
  match.pose(a,{...a,x:-12.9},4250);
  assert.equal(a.x,-11.1);
  for (const now of [4400,4600,4800]) shoot(now);
  assert.equal(d.hp,100);
  const state = match.snapshot(4800);
  assert.deepEqual(state.brushHealth,{"west-gate":0});
  assert.deepEqual(state.events.filter(e=>e.panel==="west-gate").map(e=>e.kind),["brushHit","brushHit","OnBreak"]);
  assert.deepEqual(match.snapshot(4900).brushHealth,state.brushHealth);
  shoot(5000);
  assert.equal(d.hp,65);
  match.pose(a,{...a,x:-12.9},5300);
  assert.equal(a.x,-12.9);
  match.start(5500);
  assert.deepEqual(match.snapshot(5500).brushHealth,{});
  assert.ok(match.panels.some(c=>c.panel==="west-gate"));
});

test("a single glass brush consumes the breaking shot and clears its entire width", () => {
  const match = new Match("spice-court");
  const a = match.join("opposition",1000), d = match.join("usa",1000);
  match.tick(4000);
  Object.assign(a, {x:26.8, z:7.3});
  Object.assign(d, {x:26.8, z:4.8});
  const shoot = now => match.attack(a, {...a, action:"fire", yaw:0, pitch:0, range:100}, now);
  shoot(4100);
  const broken = match.snapshot(4100);
  assert.equal(d.hp, 100);
  assert.equal(broken.brushHealth["hall-glass"], 0);
  const events = broken.events.filter(e => e.kind === "OnBreak");
  assert.equal(events.length, 1);
  assert.equal(events[0].activator, a.id);
  assert.ok(!match.panels.some(c => c.panel === "hall-glass"));
  a.x = d.x = 27.65;
  shoot(4300);
  assert.equal(d.hp, 65);
  match.pose(a, {...a, z:5.7}, 4600);
  assert.equal(a.z, 5.7);
  assert.deepEqual(match.snapshot(4600).brushHealth, broken.brushHealth);
  match.start(4700);
  assert.deepEqual(match.snapshot(4700).brushHealth, {});
  assert.equal(match.panels.filter(c => c.panel === "hall-glass").length, 1);
});

test("a map Break input removes collision before OnBreak and fires only once", () => {
  const match = new Match("spice-court");
  const outputs = [];
  match.on("OnBreak", e => {
    assert.ok(!match.obstacles.some(c => c.panel === e.panel));
    outputs.push(e);
    match.breakBrush(e.panel, e.activator); // a target feeding back into itself
  });
  match.breakBrush("west-gate", "map-trigger");
  match.breakBrush("west-gate", "map-trigger");
  assert.equal(outputs.length, 1);
  assert.equal(outputs[0].activator, "map-trigger");
  assert.deepEqual(match.snapshot(1000).events, outputs);
  assert.deepEqual(match.snapshot(1050).events, []);
});

test("a nearby blast breaks exposed glass and solid cover shields it", () => {
  const match = new Match("spice-court");
  match.blastPanels({x:29, y:1.4, z:8});
  assert.deepEqual(match.brushHealth, {});
  match.blastPanels({x:26.8, y:1.4, z:8, owner:"player"});
  assert.deepEqual(match.brushHealth, {"hall-glass":0});
  assert.equal(match.snapshot(2000).events[0].activator, "player");
});

test("a shutter keeps the contact location through snapshots and clears its marks on reset",()=>{
  const m=new Match("spice-court"),p=m.join("opposition",1000);
  Object.assign(p,{x:-10.3,z:39.4,yaw:Math.PI/2});
  m.attack(p,{...p,weapon:"knife",action:"slash",range:2},2000);
  const state=m.snapshot(2000);
  assert.equal(state.brushHealth["west-gate"],5);
  const [[x,y,z]]=state.woodScars["west-gate"];
  assert.ok(Math.abs(x+11.91)<.001 && y===p.y && z===p.z);
  assert.deepEqual(m.snapshot(2100).woodScars,state.woodScars);
  m.start(3000);
  assert.deepEqual(m.snapshot(3000).woodScars,{});
});
