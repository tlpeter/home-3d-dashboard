import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { keepIn, lightPlaces, priceColor, spread, useHue, watt } from "../custom_components/home_3d_dashboard/frontend/model.js";
import { LEVELS, ROLES, TYPES, count, effective, preset } from "../custom_components/home_3d_dashboard/frontend/staff.js";
import { translator, words } from "../custom_components/home_3d_dashboard/frontend/words.js";
import { blockHasFloor, centre, choosable, inside, onBlock, roomLook, sortDevices, toBlock, walls } from "../custom_components/home_3d_dashboard/frontend/model.js";

const house = JSON.parse(readFileSync(new URL("../custom_components/home_3d_dashboard/example_house.json", import.meta.url)));
const two = {
  rooms: [
    { id: "a", floor: "g", points: [[0, 0], [4, 0], [4, 4], [0, 4]] },
    { id: "b", floor: "g", points: [[4, 0], [6, 0], [6, 2], [4, 2]] },
  ],
  openings: [{ type: "door", floor: "g", x: 4, y: 1, width: 1, height: 2, sill: 0 }],
};
const state = (id, value, attributes = {}) => ({ [id]: { entity_id: id, state: value, attributes } });

test("a wall is cut where the next room ends", () => {
  const right = walls(two, "g").filter(w => w.room === "a" && w.dy === 1);
  assert.deepEqual(right.map(w => [w.length, w.outside]), [[2, false], [2, true]]);
});

test("a door between two rooms is in both walls", () => {
  const found = walls(two, "g").filter(w => w.openings.length);
  assert.deepEqual(found.map(w => w.room), ["a", "b"]);
  assert.deepEqual([found[0].openings[0].from, found[0].openings[0].to], [0.5, 1.5]);
});

test("the inside of a wall points into the room", () => {
  for (const w of walls(two, "g")) {
    const room = two.rooms.find(r => r.id === w.room);
    const x = w.x + w.dx * w.length / 2 + w.nx * 0.1, y = w.y + w.dy * w.length / 2 + w.ny * 0.1;
    assert.ok(inside(room.points, x, y));
  }
});

test("every opening of the example house is in a wall", () => {
  for (const floor of house.floors) {
    const count = house.openings.filter(o => o.floor === floor.id).length;
    const found = new Set(walls({ ...house }, floor.id).flatMap(w => w.openings.map(o => `${o.x},${o.y}`)));
    assert.equal(found.size, count);
  }
});

test("centre and blocks", () => {
  assert.deepEqual(centre(two.rooms[0].points), [2, 2]);
  assert.equal(blockHasFloor(house, house.blocks[0], "first"), true);
  assert.equal(blockHasFloor(house, house.blocks[1], "first"), false);
});

test("the brightest lamp decides, and a dead lamp does not count", () => {
  const states = { ...state("light.a", "on", { brightness: 51 }), ...state("light.b", "unavailable"), ...state("light.c", "off") };
  assert.equal(roomLook(["light.a", "light.b", "light.c", "light.gone"], states).light, 0.2);
  assert.deepEqual(roomLook([], {}), { light: 0, open: 1 });
});

test("a garage door is not a blind", () => {
  const states = { ...state("cover.door", "closed", { device_class: "garage" }), ...state("cover.blind", "open", { current_position: 40 }) };
  assert.equal(roomLook(["cover.door", "cover.blind"], states).open, 0.4);
});

test("devices are sorted, unknown types are left out", () => {
  const states = { ...state("light.a", "on"), ...state("alarm_control_panel.x", "armed"), ...state("sensor.t", "20", { device_class: "temperature" }), ...state("sensor.old", "unknown", { device_class: "humidity" }) };
  const found = sortDevices(Object.keys(states), states);
  assert.equal(found.light.length, 1);
  assert.equal(found.temperature.state, "20");
  assert.equal(found.humidity, null);
});

test("a turned block knows what is on it", () => {
  const block = { rect: [0, 0, 10, 2], rotation: 90 };
  assert.equal(onBlock(block, 5, 5), true);
  assert.equal(onBlock(block, 9, 1), false);
  assert.deepEqual(toBlock(block, 5, 3).map(Math.round), [2, 0]);
});

test("a ventilation valve is not a blind", () => {
  assert.equal(roomLook(["cover.v"], state("cover.v", "closed", { device_class: "damper" })).open, 1);
});

test("every text of the panel has a Dutch translation", () => {
  const code = ["panel.js", "staff.js", "energy.js"].map(f => readFileSync(new URL(`../custom_components/home_3d_dashboard/frontend/${f}`, import.meta.url), "utf8")).join("\n");
  const used = [...code.matchAll(/\bt\((?:[a-z.]+ \? )?"([^"]+)"(?: : "([^"]+)")?/g)].flatMap(m => [m[1], m[2]]).filter(Boolean);
  assert.ok(used.length > 40);
  const logs = [...code.matchAll(/"(\{name\}: [^"]+)"/g)].map(m => m[1]);
  assert.equal(logs.length, 4);
  assert.deepEqual([...used, ...logs, ...LEVELS, ...Object.values(TYPES), ...Object.values(ROLES)].filter(text => !words.nl[text]), []);
  assert.equal(translator("nl-NL")("Now {t}°", { t: 20 }), "Nu 20°");
  assert.equal(translator("en")("Lights"), "Lights");
});

