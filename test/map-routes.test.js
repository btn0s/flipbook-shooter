import assert from "node:assert/strict";
import test from "node:test";
import { Match } from "../server/match.js";
import { defuseMs, plantMs, useRadius } from "../src/arena.js";
import { canClimb, floorAt } from "../src/walk-surfaces.js";
import { mapList } from "../src/maps.js";

// A meter grid with clearance for the player capsule, including a little space
// for steering. Take each step through Match.pose so the server validates it.
function route(map, from, to) {
  const [left, right, near, far] = map.bounds;
  const key = (x, z) => x + "," + z;
  const start = [Math.round(from.x), Math.round(from.z)];
  const queue = [start],
    previous = new Map([[key(...start), null]]);
  for (let i = 0; i < queue.length; i++) {
    const [x, z] = queue[i];
    if (Math.hypot(x - to.x, z - to.z) < 0.8) {
      const path = [];
      for (let at = [x, z]; at; at = previous.get(key(...at))) path.unshift(at);
      return path;
    }
    for (const [dx, dz] of [
      [-1, 0],
      [1, 0],
      [0, -1],
      [0, 1],
    ]) {
      const nx = x + dx,
        nz = z + dz,
        id = key(nx, nz);
      if (previous.has(id) || nx < left || nx > right || nz < near || nz > far)
        continue;
      if (!canClimb(map.floors, x, z, floorAt(map.floors, x, z), nx, nz)) continue;
      if (
        map.covers.some(
          (c) =>
            !c.base && !c.walkable &&
            Math.abs(nx - c.x) < c.w / 2 + 0.4 &&
            Math.abs(nz - c.z) < c.d / 2 + 0.4,
        )
      )
        continue;
      previous.set(id, [x, z]);
      queue.push([nx, nz]);
    }
  }
  assert.fail(
    "No walkable route from " + key(...start) + " to " + key(to.x, to.z),
  );
}

for (const map of mapList.filter((m) => m.id !== "quarry"))
  for (const site of map.sites) {
    test(
      map.name + " · plant and retake " + site.id + " from team spawns",
      () => {
        const match = new Match(map.id),
          attacker = match.join("opposition", 1000),
          defender = match.join("usa", 1000);
        let now = 4000;
        match.tick(now);
        assert.equal(match.snapshot(now).map, map.id);
        function walk(p) {
          for (const [x, z] of route(map, p, site)) {
            now += 250;
            match.pose(p, { ...p, x, z, use: false }, now);
            assert.equal(p.x, x);
            assert.equal(p.z, z);
            match.tick(now);
          }
        }
        function hold(p, ms) {
          for (let i = 0; i <= ms; i += 50) {
            now += 50;
            match.pose(p, { ...p, use: true }, now);
            match.tick(now);
          }
        }
        walk(attacker);
        hold(attacker, plantMs);
        assert.equal(match.bomb.site, site.id);
        assert.equal(match.bomb.y, site.y ?? 0);
        walk(defender);
        hold(defender, defuseMs);
        assert.equal(match.reason, "Bomb defused");
      },
    );
  }

test("teams take the correct opening yard after sides switch", () => {
  const match = new Match("spice-court");
  const a = match.join("opposition", 1000), d = match.join("usa", 1000);
  const { attack, defend } = match.map.spawns;
  const position = p => [p.x, p.z, p.yaw];
  assert.deepEqual(position(a), position(attack));
  assert.deepEqual(position(d), position(defend));
  match.tick(4000);
  match.hurt(d, 100, 4100);
  match.tick(4100);
  match.tick(match.until);
  assert.equal(match.attacking, "usa");
  assert.deepEqual(position(d), position(attack));
  assert.deepEqual(position(a), position(defend));
});

test("both perpendicular approaches climb to A and the north lip is a drop", () => {
  const { floors } = new Match("spice-court");
  assert.ok(canClimb(floors, -28, 6, 0, -28, -4));
  assert.ok(canClimb(floors, -11, -7, 0, -23, -7));
  assert.equal(floorAt(floors, -25, -5), 2);
  assert.equal(canClimb(floors, -32, -12, 0, -32, -10), false);
});

test("the whole marked plant circle fits the player at both Spice Court sites", () => {
  const map = mapList.find(m => m.id === "spice-court");
  for (const site of map.sites) {
    for (const cover of map.covers.filter(c => !c.base && !c.walkable)) {
      const dx = Math.max(0, Math.abs(site.x - cover.x) - cover.w / 2 - .31);
      const dz = Math.max(0, Math.abs(site.z - cover.z) - cover.d / 2 - .31);
      assert.ok(Math.hypot(dx, dz) >= useRadius, site.id + " overlaps " + cover.kind);
    }
  }
});
