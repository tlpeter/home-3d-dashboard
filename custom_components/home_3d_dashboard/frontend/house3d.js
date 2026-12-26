/* The 3D house. It is drawn from a house file and only when something changes. */
import * as T from "./three.js";
import { CUT, blockHasFloor, centre, walls } from "./model.js";

const WARM = new T.Color(1, 0.62, 0.3), PI = Math.PI;

export class House3D {
  /* on: { pick(roomId), floor(floorId), frame(project) } */
  constructor(canvas, house, on) {
    this.canvas = canvas; this.house = house; this.on = on;
    this.view = { floor: "all", selected: null };
    this.looks = {}; this.rooms = {}; this.windows = []; this.pickable = []; this.floors = {}; this.slices = [];
    this.yaw = 0.62; this.pitch = 0.62; this.zoom = 1; this.seed = 7;
    this.calm = matchMedia("(prefers-reduced-motion: reduce)");
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.45;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.ratio = Math.min(devicePixelRatio || 1, 2);
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(30, 1, 1, 400);
    this.makeMaterials(); this.makeLight(); this.makeGround();
    house.floors.forEach(f => this.makeFloor(f));
    house.blocks.forEach(b => this.makeBlock(b));
    this.outline = new T.LineSegments(new T.BufferGeometry(), new T.LineBasicMaterial({ color: "#ff6a2b" }));
    this.scene.add(this.outline);
    this.listen();
    this.apply(); this.now = this.goal();
    this.resize();
  }

  random() { return (this.seed = (this.seed * 16807) % 2147483647) / 2147483647; }

  picture(size, draw, metres) {
    const c = document.createElement("canvas"); c.width = c.height = size;
    draw(c.getContext("2d"), size);
    const t = new T.CanvasTexture(c);
    t.colorSpace = T.SRGBColorSpace; t.wrapS = t.wrapT = T.RepeatWrapping; t.anisotropy = 4;
    if (metres) t.repeat.set(1 / metres, 1 / metres);
    return t;
  }

  makeMaterials() {
    const shade = a => { const k = 255 * (1 - a * this.random()) | 0; return `rgb(${k},${k},${k})`; };
    /* Grey patterns: the colour itself comes from the house file. */
    this.brick = this.picture(256, (g, s) => {
      g.fillStyle = "#d8d3cc"; g.fillRect(0, 0, s, s);
      for (let r = 0; r < 16; r++) for (let i = -1; i < 5; i++) { g.fillStyle = shade(0.24); g.fillRect(i * 64 + (r % 2) * 32 + 1, r * 16 + 1, 62, 14); }
    }, 1);
    this.tiles = this.picture(256, (g, s) => {
      for (let r = 0; r < 8; r++) for (let i = 0; i < 8; i++) {
        const a = g.createLinearGradient(i * 32, 0, i * 32 + 32, 0);
        a.addColorStop(0, "#999"); a.addColorStop(0.4, shade(0.15)); a.addColorStop(1, "#777");
        g.fillStyle = a; g.fillRect(i * 32, r * 32, 32, 32); g.fillStyle = "rgba(0,0,0,.45)"; g.fillRect(i * 32, r * 32 + 28, 32, 4);
      }
    }, 2);
    const square = (base, line) => (g, s) => {
      g.fillStyle = line; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { g.fillStyle = base; g.fillRect(i * 64 + 1.5, j * 64 + 1.5, 61, 61); g.fillStyle = `rgba(0,0,0,${0.07 * this.random()})`; g.fillRect(i * 64, j * 64, 64, 64); }
    };
    this.flooring = {
      wood: this.picture(256, (g, s) => {
        for (let i = 0; i < 8; i++) for (let j = -1; j < 3; j++) {
          g.fillStyle = ["#b08a5e", "#a17a50", "#a98359"][this.random() * 3 | 0]; g.fillRect(j * 128 + (i % 3) * 43, i * 32, 127, 31);
        }
      }, 1.6),
      tile: this.picture(256, square("#b8b5ae", "#8f8c87"), 2.4),
      stone: this.picture(256, square("#8f8d89", "#7d7b77"), 6),
      carpet: this.picture(128, (g, s) => { g.fillStyle = "#8b8790"; g.fillRect(0, 0, s, s); for (let i = 0; i < 2500; i++) { g.fillStyle = this.random() < 0.5 ? "#7d7982" : "#99959e"; g.fillRect(this.random() * s, this.random() * s, 2, 2); } }, 1),
    };
    const m = (color, extra) => new T.MeshStandardMaterial({ color, roughness: 0.85, ...extra });
    this.m = {
      white: m("#e9e6df"), dark: m("#2b2d31"), door: m("#35383d"), zinc: m("#8d9298", { roughness: 0.5 }), slat: m("#b4b7bb", { roughness: 0.6 }),
      wood: m("#8a6442"), light: m("#dfdbd2"), cloth: m("#6f7781"), rust: m("#b56238"), black: m("#1d1f22"), leaf: m("#5d7048"), leaf2: m("#6f8052"), bark: m("#5a4636"),
    };
    this.make = m;
  }

