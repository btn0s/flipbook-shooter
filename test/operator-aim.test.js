import test from "node:test";
import assert from "node:assert/strict";
import { PerspectiveCamera, Scene, Texture } from "three/webgpu";
import { Operator } from "../src/operators.js";
import art from "../src/operator-clips.json" with { type: "json" };

test("replicated ADS selects the rifle or pistol row while standing, crouched or looking up", () => {
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.68, 3);
  const kit = {body: new Texture(), legs: new Texture(), run: new Texture()};
  const sheets = {usa: kit, opposition: kit};
  for (const [team, weapon, aimed, ready] of [
    ["usa", "m4", "rifleAds", "ready"], ["usa", "pistol", "pistolAds", "pistol"],
    ["opposition", "akm", "rifleAds", "ready"], ["opposition", "makarov", "pistolAds", "pistol"],
  ]) {
    const p = {team, weapon, alive: true, yaw: Math.PI, pitch: 0, x: 0, y: 1.68,
      z: 0, aim: false, crouch: false, action: "idle", actionAt: 0, useAt: null};
    const op = new Operator(new Scene(), sheets, p);
    function row(pose) {
      op.receive(pose);
      op.update(1 / 60, 1000, camera);
      return art.poses[Math.round((1 - op.map.offset.y) * art.poses.length) - 1];
    }
    assert.equal(row(p), ready);
    assert.equal(row({...p, aim: true}), aimed);
    assert.equal(row({...p, aim: true, crouch: true, pitch: 0.45}), aimed);
    const reload = row({...p, aim: true, action: "reload"});
    assert.equal(reload, aimed === "pistolAds" ? "pistolReload" : "mag");
    assert.equal(row(p), ready);
    op.dispose();
  }
});
