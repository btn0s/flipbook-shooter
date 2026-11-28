import assert from "node:assert/strict";
import test from "node:test";
import { KnifeGraph } from "../src/knife-graph.js";
import { weapons } from "../src/weapons.js";

test("held attack lands once on the authored contact and leaves the knife equipped", () => {
  let hits = 0;
  const knife = new KnifeGraph(weapons.knife, () => {}, () => hits++);
  const { contactIndex, holdsMs } = weapons.knife.animation;
  const lead = holdsMs.slash.slice(0, contactIndex).reduce((a, b) => a + b);
  knife.trigger(true);
  knife.advance(lead - 1);
  assert.equal(hits, 0);
  knife.advance(1);
  assert.equal(hits, 1);
  knife.advance(750);
  knife.trigger(true);
  assert.equal(knife.state, "idle");
  knife.trigger(false);
  knife.trigger(true);
  assert.equal(knife.state, "slash");
});

test("quick slash yields the unused time at the clear frame for the returning gun", () => {
  let hits = 0;
  const knife = new KnifeGraph(weapons.knife, () => {}, () => hits++);
  const { quickEndIndex, holdsMs, clips } = weapons.knife.animation;
  assert.equal(clips.slash[quickEndIndex - 1], null);
  const duration = holdsMs.slash.slice(0, quickEndIndex).reduce((a, b) => a + b);
  knife.enter("quickSlash");
  assert.equal(knife.advance(duration + 35), 35);
  assert.equal(knife.frame, null);
  assert.equal(hits, 1);
});