  makeLight() {
    this.scene.add(new T.HemisphereLight(0xb4c3e4, 0x6a5a4a, 2.4));
    const sun = new T.DirectionalLight(0xffc48e, 3.2), c = this.bounds();
    sun.position.set(c.x - 24, 30, c.z + 22); sun.target.position.set(c.x, 0, c.z);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
    const r = c.radius + 8; Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 130 });
    this.scene.add(sun, sun.target);
    const fill = new T.DirectionalLight(0x7f9bd0, 1.2); fill.position.set(c.x + 12, 8, c.z - 10); this.scene.add(fill);
  }

  bounds(points) {
    if (!points) {
      points = this.house.rooms.flatMap(r => r.points || []);
      for (const { rect: [x1, y1, x2, y2] } of this.house.blocks) points.push([x1, y1], [x2, y2]);
      if (!points.length) points = this.house.rooms.map(r => r.position);
    }
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    const x1 = Math.min(...xs), x2 = Math.max(...xs), y1 = Math.min(...ys), y2 = Math.max(...ys);
    return { x: (x1 + x2) / 2, z: (y1 + y2) / 2, radius: Math.max(3, Math.hypot(x2 - x1, y2 - y1) / 2) };
  }

  makeGround() {
    const c = this.bounds(), r = c.radius * 3 + 12;
    const grass = this.picture(256, (g, s) => { g.fillStyle = "#4a5638"; g.fillRect(0, 0, s, s); for (let i = 0; i < 5000; i++) { g.fillStyle = ["#424e32", "#525f3d", "#59663f"][this.random() * 3 | 0]; g.fillRect(this.random() * s, this.random() * s, 2, 3); } });
    grass.repeat.set(r / 2, r / 2);
    const fade = this.picture(256, (g, s) => { const a = g.createRadialGradient(s / 2, s / 2, s * 0.2, s / 2, s / 2, s / 2); a.addColorStop(0, "#fff"); a.addColorStop(1, "#000"); g.fillStyle = a; g.fillRect(0, 0, s, s); });
    const o = new T.Mesh(new T.PlaneGeometry(2 * r, 2 * r), this.make("#fff", { map: grass, alphaMap: fade, transparent: true, roughness: 1 }));
    o.rotation.x = -PI / 2; o.position.set(c.x, -0.02, c.z); o.receiveShadow = true; o.renderOrder = -1; this.scene.add(o);
    const trees = this.house.trees; if (!trees.length) return;
    const n = 34, ball = new T.IcosahedronGeometry(1, 1), put = new T.Matrix4(), q = new T.Quaternion();
    const leaves = [this.m.leaf, this.m.leaf2].map(m => new T.InstancedMesh(ball, m, trees.length * n / 2));
    const trunks = new T.InstancedMesh(new T.CylinderGeometry(0.1, 0.16, 1, 7), this.m.bark, trees.length);
    trees.forEach((t, i) => {
      const h = t.height, crown = h * 0.28;
      trunks.setMatrixAt(i, put.compose(new T.Vector3(t.x, h * 0.25, t.y), q, new T.Vector3(h / 6, h * 0.5, h / 6)));
      for (let k = 0; k < n; k++) {
        const a = this.random() * 2 * PI, up = this.random() * 2 - 1, d = crown * 0.8 * Math.sqrt(1 - up * up), s = crown * (0.26 + this.random() * 0.2);
        leaves[k % 2].setMatrixAt(i * n / 2 + (k >> 1), put.compose(new T.Vector3(t.x + Math.cos(a) * d, h * 0.66 + up * crown * 0.9, t.y + Math.sin(a) * d), q.setFromEuler(new T.Euler(a, a * 2, 0)), new T.Vector3(s, s, s)));
        q.identity();
      }
    });
    for (const o2 of [...leaves, trunks]) { o2.castShadow = o2.receiveShadow = true; this.scene.add(o2); }
  }

  /* A box whose pattern keeps its real size. */
  box(parent, material, w, h, d, x, y, z, shadow = true) {
    const g = new T.BoxGeometry(w, h, d), uv = g.attributes.uv, size = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let i = 0; i < 24; i++) uv.setXY(i, uv.getX(i) * size[i >> 2][0], uv.getY(i) * size[i >> 2][1]);
    const o = new T.Mesh(g, material); o.position.set(x, y, z); o.castShadow = shadow; o.receiveShadow = true; parent.add(o); return o;
  }

  /* Materials of one room, so its light can glow. */
  roomMaterial(id, key, color, map) {
    const own = this.rooms[id] || (this.rooms[id] = {});
    return own[key] || (own[key] = this.make(color, { map: map || null, emissive: new T.Color(color).multiply(WARM), emissiveMap: map || null, emissiveIntensity: 0, side: key === "floor" ? T.DoubleSide : T.FrontSide }));
  }

  /* A window or door on the outside. `at` is the middle of its bottom, `turn` its direction. */
  opening(parent, o, x, y, z, turn, height, room) {
    const g = new T.Group(); g.position.set(x, y, z); g.rotation.y = turn; parent.add(g);
    this.box(g, this.m.white, o.width + 0.14, height + 0.1, 0.06, 0, height / 2, 0);
    if (o.type === "door" && o.width <= 1.3) { this.box(g, this.m.door, o.width, height, 0.06, 0, height / 2, 0.03); return; }
    const glass = this.make("#18222e", { roughness: 0.15, metalness: 0.3, emissive: "#ffb765", emissiveIntensity: 0 });
    this.box(g, glass, o.width, height, 0.04, 0, height / 2, 0.03, false);
    const bars = Math.max(1, Math.round(o.width / 0.9));
    for (let i = 1; i < bars; i++) this.box(g, this.m.white, 0.05, height, 0.05, -o.width / 2 + (o.width * i) / bars, height / 2, 0.04, false);
    const blind = this.box(g, this.m.slat, o.width + 0.02, height, 0.04, 0, height / 2, 0.08, false);
    this.windows.push({ room, glass, blind, height });
  }

  makeFloor(floor) {
    const g = new T.Group(); this.scene.add(g); this.floors[floor.id] = g;
    const rooms = this.house.rooms.filter(r => r.floor === floor.id), y0 = floor.elevation, cut = Math.min(CUT, floor.height);
    for (const room of rooms) {
      const shape = new T.Shape(room.points.map(([x, y]) => new T.Vector2(x, -y)));
      const o = new T.Mesh(new T.ShapeGeometry(shape), this.roomMaterial(room.id, "floor", "#ffffff", this.flooring[room.flooring]));
      o.rotation.x = -PI / 2; o.position.y = y0 + 0.02; o.receiveShadow = true; o.userData.room = room.id; g.add(o); this.pickable.push(o);
    }
    const outsideWall = this.make("#8a5341", { map: this.brick });
    for (const w of walls(this.house, floor.id)) {
      const turn = -Math.atan2(w.dy, w.dx), inner = this.roomMaterial(w.room, "wall", "#dedad3");
      const part = (from, to, low, high) => {
        if (to - from < 0.01 || high - low < 0.01) return;
        const mid = (from + to) / 2, put = (material, thick, shift) => {
          const o = this.box(g, material, to - from + (shift < 0 ? 0.02 : 0), high - low, thick, w.x + w.dx * mid + w.nx * shift, y0 + (low + high) / 2, w.y + w.dy * mid + w.ny * shift);
          o.rotation.y = turn;
        };
        put(inner, 0.06, 0.03);
        if (w.outside) put(outsideWall, 0.14, -0.07);
      };
      let at = 0;
      for (const o of w.openings) {
        part(at, o.from, 0, cut);
        if (o.type === "window") part(o.from, o.to, 0, Math.min(o.sill, cut));
        const high = Math.min(o.sill + o.height, cut) - o.sill;
        if (w.outside && high > 0.15) this.opening(g, o, o.x - w.nx * 0.14, y0 + o.sill, o.y - w.ny * 0.14, Math.atan2(-w.nx, -w.ny), high, w.room);
        at = Math.max(at, o.to);
      }
      part(at, w.length, 0, cut);
    }
    for (const f of this.house.furniture.filter(f => f.floor === floor.id)) {
      const o = new T.Group(); o.position.set(f.x, y0 + 0.03, f.y); o.rotation.y = -f.rotation * PI / 180; g.add(o);
      (FURNITURE[f.type] || FURNITURE.cabinet)((key, w, h, d, x, y, z) => this.box(o, this.m[key], w, h, d, x, y + h / 2, z), f.width, f.depth);
    }
  }

  makeBlock(block) {
    const [x1, y1, x2, y2] = block.rect, { eave } = block, ridge = Math.max(block.ridge, eave + 0.05), t = 0.14;
    const wall = this.make(block.walls, { map: this.brick }), roof = this.make(block.roof, { map: this.tiles, roughness: 0.7 });
    const floors = this.house.floors, parts = [];
    /* One slice of wall per floor, so the upper floors can be taken off. */
    floors.forEach((f, i) => {
      const low = i ? f.elevation : 0, high = i < floors.length - 1 ? Math.min(eave, floors[i + 1].elevation) : eave;
      if (high - low < 0.05) return;
      const g = new T.Group(), h = high - low, y = (low + high) / 2; this.scene.add(g); parts.push({ g, level: i });
      this.box(g, wall, x2 - x1 + 2 * t, h, t, (x1 + x2) / 2, y, y1 - t / 2); this.box(g, wall, x2 - x1 + 2 * t, h, t, (x1 + x2) / 2, y, y2 + t / 2);
      this.box(g, wall, t, h, y2 - y1, x1 - t / 2, y, (y1 + y2) / 2); this.box(g, wall, t, h, y2 - y1, x2 + t / 2, y, (y1 + y2) / 2);
      for (const w of walls(this.house, f.id)) if (w.outside) for (const o of w.openings) {
        if (o.x < x1 - 0.3 || o.x > x2 + 0.3 || o.y < y1 - 0.3 || o.y > y2 + 0.3) continue;
        const height = Math.min(o.height, high - f.elevation - o.sill - 0.05);
        if (height > 0.15) this.opening(g, o, o.x - w.nx * (t + 0.01), f.elevation + o.sill, o.y - w.ny * (t + 0.01), Math.atan2(-w.nx, -w.ny), height, w.room);
      }
    });
    const top = new T.Group(), flip = block.direction === "y"; this.scene.add(top); parts.push({ g: top, roof: true });
    top.position.set((x1 + x2) / 2, eave, (y1 + y2) / 2); if (flip) top.rotation.y = PI / 2;
    const long = (flip ? y2 - y1 : x2 - x1) + 2 * t, half = (flip ? x2 - x1 : y2 - y1) / 2 + t, rise = ridge - eave, a = Math.atan(rise / half);
    const over = 0.35, width = half / Math.cos(a) + over;
    for (const side of [1, -1]) {
      const o = this.box(top, roof, long + 0.5, 0.12, width, 0, rise / 2 - Math.sin(a) * over / 2 + 0.07, side * (half / 2 + Math.cos(a) * over / 2)); o.rotation.x = side * a;
      this.box(top, this.m.zinc, long + 0.5, 0.1, 0.12, 0, -Math.sin(a) * over, side * (half + Math.cos(a) * over + 0.03));
    }
    this.box(top, roof, long + 0.5, 0.12, 0.24, 0, rise + 0.12, 0);
    const shape = new T.Shape([[-half, 0], [half, 0], [0, rise]].map(p => new T.Vector2(...p))), gable = new T.ExtrudeGeometry(shape, { depth: t, bevelEnabled: false });
    for (const x of [-long / 2, long / 2 - t]) { const o = new T.Mesh(gable, wall); o.rotation.y = PI / 2; o.position.x = x; o.castShadow = o.receiveShadow = true; top.add(o); }
    this.slices.push({ block, parts });
    parts.forEach(p => p.g.traverse(o => { if (o.isMesh) { o.userData.shell = true; this.pickable.push(o); } }));
  }

  /* --- what is shown --- */
  set(view) { Object.assign(this.view, view); this.apply(); this.move(); }

  setLooks(looks) {
    if (JSON.stringify(looks) === JSON.stringify(this.looks)) return;
    this.looks = looks; this.glow(); this.ask();
  }

  glow() {
    for (const [id, own] of Object.entries(this.rooms)) {
      const light = this.looks[id]?.light || 0;
      if (own.floor) own.floor.emissiveIntensity = light * 0.75;
      if (own.wall) own.wall.emissiveIntensity = light * 0.5;
    }
    for (const w of this.windows) {
      const { light = 0, open = 1 } = this.looks[w.room] || {}, closed = 1 - open;
      w.glass.emissiveIntensity = light * 1.6;
      w.blind.visible = closed > 0.02; w.blind.scale.y = Math.max(0.02, closed); w.blind.position.y = w.height * (1 - closed / 2);
    }
  }

  apply() {
    const { floor, selected } = this.view, level = this.house.floors.findIndex(f => f.id === floor);
    for (const [id, g] of Object.entries(this.floors)) g.visible = id === floor;
    for (const { block, parts } of this.slices) {
      const cut = level >= 0 && this.house.floors.some((f, i) => i >= level && blockHasFloor(this.house, block, f.id));
      for (const p of parts) p.g.visible = !cut || (!p.roof && p.level < level);
    }
    const room = this.house.rooms.find(r => r.id === selected), line = [];
    if (room?.points) {
      const y = (this.house.floors.find(f => f.id === room.floor)?.elevation || 0) + (floor === room.floor ? CUT + 0.02 : 0.05);
      room.points.forEach((a, i) => { const b = room.points[(i + 1) % room.points.length]; line.push(a[0], y, a[1], b[0], y, b[1]); });
    }
    this.outline.geometry.dispose(); this.outline.geometry = new T.BufferGeometry();
    this.outline.geometry.setAttribute("position", new T.Float32BufferAttribute(line, 3));
    this.outline.visible = line.length > 0 && floor === room.floor;
    this.glow(); this.renderer.shadowMap.needsUpdate = true; this.ask();
  }

  /* --- camera --- */
  goal() {
    const { floor } = this.view, rooms = this.house.rooms.filter(r => r.floor === floor), f = this.house.floors.find(x => x.id === floor);
    const outside = this.house.rooms.filter(r => r.position).map(r => r.position);
    const b = f && rooms.length ? this.bounds(rooms.flatMap(r => r.points)) : floor === "outside" && outside.length ? this.bounds([...outside, ...this.house.rooms.flatMap(r => r.points || [])]) : this.bounds();
    const aspect = this.camera.aspect, fov = this.camera.fov * PI / 360, narrow = Math.min(1, aspect * 0.8);
    return { x: b.x, y: f ? f.elevation : 1.5, z: b.z, yaw: this.yaw, pitch: f ? Math.max(this.pitch, 0.95) : this.pitch, far: (b.radius * (f ? 0.92 : 0.98) / Math.tan(fov) / narrow) * this.zoom };
  }

  turn(degrees) { this.yaw += degrees * PI / 180; this.move(); }

  move() {
    if (this.calm.matches) { this.now = this.goal(); this.walk = null; }
    else this.walk = { from: { ...this.now }, start: performance.now() };
    this.ask();
  }

  listen() {
    const pointers = new Map(); let moved = 0, spread = 0;
    const down = e => { pointers.set(e.pointerId, [e.clientX, e.clientY]); this.canvas.setPointerCapture(e.pointerId); moved = pointers.size > 1 ? 99 : 0; spread = 0; };
    const drag = e => {
      const p = pointers.get(e.pointerId); if (!p) return;
      const dx = e.clientX - p[0], dy = e.clientY - p[1]; pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (pointers.size > 1) {
        const [a, b] = [...pointers.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        if (spread) this.setZoom(this.zoom * spread / d); spread = d; return;
      }
      moved += Math.abs(dx) + Math.abs(dy); if (moved < 6) return;
      this.yaw -= dx * 0.006; this.pitch = Math.min(1.4, Math.max(0.25, this.pitch + dy * 0.004));
      this.walk = null; this.now = this.goal(); this.ask();
    };
    const up = e => { if (pointers.delete(e.pointerId) && e.type === "pointerup" && moved < 6) this.tap(e); };
    const wheel = e => { if (!e.ctrlKey) return; e.preventDefault(); this.setZoom(this.zoom * Math.exp(e.deltaY * 0.002)); };
    const lost = e => { e.preventDefault(); }, back = () => { this.renderer.shadowMap.needsUpdate = true; this.ask(); };
    this.events = { pointerdown: down, pointermove: drag, pointerup: up, pointercancel: up, wheel, webglcontextlost: lost, webglcontextrestored: back };
    for (const [name, f] of Object.entries(this.events)) this.canvas.addEventListener(name, f, { passive: false });
  }

  setZoom(z) { this.zoom = Math.min(1.6, Math.max(0.45, z)); this.walk = null; this.now = this.goal(); this.ask(); }

  tap(e) {
    const r = this.canvas.getBoundingClientRect(), ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
    const seen = o => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
    const hit = ray.intersectObjects(this.pickable.filter(seen), false)[0]?.object.userData;
    if (hit?.room) this.on.pick(hit.room);
    else if (hit?.shell && this.view.floor === "all") this.on.floor(this.house.floors[0].id);
  }

  /* --- drawing --- */
  resize() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return;
    this.renderer.setPixelRatio(this.ratio); this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.walk = null; this.now = this.goal(); this.ask();
  }

  ask() { if (!this.waiting && !this.gone) this.waiting = requestAnimationFrame(() => this.draw()); }

  draw() {
    this.waiting = 0; if (this.gone) return;
    const start = performance.now();
    if (this.walk) {
      const k = Math.min(1, (start - this.walk.start) / 650), e = 1 - (1 - k) ** 3, to = this.goal();
      for (const key in to) this.now[key] = this.walk.from[key] + (to[key] - this.walk.from[key]) * e;
      if (k === 1) this.walk = null;
    }
    const n = this.now, flat = Math.cos(n.pitch) * n.far;
    this.camera.position.set(n.x + Math.sin(n.yaw) * flat, n.y + Math.sin(n.pitch) * n.far, n.z + Math.cos(n.yaw) * flat);
    this.camera.lookAt(n.x, n.y, n.z); this.camera.updateMatrixWorld();
    this.renderer.render(this.scene, this.camera);
    this.on.frame(this.places());
    /* Draw with fewer pixels when moving is slow on this device. */
    if (this.walk) {
      if (this.last && start - this.last > 45) this.slow = (this.slow || 0) + 1;
      if (this.slow > 6 && this.ratio > 1) { this.ratio = 1; this.slow = 0; this.renderer.setPixelRatio(1); }
      this.last = start; this.ask();
    } else this.last = 0;
  }

  /* Where the names go, in pixels. */
  places() {
    const { floor } = this.view, w = this.canvas.clientWidth, h = this.canvas.clientHeight, v = new T.Vector3();
    return this.house.rooms.filter(r => r.floor === floor).map(r => {
      const [x, y] = r.position || centre(r.points), f = this.house.floors.find(q => q.id === r.floor);
      v.set(x, (f?.elevation || 0) + 0.4, y).project(this.camera);
      return { id: r.id, x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h, front: v.z < 1 };
    });
  }

  dispose() {
    this.gone = true; cancelAnimationFrame(this.waiting);
    for (const [name, f] of Object.entries(this.events)) this.canvas.removeEventListener(name, f);
    this.scene.traverse(o => { o.geometry?.dispose(); for (const m of [o.material].flat()) if (m) { m.map?.dispose(); m.alphaMap?.dispose(); m.dispose(); } });
    this.renderer.dispose(); this.renderer.forceContextLoss();
  }
}

