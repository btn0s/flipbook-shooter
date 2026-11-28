import assert from "node:assert/strict";
import test from "node:test";
import { PerspectiveCamera } from "three/webgpu";
import { Match } from "../server/match.js";
import { Player } from "../src/player.js";

function traversal(x,z) {
  const match = new Match("spice-court"), actor = match.join("opposition",0);
  const camera = new PerspectiveCamera();
  const player = new Player(camera,match.obstacles,[],match.floors);
  Object.assign(actor,{x,z});
  camera.position.set(x,1.68,z);
  let time = 0;
  return {
    walk(tx,tz,floor) {
      for (let i=0; i<600; i++) {
        const p = camera.position, dx=tx-p.x, dz=tz-p.z, d=Math.hypot(dx,dz);
        const pad = {held:()=>false,moveX:dx/Math.max(d,.5),moveZ:dz/Math.max(d,.5)};
        player.step(1/60,false,pad,false);
        time += 1000/60;
        if (i%3===2 || d < .10) {
          match.pose(actor,{...actor,x:p.x,y:p.y,z:p.z},time);
          assert.ok(Math.hypot(actor.x-p.x,actor.y-p.y,actor.z-p.z)<.01,
            'client/server disagreement on the way to '+[tx,tz]);
        }
        if (d < .10) {
          if (floor !== undefined) assert.ok(Math.abs(actor.ground-floor)<.01);
          return;
        }
      }
      assert.fail('Blocked at '+camera.position.toArray()+' on the way to '+[tx,tz]);
    },
  };
}

test("both outer stairs, the arcade crossing and the mid return are continuous on client and server",()=>{
  const p=traversal(-33,20.5);
  p.walk(-20,20.5,4);
  p.walk(-6.5,19,4);
  p.walk(-6.5,13,4);
  p.walk(9,13,4);
  p.walk(9,19.5,4);
  p.walk(37,19.5,0);
  p.walk(9,19.5,4);
  p.walk(9,13,4);
  p.walk(-6.5,13,4);
  p.walk(-7.6,9,4);
  p.walk(-7.6,1.5,4);
  p.walk(7,1.5,0);
  p.walk(-6.5,1.5,4);
});

test("ground traffic can cross under the arcade bridge on its original floor",()=>{
  const p=traversal(-5.5,18);
  p.walk(-5.5,13,0);
  p.walk(3,13,0);
  p.walk(3,7,0);
  p.walk(3,5,0);
});

test("grenades stay on the correct side of the arcade deck",()=>{
  const game = new Match("spice-court");
  const toss = (y,vy) => ({x:3,z:13,y,vy,vx:0,vz:0,end:10000});
  const below=toss(3.2,5), above=toss(5,-1);
  game.projectiles.push(below,above);
  for(let tick=1; tick<=180; tick++) {
    game.advanceGrenades(1/60,tick*1000/60);
    assert.ok(below.y < 3.68 && above.y >= 4);
  }
  assert.ok(below.y<.12 && above.y<=4.12);
});
