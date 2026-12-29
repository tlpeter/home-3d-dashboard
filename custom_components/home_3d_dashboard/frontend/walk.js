/* Walking through the house. It draws the inside of a floor and moves the camera at eye height. */
import * as T from "./three.js";
import { walls } from "./model.js";
import { behind, free, isPassage, makePlan, roomAt, route, sight, standing } from "./route.js";

const EYES = 1.6, SPEED = 2.4, PI = Math.PI, LAMPS = 3;
const around = a => ((((a + PI) % (2 * PI)) + 2 * PI) % (2 * PI)) - PI; // the shortest way to turn

export class Walk {
  /* `enter` tells in which room you are. */
  constructor(view, enter) {
    this.view = view; this.enter = enter; this.plans = {}; this.groups = {}; this.lamps = new Map(); this.keys = new Set();
    this.x = this.y = this.yaw = 0; this.pitch = -0.1; this.room = null;
    this.light = new T.Group(); this.light.add(new T.HemisphereLight(0xfff6ea, 0xe6dccf, 0.55)); // without the sun, a room would be too dark
    this.bulbs = Array.from({ length: LAMPS }, () => { const l = new T.PointLight(0xffd2a0, 0, 7, 1.6); this.light.add(l); return l; });
    view.scene.add(this.light);
  }

  get floor() { return this.view.house.floors.find(f => f.id === this.floorId); }

  /* --- the inside of a floor. It is made the first time you walk there --- */
  build(floor) {
    const { view } = this, { house, m } = view, g = new T.Group(), y0 = floor.elevation, rooms = house.rooms.filter(r => r.floor === floor.id); view.scene.add(g);
    view.makeWalls(g, floor, view.cut(floor), floor.height);
    for (const r of rooms) {
      const o = new T.Mesh(new T.ShapeGeometry(new T.Shape(r.points.map(([x, y]) => new T.Vector2(x, -y)))), view.roomMaterial(r.id, "ceiling", "#f3f0ea"));
      o.material.side = T.DoubleSide; o.rotation.x = -PI / 2; o.position.y = y0 + floor.height; o.receiveShadow = true; g.add(o);
      // A lid that is a bit wider, or the sun shines in along the edges.
      const xs = r.points.map(p => p[0]), ys = r.points.map(p => p[1]), a = Math.min(...xs), b = Math.max(...xs), c = Math.min(...ys), d = Math.max(...ys);
      view.box(g, m.white, b - a + 0.8, 0.1, d - c + 0.8, (a + b) / 2, y0 + floor.height + 0.055, (c + d) / 2);
    }
    for (const w of walls(house, floor.id)) {
      const room = rooms.find(r => r.id === w.room); if (room.locked) continue;
      const turn = Math.atan2(w.nx, w.ny); let at = 0;
      const plinth = to => { if (to - at < 0.05) return; const k = (at + to) / 2; view.box(g, m.light, to - at, 0.09, 0.02, w.x + w.dx * k + w.nx * 0.07, y0 + 0.065, w.y + w.dy * k + w.ny * 0.07, false).rotation.y = turn; };
      for (const o of w.openings) {
        if (o.sill < 0.1) { plinth(o.from); at = Math.max(at, o.to); }
        const h = Math.min(o.height, floor.height - o.sill - 0.03), p = new T.Group(); p.position.set(o.x, y0 + o.sill, o.y); p.rotation.y = turn; g.add(p);
        this.trim(p, o, h); if (isPassage(rooms, w, o)) continue;
        if (o.type === "garage") { const n = Math.max(1, Math.round(h / 0.45)); for (let i = 0; i < n; i++) view.box(p, m.slat, o.width, h / n - 0.02, 0.05, 0, (h * (i + 0.5)) / n, -0.05); continue; }
        if (o.type === "door" && (o.width <= 1.3 || behind(rooms, w, o))) { view.box(p, w.outside ? m.door : m.white, o.width, h, 0.05, 0, h / 2, -0.02); view.box(p, m.zinc, 0.14, 0.03, 0.05, o.width / 2 - 0.16, 1.02, 0.03, false); continue; }
        this.pane(p, o, h, w.room);
      }
      plinth(w.length);
    }
    return g;
  }

