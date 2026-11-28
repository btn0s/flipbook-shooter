import assert from "node:assert/strict";
import test from "node:test";
import { weapons } from "../src/weapons.js";
import { WeaponGraph } from "../src/weapon-graph.js";

function simulate(weapon) {
  const shots = [];
  const graph = new WeaponGraph(weapon, () => shots.push(graph.timeMs));
  return { graph, shots };
}

test("RPM schedules hip and aimed fire across long or short exposure holds", () => {
  for (const totalHold of [40, 320]) {
    for (const aim of [false, true]) {
      for (const tick of [8, 33, 200]) {
        const weapon = structuredClone(weapons.m4);
        weapon.firing.roundsPerMinute = 600;
        weapon.animation.holdsMs.fire = weapon.animation.holdsMs.adsFire = [15, totalHold - 15];
        const { graph, shots } = simulate(weapon);
        graph.aimHeld = aim;
        graph.advance(240);
        graph.trigger(true);
        for (let t = 0; t < 650; t += tick) graph.advance(Math.min(tick, 650 - t));
        assert.deepEqual(shots, [240, 340, 440, 540, 640, 740, 840]);
        assert.equal(graph.ammo, 23);
      }
    }
  }
});

test("1911 follows rapid taps in hip fire and ADS, buffering one early tap", () => {
  for (const aimed of [false, true]) {
    const { graph, shots } = simulate(weapons.pistol);
    graph.aimHeld = aimed;
    graph.advance(240);
    graph.trigger(true);
    graph.advance(500);
    assert.deepEqual(shots, [240]);
    graph.trigger(false);

    for (const interval of [100, 83, 95, 55]) {
      graph.trigger(true);
      graph.trigger(false);
      graph.advance(interval);
    }
    graph.trigger(true);
    graph.trigger(false);
    graph.advance(24);
    assert.deepEqual(shots, [240, 740, 840, 923, 1018]);
    graph.advance(1);
    assert.deepEqual(shots, [240, 740, 840, 923, 1018, 1098]);
    for (let i = 0; i < 4; i++) {
      graph.trigger(true);
      graph.trigger(false);
      graph.advance(80);
    }
    assert.equal(graph.ammo, 0);
    assert.equal(shots.length, 8);
  }
});

test("reload follows its configured duration and an interrupted reload grants no rounds", () => {
  const weapon = structuredClone(weapons.m4);
  weapon.magazine.reloadMs = 850;
  const { graph } = simulate(weapon);
  graph.trigger(true);
  graph.advance(0);
  graph.trigger(false);
  graph.advance(120);
  graph.reload();
  graph.advance(849);
  assert.equal(graph.ammo, 29);
  graph.advance(1);
  assert.equal(graph.ammo, 30);
  graph.trigger(true);
  graph.advance(0);
  graph.releaseInput();
  graph.advance(120);
  graph.reload();
  graph.advance(849);
  graph.stowRequested = true;
  graph.advance(350);
  assert.equal(graph.state, "stowed");
  assert.equal(graph.ammo, 29);
});

test("holstered time counts toward the shot deadline on re-equip", () => {
  const weapon = structuredClone(weapons.m4);
  weapon.firing.roundsPerMinute = 30;
  for (const [drawAt, expectedShot] of [[1000, 2000], [3000, 3320]]) {
    const { graph, shots } = simulate(weapon);
    graph.trigger(true);
    graph.advance(10);
    graph.releaseInput();
    graph.stowRequested = true;
    graph.advance(500);
    assert.equal(graph.state, "stowed");
    graph.stowRequested = false;
    graph.enter("draw");
    graph.advance(320, drawAt);
    graph.trigger(true);
    graph.advance(700);
    assert.deepEqual(shots, [0, expectedShot]);
  }
});
