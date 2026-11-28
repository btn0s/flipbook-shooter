import test from "node:test";
import assert from "node:assert/strict";
import { PerformerFoley, surfaceAt } from "../src/foley.js";

const base = {
  id: "actor",
  x: 0,
  z: 0,
  y: 1.68,
  yaw: 0,
  weapon: "m4",
  action: "idle",
  grounded: true,
};

test("surface sampling follows blockout paving, rails, sleepers and ballast", () => {
  assert.equal(surfaceAt("spice-court", -14, -6), "stone");
  assert.equal(surfaceAt("spice-court", -12.5, -7), "stone");
  assert.equal(surfaceAt("switchyard", -9.13, 0), "metal");
  assert.equal(surfaceAt("switchyard", -10, 0.5), "wood");
  assert.equal(surfaceAt("switchyard", -10, 0), "gravel");
  assert.equal(surfaceAt("switchyard", 19, 6), "dirt");
  assert.equal(surfaceAt("quarry", 1.1, 0), "dirt");
  assert.equal(surfaceAt("quarry", -8, 0), "gravel");
});

test("cadence and level follow travel; blocked and airborne motion produce no steps", () => {
  function simulate(speed, crouch = false, grounded = true) {
    const f = new PerformerFoley("quarry", base, 0),
      events = [];
    for (let i = 1; i <= 60; i++)
      f.update(
        { ...base, z: i * 0.05 * speed, crouch, grounded },
        i * 50,
        (e) => events.push(e),
      );
    return events;
  }
  const walk = simulate(4.4),
    run = simulate(7),
    crouch = simulate(2, true);
  assert(run.length > walk.length && walk.length > crouch.length);
  assert(run.slice(1).every((e) => e.voice === "run" && e.level > walk.at(-1).level));
  assert(crouch.every((e) => e.level < walk[0].level));
  assert.deepEqual(simulate(0), []);
  assert.deepEqual(simulate(5, false, false), []);
});

test("wrapped yaw and small aim adjustments stay quiet; a planted turn and landing sound once", () => {
  const p = { ...base, yaw: 3.13 },
    f = new PerformerFoley("spice-court", p, 0),
    events = [];
  for (const [ms, yaw, grounded] of [
    [50, -3.13, true],
    [100, -3.05, true],
    [150, -2.1, true],
    [200, -2.05, true],
    [250, -1, false],
    [300, 0, false],
    [350, 0, true],
  ])
    f.update({ ...p, yaw, grounded }, ms, (e) => events.push(e));
  assert.deepEqual(
    events.map((e) => e.sample),
    ["stone-pivot", "stone-land"],
  );
});

test("a stationary half-turn does not queue a second shuffle after the turn ends", () => {
  const foley = new PerformerFoley("spice-court", base, 0);
  const events = [];
  for (let t = 50; t <= 1000; t += 50) {
    foley.update({...base, yaw: Math.PI}, t, e => events.push(e.sample));
  }
  assert.deepEqual(events, ["stone-pivot"]);
});

test("reload exposures fire once and interrupt cleanly", () => {
  const f = new PerformerFoley("quarry", base, 0),
    events = [];
  const poses = [
    ["reload", 1],
    ["reload", 3],
    ["reload", 3],
    ["holster", 0],
    ["draw", 0],
    ["reload", 2],
    ["reload", 10],
    ["reload", 15],
  ];
  poses.forEach(([action, reloadFrame], i) =>
    f.update({ ...base, action, reloadFrame }, 50 * (i + 1), (e) =>
      events.push(e.sample),
    ),
  );
  assert.deepEqual(events, [
    "m4-out",
    "rifle-holster",
    "rifle-draw",
    "m4-out",
    "m4-in",
    "m4-close",
  ]);
});