/* Simple furniture. The back is at -z. b(material, width, height, depth, x, bottom, z) */
const FURNITURE = {
  sofa(b, w, d) { b("rust", w, 0.4, d, 0, 0, 0); b("rust", w, 0.4, 0.22, 0, 0.4, -d / 2 + 0.11); for (const s of [-1, 1]) b("rust", 0.18, 0.2, d, s * (w / 2 - 0.09), 0.4, 0); },
  table(b, w, d) { const h = Math.min(w, d) < 0.7 ? 0.4 : 0.74; b("wood", w, 0.06, d, 0, h - 0.06, 0); for (const s of [-1, 1]) for (const t of [-1, 1]) b("wood", 0.07, h - 0.06, 0.07, s * (w / 2 - 0.08), 0, t * (d / 2 - 0.08)); },
  desk(b, w, d) { b("wood", w, 0.05, d, 0, 0.7, 0); b("light", 0.4, 0.7, d - 0.08, -w / 2 + 0.22, 0, 0); b("light", 0.05, 0.7, d - 0.08, w / 2 - 0.04, 0, 0); b("black", 0.7, 0.4, 0.04, 0, 0.82, -d / 2 + 0.15); },
  counter(b, w, d) { b("light", w, 0.86, d, 0, 0, 0); b("black", w + 0.03, 0.05, d + 0.03, 0, 0.86, 0); },
  cabinet(b, w, d) { b("light", w, 1.1, d, 0, 0, 0); b("wood", w + 0.02, 0.04, d + 0.02, 0, 1.1, 0); },
  bed(b, w, d) { b("wood", w, 0.26, d, 0, 0, 0); b("light", w - 0.06, 0.2, d - 0.06, 0, 0.26, 0); b("cloth", w, 0.12, d * 0.64, 0, 0.38, d * 0.17); b("wood", w + 0.08, 0.9, 0.07, 0, 0, -d / 2); },
  bath(b, w, d) { b("light", w, 0.55, d, 0, 0, 0); b("cloth", w - 0.18, 0.02, d - 0.18, 0, 0.55, 0); },
  toilet(b, w, d) { b("light", w, 0.42, d * 0.7, 0, 0, d * 0.12); b("light", w, 0.85, d * 0.25, 0, 0, -d * 0.37); },
};