  trim(p, o, h) {
    const { view } = this, white = view.m.light, low = o.sill > 0.1;
    for (const s of [-1, 1]) view.box(p, white, 0.07, h + 0.07, 0.03, s * (o.width / 2 + 0.035), h / 2 + 0.035, 0.07, false);
    view.box(p, white, o.width + 0.14, 0.07, 0.03, 0, h + 0.035, 0.07, false);
    if (low) view.box(p, white, o.width + 0.2, 0.04, 0.2, 0, -0.02, 0.1, false);
  }

  /* A window you can look through, with its blind on the outside. */
  pane(p, o, h, room) {
    const { view } = this, { m } = view, n = Math.max(1, Math.round(o.width / 0.9));
    this.glass ||= new T.MeshStandardMaterial({ color: "#bcd3e6", transparent: true, opacity: 0.12, roughness: 0.1, depthWrite: false });
    view.box(p, this.glass, o.width, h, 0.02, 0, h / 2, -0.04, false);
    for (let i = 0; i <= n; i++) view.box(p, m.white, 0.06, h, 0.06, -o.width / 2 + 0.03 + ((o.width - 0.06) * i) / n, h / 2, -0.04, false);
    for (const y of [0.03, h - 0.03]) view.box(p, m.white, o.width, 0.06, 0.06, 0, y, -0.04, false);
    if (o.blind !== false) view.windows.push({ room, blind: view.box(p, m.slat, o.width, h, 0.03, 0, h / 2, -0.12), height: h });
  }

  /* --- where you are --- */
  show(id) {
    this.floorId = id;
    if (!this.groups[id]) { this.groups[id] = this.build(this.floor); this.plans[id] = makePlan(this.view.house, id); }
    for (const key in this.groups) this.groups[key].visible = key === id;
    this.light.visible = true; this.plan = this.plans[id];
  }

  hide() { for (const g of Object.values(this.groups)) g.visible = false; this.light.visible = false; this.path = this.turnTo = null; this.keys.clear(); }

  /* Go to a room. The first time, to another floor, or without a way: you are there at once. */
  go(id, now = false) {
    const room = this.view.house.rooms.find(r => r.id === id), other = room.floor !== this.floorId; if (other) this.show(room.floor);
    const { at, look } = standing(this.plan, id), way = now || other ? null : route(this.plan, [this.x, this.y], at), yaw = Math.atan2(look[0] - at[0], look[1] - at[1]);
    this.pitch = -0.12;
    if (way && !this.view.calm.matches) this.follow(way, yaw); else { [this.x, this.y] = at; this.yaw = yaw; this.path = this.turnTo = null; }
    this.where(); return other;
  }

