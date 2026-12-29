import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { inside } from "../custom_components/home_3d_dashboard/frontend/model.js";
import { free, makePlan, roomAt, route, sight, solids, standing, tour, walkable } from "../custom_components/home_3d_dashboard/frontend/route.js";

const house = () => { const h = JSON.parse(readFileSync(new URL("../custom_components/home_3d_dashboard/example_house.json", import.meta.url))); h.partitions ||= []; for (const f of h.furniture) f.rotation ||= 0; for (const f of h.floors) f.height ||= 2.6; return h; };
const middleOf = (h, id) => standing(makePlan(h, h.rooms.find(r => r.id === id).floor), id).at;
const crossed = (plan, path) => { const seen = []; for (let i = 1; i < path.length; i++) for (let k = 0; k <= 50; k++) { const id = roomAt(plan, path[i - 1][0] + ((path[i][0] - path[i - 1][0]) * k) / 50, path[i - 1][1] + ((path[i][1] - path[i - 1][1]) * k) / 50); if (id && seen.at(-1) !== id) seen.push(id); } return seen; };

test("the way goes through the doors, not through a wall", () => {
  const h = house(), plan = makePlan(h, "ground"), lines = solids(h, "ground");
  const path = route(plan, middleOf(h, "study"), middleOf(h, "kitchen"));
  assert.deepEqual(crossed(plan, path), ["study", "hall", "living", "kitchen"]);
  for (let i = 1; i < path.length; i++) assert.equal(sight(lines, path[i - 1], path[i]), 1);
});

test("there is no way to a loose garage or through a front door", () => {
  const h = house(), plan = makePlan(h, "ground");
  assert.equal(route(plan, middleOf(h, "hall"), middleOf(h, "garage")), null);
  assert.equal(free(plan, 6, 1), false);
});

test("a closed room stays closed", () => {
  const h = house(); h.rooms.find(r => r.id === "hall").locked = true;
  const plan = makePlan(h, "ground");
  assert.equal(route(plan, middleOf(h, "study"), middleOf(h, "living")), null); // the hall is in between
  assert.equal(free(plan, 6, -1.6, 1), false);
  assert.equal(roomAt(plan, 6, -1.6), null);
  assert.ok(sight(solids(h, "ground"), [2, -1.6], [6, -1.6]) < 1); // you do not look into it either
  assert.ok(!tour(h).some(r => r.id === "hall"));
});

test("you stand in the room, and not in the furniture", () => {
  const h = house();
  for (const r of tour(h)) {
    const plan = makePlan(h, r.floor), { at } = standing(plan, r.id);
    assert.ok(inside(r.points, ...at), r.id);
    assert.ok(free(plan, ...at), r.id);
  }
});

test("no walking under a sloping roof or in a cupboard", () => {
  const h = house(); h.floors[1].height = 1.35;
  h.rooms.push({ id: "cupboard", floor: "ground", points: [[20, 0], [20.7, 0], [20.7, 0.7], [20, 0.7]] });
  assert.deepEqual(walkable(h), ["ground"]);
  assert.ok(!tour(h).some(r => r.id === "cupboard" || r.floor === "first"));
});
