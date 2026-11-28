import assert from "node:assert/strict";
import test from "node:test";
import { Match } from "../server/match.js";
import { OperatorGait } from "../src/operator-gait.js";

test("a moving sidearm keeps its aimed pose and the server publishes a directional exposure", () => {
  const match = new Match("spice-court"), p = match.join("opposition", 0);
  for (let i = 1; i <= 8; i++) {
    match.pose(p, {...p, x:p.x + 0.15, yaw:0, aim:true, action:"ads", weapon:"makarov"}, i*50);
  }
  const actor = match.snapshot(400).players[0];
  assert.equal(actor.gait, "right");
  assert.equal(actor.aim, true);
  assert.equal(actor.weapon, "makarov");
  assert.ok(actor.gaitFrame >= 0 && actor.gaitFrame < 8);
  match.pose(p, {...p, action:"sprint"}, 450);
  assert.equal(match.snapshot(450).players[0].gait, null);
});

test("a sprint advances with travel, holds in air and resets after a discontinuity", () => {
  const gait = new OperatorGait(), p = {yaw:0, grounded:true, action:"sprint"};
  const frames = new Set();
  for (let i = 0; i < 40; i++) {
    gait.advance(p, 0, -0.35, 0.05);
    frames.add(gait.frame);
  }
  assert.equal(gait.clip, "sprint");
  assert.equal(frames.size, 8);
  const takeoff = gait.frame;
  gait.advance({...p, grounded:false}, 0, -0.35, 0.05);
  assert.equal(gait.frame, takeoff);
  gait.advance(p, 8, 0, 0.05);
  assert.equal(gait.clip, null);
});

test("jog and sprint select whole-body cells without changing their shape", async () => {
  const {Scene, Texture, PerspectiveCamera} = await import("three/webgpu");
  const {Operator} = await import("../src/operators.js");
  const camera = new PerspectiveCamera();
  camera.position.set(0, 1.6, 3);
  const kit = {body:new Texture(), legs:new Texture(), run:new Texture()};
  const p = {team:"usa", weapon:"m4", alive:true, action:"sprint", actionAt:0, useAt:null,
    x:0, y:1.68, z:0, yaw:Math.PI, pitch:0, gait:"sprint", gaitFrame:0};
  const actor = new Operator(new Scene(), {usa:kit}, p, 0);
  const positionVersion = actor.flat.attributes.position.version;
  for (const gait of ["sprint","jog"]) {
    for (const [kit, weapon] of ["m4","pistol","knife"].entries()) {
      for (let frame = 0; frame < 8; frame++) {
        actor.receive({...p, weapon, gait, gaitFrame:frame}, 1000);
        actor.update(1/60, 1000, camera);
        assert.equal(actor.sprite.geometry, actor.flat);
        assert.equal(actor.flat.attributes.position.count, 4);
        assert.equal(actor.flat.attributes.position.version, positionVersion);
        assert.equal(actor.legs.visible, false);
        assert.equal(actor.sprite.material.map, actor.runMap);
        assert.equal(actor.runMap.offset.y, 1 - (kit*4 + Math.floor(frame/2) + 1)/12);
      }
    }
  }
  actor.receive({...p, gait:null, action:"idle"}, 1100);
  actor.update(1/60, 1100, camera);
  assert.equal(actor.sprite.material.map, actor.map);
  actor.dispose();
});