  follow(points, yaw = null) {
    const long = points.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - points[i - 1][0], p[1] - points[i - 1][1]) : 0), 0);
    this.path = long > 0.05 ? { points, long, speed: Math.max(SPEED, long / 4), done: 0 } : null; this.turnTo = yaw;
  }

  /* A point at this distance on the path. */
  along({ points }, far) {
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1], [bx, by] = points[i], d = Math.hypot(bx - ax, by - ay);
      if (far <= d && d) return [ax + ((bx - ax) * far) / d, ay + ((by - ay) * far) / d];
      far -= d;
    }
    return points.at(-1);
  }

  /* A tap: walk there. On a wall: walk up to it. */
  tap(direction) {
    const { x, y, z } = direction; if (y > -0.02) return;
    const t = EYES / -y, a = [this.x, this.y]; let b = [this.x + x * t, this.y + z * t];
    const s = sight(this.plan.lines, a, b), far = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (s < 1) { const k = Math.max(0, s - 0.4 / far); b = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]; }
    const way = route(this.plan, a, b); if (!way) return;
    if (this.view.calm.matches) { [this.x, this.y] = way.at(-1); this.where(); } else this.follow(way);
    this.view.ask();
  }

  drag(dx, dy) { this.path = this.turnTo = null; this.yaw += dx * 0.0042; this.pitch = Math.min(0.9, Math.max(-0.9, this.pitch + dy * 0.0035)); this.view.ask(); }
  turn(degrees) { this.path = null; this.turnTo = (this.turnTo ?? this.yaw) - (degrees * PI) / 180; if (this.view.calm.matches) { this.yaw = this.turnTo; this.turnTo = null; } this.view.ask(); }
  key(name, on) { if (on) { this.keys.add(name); this.path = this.turnTo = null; } else this.keys.delete(name); this.view.ask(); }

  where() { const id = roomAt(this.plan, this.x, this.y); if (id && id !== this.room) { this.room = id; this.enter(id); } }

  /* One moment. True when something is still moving. */
  move(seconds) {
    if (this.keys.size) {
      const has = k => (this.keys.has(k) ? 1 : 0), ahead = (has("up") - has("down")) * SPEED * 0.8 * seconds; this.yaw += (has("left") - has("right")) * 1.7 * seconds;
      const need = free(this.plan, this.x, this.y) ? 2 : 1, nx = this.x + Math.sin(this.yaw) * ahead, ny = this.y + Math.cos(this.yaw) * ahead;
      if (free(this.plan, nx, this.y, need)) this.x = nx; // along a wall you slide on
      if (free(this.plan, this.x, ny, need)) this.y = ny;
      this.where();
    } else if (this.path) {
      const p = this.path; p.done = Math.min(p.long, p.done + p.speed * seconds); [this.x, this.y] = this.along(p, p.done);
      const [ax, ay] = this.along(p, Math.min(p.long, p.done + 0.9)), left = Math.hypot(ax - this.x, ay - this.y);
      const goal = p.long - p.done < 1 && this.turnTo !== null ? this.turnTo : left > 0.1 ? Math.atan2(ax - this.x, ay - this.y) : this.yaw;
      this.yaw += around(goal - this.yaw) * Math.min(1, seconds * 4.5);
      if (p.done >= p.long) this.path = null;
      this.where();
    } else if (this.turnTo !== null && this.turnTo !== undefined) {
      const d = around(this.turnTo - this.yaw); this.yaw += d * Math.min(1, seconds * 6); if (Math.abs(d) < 0.01) { this.yaw = this.turnTo; this.turnTo = null; }
    }
    const c = this.view.camera, y = this.floor.elevation + EYES, flat = Math.cos(this.pitch);
    c.position.set(this.x, y, this.y); c.lookAt(this.x + Math.sin(this.yaw) * flat, y + Math.sin(this.pitch), this.y + Math.cos(this.yaw) * flat); c.updateMatrixWorld();
    this.shine(); return Boolean(this.path || this.keys.size || (this.turnTo ?? null) !== null);
  }

  /* --- lamps --- */
  /* The chosen lights hang on the ceiling. */
  setLights(lights) {
    const here = lights.filter(l => this.groups[l.floor]), key = l => `${l.room} ${l.id}`, wanted = new Set(here.map(key));
    for (const [id, o] of this.lamps) if (!wanted.has(id)) { o.g.removeFromParent(); o.g.traverse(q => q.geometry?.dispose()); o.glass.dispose(); this.lamps.delete(id); }
    for (const l of here) {
      let o = this.lamps.get(key(l)); const f = this.view.house.floors.find(q => q.id === l.floor), top = f.elevation + f.height;
      if (!o) {
        const g = new T.Group(), glass = new T.MeshStandardMaterial({ color: "#e9e4da", emissive: "#ffffff", emissiveIntensity: 0, roughness: 0.6 }), ball = new T.Mesh(new T.SphereGeometry(0.11, 16, 12), glass);
        ball.position.y = -HANG; this.view.box(g, this.view.m.black, 0.015, HANG, 0.015, 0, -HANG / 2, 0, false); this.view.box(g, this.view.m.black, 0.1, 0.03, 0.1, 0, -0.015, 0, false); g.add(ball);
        this.groups[l.floor].add(g); o = { g, glass }; this.lamps.set(key(l), o);
      }
      o.g.position.set(l.x, top, l.y); o.glass.emissive.set(l.color || "#ffd9a0"); o.glass.emissiveIntensity = l.level ? 0.7 + l.level * 1.3 : 0;
    }
  }

  /* Only the nearest lamps really shine: more is too heavy for a tablet. */
  shine() {
    const lit = this.view.lights.filter(l => l.floor === this.floorId && l.level > 0).sort((a, b) => Math.hypot(a.x - this.x, a.y - this.y) - Math.hypot(b.x - this.x, b.y - this.y));
    this.bulbs.forEach((b, i) => { const l = lit[i]; b.intensity = l ? 2 + l.level * 7 : 0; if (l) { b.position.set(l.x, this.high() - 0.15, l.y); b.color.set(l.color || "#ffd2a0"); } });
  }

  high() { return this.floor.elevation + this.floor.height - HANG; }
  sees(l) { return sight(this.plan.lines, [this.x, this.y], [l.x, l.y]) === 1; }
}

const HANG = 0.45;