test("choosing devices: the room first, then its area, and search finds all", () => {
  const states = { ...state("light.a", "on", { friendly_name: "Lamp" }), ...state("switch.b", "on", { friendly_name: "Plug" }), ...state("light.c", "on", { friendly_name: "Far lamp" }), ...state("switch.lock", "on"), ...state("automation.x", "on") };
  const hass = { states, areas: { k: { area_id: "k", name: "Kitchen" } }, devices: { d: { area_id: "k" } }, entities: { "switch.b": { device_id: "d" }, "switch.lock": { area_id: "k", entity_category: "config" } } };
  assert.deepEqual(choosable(["light.a", "light.gone"], "k", hass).list.map(e => e.id), ["light.a", "light.gone", "switch.b"].sort((a, b) => (a === "switch.b") - (b === "switch.b")));
  assert.deepEqual(choosable([], "k", hass, "LAMP").list.map(e => e.id).sort(), ["light.a", "light.c"]);
  assert.equal(choosable([], "k", hass, "automation").list.length, 0);
  assert.equal(choosable([], "k", hass, "l", 1).list.length, 1);
});

test("the Staff page counts what is really open", () => {
  const rooms = [{ id: "a", entities: ["light.one", "light.two"] }, { id: "b", entities: ["light.two", "camera.x"] }], highest = { "light.one": 2, "light.two": 2, "camera.x": 1 };
  const child = preset("child", rooms), get = id => effective(child, id, rooms, highest);
  assert.deepEqual(["light.one", "light.two", "camera.x"].map(get), [2, 2, 0]);
  assert.deepEqual(count(2, ["light.one", "light.two"], get, highest), { open: 2, all: 2, part: false });
  child.devices["light.one"] = 0;
  assert.deepEqual(count(2, ["light.one", "light.two"], get, highest), { open: 1, all: 2, part: true });
  child.rooms.b = 1; child.rooms.a = 0;
  assert.equal(get("light.two"), 1); // never more than its room
  const family = preset("family", rooms);
  assert.equal(effective(family, "camera.x", rooms, highest), 1);
  assert.deepEqual(preset("guest", rooms).rooms, { a: 0, b: 0 });
  assert.deepEqual(preset("own", rooms).rooms, {});
});

const ell = [[0, 0], [6, 0], [6, 2], [2, 2], [2, 6], [0, 6]]; // a room in the shape of an L

test("lights without a place are spread over their room", () => {
  for (const n of [1, 4, 12]) {
    const places = spread(ell, n);
    assert.equal(places.length, n);
    assert.ok(places.every(([x, y]) => inside(ell, x, y)));
    assert.equal(new Set(places.map(String)).size, n);
  }
});

test("a light that is moved stays in its room", () => {
  assert.deepEqual(keepIn(ell, 1, 1), [1, 1]);
  for (const [x, y] of [[3, 3], [9, 1], [-2, -2], [1, 9], [0.01, 3]]) {
    const at = keepIn(ell, x, y);
    assert.ok(at && inside(ell, ...at), `${x}, ${y}`);
  }
  assert.deepEqual(keepIn(null, 40, 5), [40, 5]); // outside there are no walls
});

test("a saved place counts, unless it is no longer in the room", () => {
  const house = { lamps: [{ room: "yard", x: 9, y: 9 }], rooms: [{ id: "l", floor: "g", points: ell }, { id: "yard", floor: "outside", position: [20, 0] }, { id: "closed_2", floor: "g", points: ell, locked: true }] };
  const entities = { l: ["light.a", "light.b", "switch.c"], yard: ["light.post", "light.other"], closed_2: ["light.z"] };
  const places = saved => Object.fromEntries(lightPlaces(house, entities, saved).map(p => [p.id, p]));
  const found = places({ l: { "light.a": [1, 5], "light.b": [5, 5] }, yard: { "light.gone": [0, 0], "light.post": null, "light.other": null } });
  assert.deepEqual(Object.keys(found), ["light.a", "light.b", "light.post", "light.other"]);
  assert.deepEqual([found["light.a"].x, found["light.a"].y, found["light.a"].own], [1, 5, true]);
  assert.equal(found["light.b"].own, false);
  assert.deepEqual(places({}), {}); // nothing is shown until the admin chooses it
  assert.ok(inside(ell, found["light.b"].x, found["light.b"].y));
  assert.deepEqual([found["light.post"].x, found["light.post"].y], [9, 9]); // the lamp post of the house file
});

test("colours of energy", () => {
  assert.equal(useHue(0), 120);
  assert.equal(useHue(5000), 0);
  assert.ok(useHue(50) > useHue(500));
  assert.equal(priceColor(1, 1, 3), "hsl(135 70% 50%)");
  assert.equal(priceColor(3, 1, 3), "hsl(5 70% 50%)");
  assert.equal(priceColor(2, 2, 2), "hsl(70 70% 50%)");
  assert.deepEqual([watt(83.4, "en"), watt(1280, "en"), watt(-2000, "en")], ["83 W", "1.28 kW", "-2 kW"]);
});
