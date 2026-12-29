/* The 3D house. It is drawn from a house file and only when something changes. */
import * as T from "./three.js";
import { Walk } from "./walk.js";
import { CUT, blockHasFloor, centre, inside, onBlock, toBlock, useHue, walls } from "./model.js";

const WARM = new T.Color(1, 0.62, 0.3), PI = Math.PI;

export class House3D {
  /* on: { pick(roomId), floor(floorId), frame(places, cameras, lights) }. photo: address of the ground photo. */
  constructor(canvas, house, on, photo) {
    this.canvas = canvas; this.house = house; this.on = on; this.photo = photo;
    this.view = { floor: "all", selected: null, camera: null };
    this.looks = {}; this.rooms = {}; this.windows = []; this.pickable = []; this.floors = {}; this.slices = []; this.glows = []; this.bulbs = []; this.made = {}; this.lights = []; this.shine = new Map();
    this.yaw = 0.62; this.pitch = 0.62; this.zoom = 1; this.seed = 7;
    this.calm = matchMedia("(prefers-reduced-motion: reduce)");
    this.renderer = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
    this.renderer.toneMapping = T.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.ratio = Math.min(devicePixelRatio || 1, 2);
    this.scene = new T.Scene();
    this.camera = new T.PerspectiveCamera(30, 1, 1, 400);
    this.makeMaterials(); this.makeLight(); this.makeGround();
    house.floors.forEach(f => this.makeFloor(f));
    house.blocks.forEach(b => this.makeBlock(b));
    house.furniture.filter(f => f.floor === "outside").forEach(f => this.furnish(this.scene, f, 0));
    this.makeFences(); this.makeOutside(); this.makeCameras(); this.makeLamps();
    this.outline = new T.Group(); this.marker = new T.MeshBasicMaterial({ color: "#ff6a2b", depthTest: false, transparent: true, toneMapped: false });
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
    if (metres) t.repeat.set(1 / (metres[0] || metres), 1 / (metres[1] || metres));
    return t;
  }

  /* A colour, a bit lighter or darker. */
  tone(color, times = 1, chance = 0) {
    const n = parseInt(color.slice(1), 16), k = times * (1 + (this.random() - 0.5) * chance);
    return `rgb(${[n >> 16, (n >> 8) & 255, n & 255].map(v => Math.min(255, v * k) | 0)})`;
  }

  /* Bricks, planks and roof tiles in the colour of the house file. */
  surface(kind, color) {
    const key = kind + color; if (this.made[key]) return this.made[key];
    if (kind === "plaster") return (this.made[key] = this.make(color));
    const draw = {
      brick: (g, s) => {
        g.fillStyle = "#8d8279"; g.fillRect(0, 0, s, s);
        for (let r = 0; r < 26; r++) for (let i = -1; i < 9; i++) { g.fillStyle = this.tone(color, [1, 0.88, 1.12, 0.8][this.random() * 4 | 0], 0.22); g.fillRect(i * 64 + (r % 2 ? 32 : 0) + 1.5, r * 19.7 + 1.5, 61, 16.6); }
      },
      wood: (g, s) => {
        const h = s / 8;
        for (let i = 0; i < 8; i++) {
          g.fillStyle = this.tone(color, i % 2 ? 1 : 0.88, 0.16); g.fillRect(0, i * h, s, h); g.strokeStyle = "rgba(0,0,0,.12)";
          for (let k = 0; k < 4; k++) { const y = i * h + this.random() * h; g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(s * 0.3, y + 5, s * 0.6, y - 5, s, y); g.stroke(); }
          g.fillStyle = "rgba(0,0,0,.4)"; g.fillRect(0, i * h, s, 5);
        }
      },
      roof: (g, s) => {
        const q = s / 8;
        for (let r = 0; r < 8; r++) for (let i = 0; i < 8; i++) {
          const a = g.createLinearGradient(i * q, 0, i * q + q, 0); a.addColorStop(0, this.tone(color, 0.6)); a.addColorStop(0.45, this.tone(color, 1.3, 0.16)); a.addColorStop(1, this.tone(color, 0.5));
          g.fillStyle = a; g.fillRect(i * q, r * q, q, q); g.fillStyle = "rgba(0,0,0,.5)"; g.fillRect(i * q, r * q + q * 0.87, q, q * 0.13);
        }
      },
    }[kind], map = this.picture(512, draw, { brick: 1.9, wood: 1.6, roof: [1.8, 2.2] }[kind]);
    return (this.made[key] = this.make("#ffffff", { map, bumpMap: map, bumpScale: kind === "roof" ? 2 : 1, roughness: kind === "roof" ? 0.7 : 0.85 }));
  }

  makeMaterials() {
    const square = (base, line) => (g, s) => {
      g.fillStyle = line; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { g.fillStyle = base; g.fillRect(i * 64 + 1.5, j * 64 + 1.5, 61, 61); g.fillStyle = `rgba(0,0,0,${0.07 * this.random()})`; g.fillRect(i * 64, j * 64, 64, 64); }
    };
    this.flooring = {
      wood: this.picture(512, (g, s) => {
        const h = s / 10;
        for (let i = 0; i < 10; i++) for (let x = -this.random() * 250; x < s;) {
          const long = 190 + this.random() * 160; g.fillStyle = this.tone(this.random() < 0.5 ? "#b08a5e" : "#a07a50", 1, 0.16); g.fillRect(x, i * h, long, h); g.strokeStyle = "rgba(0,0,0,.1)";
          for (let k = 0; k < 4; k++) { const y = i * h + this.random() * h; g.beginPath(); g.moveTo(x, y); g.bezierCurveTo(x + 80, y + 4, x + 150, y - 4, x + long, y + 2); g.stroke(); }
          g.fillStyle = "rgba(0,0,0,.4)"; g.fillRect(x, i * h, 2, h); g.fillRect(x, i * h, long, 2); x += long;
        }
      }, 2.2),
      tile: this.picture(256, square("#b8b5ae", "#8f8c87"), 2.4),
      white_tile: this.picture(256, square("#d8d6d1", "#a5a29c"), 2.4),
      stone: this.picture(256, square("#8f8d89", "#7d7b77"), 6),
      carpet: this.picture(128, (g, s) => { g.fillStyle = "#8b8790"; g.fillRect(0, 0, s, s); for (let i = 0; i < 2500; i++) { g.fillStyle = this.random() < 0.5 ? "#7d7982" : "#99959e"; g.fillRect(this.random() * s, this.random() * s, 2, 2); } }, 1),
    };
    const leaves = this.picture(256, (g, s) => {
      g.fillStyle = "#8b9a7a"; g.fillRect(0, 0, s, s);
      for (let i = 0; i < 2600; i++) { g.fillStyle = this.tone(["#6f8060", "#b9c8a2", "#dfe8c8", "#5a6a4c"][this.random() * 4 | 0], 1, 0.2); g.beginPath(); g.ellipse(this.random() * s, this.random() * s, 5, 2.6, this.random() * 3, 0, 7); g.fill(); }
    }); leaves.repeat.set(2, 2);
    const slats = this.picture(128, (g, s) => { for (let i = 0; i < 16; i++) { g.fillStyle = "#b9bcc0"; g.fillRect(0, i * 8, s, 8); g.fillStyle = "#6d7176"; g.fillRect(0, i * 8 + 6, s, 2); } }, 0.9);
    this.windowLight = this.picture(128, (g, s) => {
      const a = g.createRadialGradient(64, 40, 6, 64, 60, 90); a.addColorStop(0, "#fff0cc"); a.addColorStop(0.5, "#ffc878"); a.addColorStop(1, "#c87a35"); g.fillStyle = a; g.fillRect(0, 0, s, s);
      g.fillStyle = "rgba(120,62,25,.5)"; for (const x of [0, 104]) for (let i = 0; i < 4; i++) g.fillRect(x + i * 6, 0, 4, s);
      g.fillStyle = "rgba(70,35,15,.45)"; g.fillRect(24, 96, 80, 32);
    });
    this.glowing = this.picture(128, (g, s) => { const a = g.createRadialGradient(64, 64, 0, 64, 64, 64); a.addColorStop(0, "rgba(255,205,135,1)"); a.addColorStop(0.4, "rgba(255,160,80,.42)"); a.addColorStop(1, "rgba(255,130,50,0)"); g.fillStyle = a; g.fillRect(0, 0, s, s); });
    const m = (color, extra) => new T.MeshStandardMaterial({ color, roughness: 0.85, ...extra });
    this.m = {
      white: m("#e9e6df"), dark: m("#2b2d31"), door: m("#35383d"), zinc: m("#8d9298", { roughness: 0.5 }), slat: m("#ffffff", { map: slats, roughness: 0.6 }), stone: m("#8f8d89"),
      wood: m("#8a6442"), light: m("#dfdbd2"), cloth: m("#6f7781"), rust: m("#b56238"), black: m("#1d1f22"), leaf: m("#4a6a3a", { map: leaves }), leaf2: m("#5c7c45", { map: leaves }), hedge: m("#466339", { map: leaves }), bark: m("#5a4636"),
    };
    this.make = m;
  }

  makeLight() {
    this.sky = new T.HemisphereLight(0xa9bbe0, 0x5a4a3a, 2.5); this.scene.add(this.sky);
    const sun = new T.DirectionalLight(0xffcfa3, 3.1), c = this.bounds();
    sun.position.set(c.x - 24, 30, c.z + 22); sun.target.position.set(c.x, 0, c.z);
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0006; sun.shadow.normalBias = 0.03;
    const r = c.radius + 8; Object.assign(sun.shadow.camera, { left: -r, right: r, top: r, bottom: -r, near: 1, far: 130 });
    this.scene.add(sun, sun.target); this.sun = sun;
    const fill = new T.DirectionalLight(0x8fa6d0, 1.6); fill.position.set(c.x + 12, 8, c.z - 10); this.scene.add(fill);
  }

  bounds(points) {
    if (!points) {
      points = this.house.rooms.flatMap(r => (r.floor !== "outside" && r.points) || []);
      for (const { rect: [x1, y1, x2, y2], background } of this.house.blocks) if (!background) points.push([x1, y1], [x2, y2]);
      if (!points.length) points = this.house.rooms.flatMap(r => r.points || [r.position]);
    }
    const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
    const x1 = Math.min(...xs), x2 = Math.max(...xs), y1 = Math.min(...ys), y2 = Math.max(...ys);
    return { x: (x1 + x2) / 2, z: (y1 + y2) / 2, radius: Math.max(3, Math.hypot(x2 - x1, y2 - y1) / 2) };
  }

  makeGround() {
    const c = this.bounds(), { ground } = this.house, real = ground && this.photo, r = c.radius * 3 + 12;
    const [w, d] = real ? ground.size : [2 * r, 2 * r], [x, z] = real ? ground.center : [c.x, c.z];
    let map;
    if (real) {
      map = new T.TextureLoader().load(this.photo, () => this.ask()); map.colorSpace = T.SRGBColorSpace; map.anisotropy = 8; this.groundMap = map;
    } else {
      map = this.picture(256, (g, s) => { g.fillStyle = "#4a5638"; g.fillRect(0, 0, s, s); for (let i = 0; i < 5000; i++) { g.fillStyle = ["#424e32", "#525f3d", "#59663f"][this.random() * 3 | 0]; g.fillRect(this.random() * s, this.random() * s, 2, 3); } });
      map.repeat.set(r / 2, r / 2);
    }
    const fade = this.picture(256, (g, s) => {
      if (real) { // soft edges, the middle stays clear
        for (let i = 0; i < 32; i++) { const k = 255 * i / 31 | 0; g.fillStyle = `rgb(${k},${k},${k})`; g.fillRect(i, i, s - 2 * i, s - 2 * i); }
      } else { const a = g.createRadialGradient(s / 2, s / 2, s * 0.2, s / 2, s / 2, s / 2); a.addColorStop(0, "#fff"); a.addColorStop(1, "#000"); g.fillStyle = a; g.fillRect(0, 0, s, s); }
    });
    const o = new T.Mesh(new T.PlaneGeometry(w, d), this.make("#fff", { map, alphaMap: fade, transparent: true, roughness: 1 }));
    o.rotation.x = -PI / 2; o.position.set(x, -0.02, z); o.receiveShadow = true; o.renderOrder = -1; this.scene.add(o);
    const trees = this.house.trees; if (!trees.length) return;
    const crowns = [this.crown(14, 10), this.crown(14, 10), this.crown(14, 10), this.crown(8, 6)], lots = [[], [], [], []], trunks = [], still = new T.Quaternion();
    for (const t of trees) {
      const h = t.height, tall = t.kind === "tall", wide = Math.min(3.6, h * (tall ? 0.3 : 0.27)), far = Math.hypot(t.x - c.x, t.y - c.z) > c.radius * 3.4, n = far ? 6 : tall ? 22 : 15;
      trunks.push(new T.Matrix4().compose(new T.Vector3(t.x, h * 0.25, t.y), still, new T.Vector3(h * 0.022, h * 0.5, h * 0.022)));
      for (let i = 0; i < n; i++) {
        const u = (i + 0.5) / n, y = (tall ? 0.14 + 0.8 * u : 0.36 + 0.58 * u) * h, w = tall ? wide * (1.05 - 0.75 * u) : wide * Math.sin(PI * (0.18 + 0.72 * u)), a = i * 2.4;
        lots[far ? 3 : tall ? 1 : i % 2 ? 0 : 2].push(this.leaf(t.x + Math.cos(a) * w * 0.62, y, t.y + Math.sin(a) * w * 0.62, far ? w * 0.8 + 0.4 : w * 0.62 + 0.22));
      }
    }
    [this.m.leaf2, this.m.hedge, this.m.leaf, this.m.leaf].forEach((m, i) => this.many(crowns[i], m, lots[i]));
    this.many(new T.CylinderGeometry(0.6, 1, 1, 7), this.m.bark, trunks);
  }

  /* An uneven ball of leaves. */
  crown(across, down) {
    const g = new T.SphereGeometry(1, across, down), a = g.attributes.position, f = this.random() * 9;
    if (across > 8) for (let i = 0; i < a.count; i++) { const x = a.getX(i), y = a.getY(i), z = a.getZ(i), k = 1 + 0.09 * Math.sin(x * 9 + f) * Math.cos(z * 8 + f) + 0.06 * Math.sin(y * 13); a.setXYZ(i, x * k, y * k, z * k); }
    g.computeVertexNormals(); return g;
  }

  leaf(x, y, z, size) { return new T.Matrix4().compose(new T.Vector3(x, y, z), new T.Quaternion().setFromEuler(new T.Euler(this.random() * 3, this.random() * 3, 0)), new T.Vector3(size, size, size)); }

  many(geometry, material, places) {
    if (!places.length) return;
    const o = new T.InstancedMesh(geometry, material, places.length); places.forEach((p, i) => o.setMatrixAt(i, p));
    o.castShadow = o.receiveShadow = true; this.scene.add(o);
  }

  makeFences() {
    const hedge = [];
    for (const f of this.house.fences) {
      const m = this.make(f.color);
      for (let i = 1; i < f.points.length; i++) {
        const [ax, ay] = f.points[i - 1], [bx, by] = f.points[i], long = Math.hypot(bx - ax, by - ay); if (long < 0.05) continue;
        if (f.style === "hedge") {
          for (let k = 0; k < long * 1.7; k++) { const t = k / (long * 1.7); hedge.push(this.leaf(ax + (bx - ax) * t + (this.random() - 0.5) * 0.3, f.height * (0.5 + this.random() * 0.3), ay + (by - ay) * t, f.height * (0.5 + this.random() * 0.14))); }
          continue;
        }
        const g = new T.Group(), n = Math.max(1, Math.round(long / 2.4)); this.scene.add(g);
        g.position.set((ax + bx) / 2, 0, (ay + by) / 2); g.rotation.y = -Math.atan2(by - ay, bx - ax);
        if (f.style === "solid") { this.box(g, m, long, f.height, 0.08, 0, f.height / 2, 0); continue; }
        for (let k = 0; k <= n; k++) this.box(g, m, 0.1, f.height, 0.1, -long / 2 + (long * k) / n, f.height / 2, 0);
        for (const y of [0.45, 0.9]) this.box(g, m, long, 0.08, 0.05, 0, f.height * y, 0);
      }
    }
    this.many(this.crown(14, 10), this.m.hedge, hedge);
  }

  /* Places outside can be tapped. They are not visible themselves. */
  makeOutside() {
    this.outside = new T.Group(); this.scene.add(this.outside);
    const clear = new T.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
    for (const r of this.house.rooms) if (r.floor === "outside" && r.points) {
      const o = new T.Mesh(new T.ShapeGeometry(new T.Shape(r.points.map(([x, y]) => new T.Vector2(x, -y)))), clear);
      o.rotation.x = -PI / 2; o.position.y = 0.01; o.userData.room = r.id; this.outside.add(o); this.pickable.push(o);
    }
  }

  /* Light on the ground. It is as bright as the lights of its room. */
  pool(room, x, z, w, d, turn = 0, parent = this.scene) {
    const o = new T.Mesh(new T.PlaneGeometry(w, d), new T.MeshBasicMaterial({ map: this.glowing, transparent: true, opacity: 0, blending: T.AdditiveBlending, depthWrite: false }));
    const g = new T.Group(); g.position.set(x, 0.07, z); g.rotation.y = turn; o.rotation.x = -PI / 2; g.add(o); parent.add(g); this.glows.push({ room, m: o.material }); return o;
  }

  bulb(room, parent, w, h, d, x, y, z) {
    const o = new T.Mesh(new T.BoxGeometry(w, h, d), new T.MeshBasicMaterial({ color: "#ffe2ae" })); o.position.set(x, y, z); parent.add(o); this.bulbs.push({ room, o });
  }

  makeLamps() {
    for (const l of this.house.lamps) {
      this.box(this.scene, this.m.dark, 0.09, l.height, 0.09, l.x, l.height / 2, l.y);
      this.bulb(l.room, this.scene, 0.3, 0.15, 0.3, l.x, l.height, l.y); this.pool(l.room, l.x, l.y, l.radius * 2, l.radius * 2);
    }
    this.strings = new T.Group(); this.scene.add(this.strings); // they hang on the house, so not over an open floor
    for (const l of this.house.light_strings) {
      const drops = [], still = new T.Quaternion();
      for (let i = 1; i < l.points.length; i++) {
        const [ax, ay] = l.points[i - 1], [bx, by] = l.points[i], long = Math.hypot(bx - ax, by - ay), n = Math.max(1, Math.round(long * 6));
        for (let k = 0; k <= n; k++) drops.push(new T.Matrix4().compose(new T.Vector3(ax + ((bx - ax) * k) / n, l.height - 0.2 - (k % 3) * 0.07, ay + ((by - ay) * k) / n), still, new T.Vector3(1, 1, 1)));
        this.pool(l.room, (ax + bx) / 2, (ay + by) / 2 + 1, long + 4, 6, -Math.atan2(by - ay, bx - ax), this.strings);
      }
      const o = new T.InstancedMesh(new T.CylinderGeometry(0.03, 0.008, 0.3, 5), new T.MeshBasicMaterial({ color: "#ffe3b0" }), drops.length); drops.forEach((d, i) => o.setMatrixAt(i, d)); this.strings.add(o); this.bulbs.push({ room: l.room, o });
    }
  }

  makeCameras() {
    this.cones = {};
    for (const c of this.house.cameras) {
      const g = new T.Group(); g.position.set(c.x, c.height, c.y); g.rotation.y = PI - c.direction * PI / 180; this.scene.add(g);
      this.box(g, this.m.white, 0.12, 0.12, 0.3, 0, 0, 0.12); this.box(g, this.m.black, 0.08, 0.08, 0.04, 0, 0, 0.28, false);
      const cone = new T.Mesh(new T.CircleGeometry(c.range, 24, -PI / 2 - 0.6, 1.2), new T.MeshBasicMaterial({ color: "#8fd0ff", transparent: true, opacity: 0.35, depthWrite: false, depthTest: false, toneMapped: false }));
      cone.rotation.x = -PI / 2; cone.position.y = 0.12 - c.height; cone.renderOrder = 8; cone.visible = false; g.add(cone); this.cones[c.id] = cone;
      if (c.lamp_room) {
        for (const x of [-0.2, 0.2]) this.bulb(c.lamp_room, g, 0.2, 0.15, 0.05, x, 0.12, 0.2);
        this.pool(c.lamp_room, c.x, c.y, c.range * 0.95, c.range * 1.15, PI - c.direction * PI / 180).position.z = c.range / 2;
      }
    }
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
    if (o.type === "door" && o.width <= 1.3) { this.box(g, this.m.door, o.width, height, 0.06, 0, height / 2, 0.03); if (y < 0.1) this.box(g, this.m.stone, o.width + 0.5, 0.12, 0.6, 0, 0.06, 0.36); return; }
    if (o.type === "garage") { const n = Math.max(1, Math.round(height / 0.45)); for (let i = 0; i < n; i++) this.box(g, this.m.slat, o.width, height / n - 0.02, 0.06, 0, (height * (i + 0.5)) / n, 0.03); return; }
    const glass = this.make("#18222e", { roughness: 0.15, metalness: 0.3, emissive: "#ffffff", emissiveMap: this.pane(o.width, height), emissiveIntensity: 0 });
    this.box(g, glass, o.width, height, 0.04, 0, height / 2, 0.03, false);
    const bars = Math.max(1, Math.round(o.width / 0.9));
    for (let i = 1; i < bars; i++) this.box(g, this.m.white, 0.05, height, 0.05, -o.width / 2 + (o.width * i) / bars, height / 2, 0.04, false);
    const blind = o.blind !== false && this.box(g, this.m.slat, o.width + 0.02, height, 0.04, 0, height / 2, 0.08, false);
    if (o.sill > 0.1) this.box(g, this.m.stone, o.width + 0.3, 0.07, 0.2, 0, -0.1, 0.06);
    if (blind) this.box(g, this.m.zinc, o.width + 0.2, 0.17, 0.18, 0, height + 0.1, 0.08);
    this.windows.push({ room, glass, blind, height });
  }

  /* The light behind one window, stretched to its size. */
  pane(w, h) { const t = this.windowLight.clone(); t.repeat.set(1 / w, 1 / h); return t; }

  makeFloor(floor) {
    const g = new T.Group(); this.scene.add(g); this.floors[floor.id] = g;
    const rooms = this.house.rooms.filter(r => r.floor === floor.id), y0 = floor.elevation, cut = this.cut(floor);
    for (const room of rooms) {
      const shape = new T.Shape(room.points.map(([x, y]) => new T.Vector2(x, -y)));
      const o = new T.Mesh(new T.ShapeGeometry(shape), room.locked ? this.roomMaterial(room.id, "floor", "#2c2e34") : this.roomMaterial(room.id, "floor", "#ffffff", this.flooring[room.flooring]));
      o.rotation.x = -PI / 2; o.position.y = y0 + 0.02; o.receiveShadow = true; o.userData.room = room.id; g.add(o); if (!room.locked) this.pickable.push(o);
    }
    this.makeWalls(g, floor, 0, cut);
    // The doors and windows of the outside. While you walk, the inside has its own.
    const openings = new T.Group(); g.add(openings); g.userData.openings = openings;
    for (const w of walls(this.house, floor.id)) if (w.outside) for (const o of w.openings) {
      const high = Math.min(o.sill + o.height, cut) - o.sill;
      if (high > 0.15) this.opening(openings, o, o.x - w.nx * 0.14, y0 + o.sill, o.y - w.ny * 0.14, Math.atan2(-w.nx, -w.ny), high, w.room);
    }
    this.house.furniture.filter(f => f.floor === floor.id).forEach(f => this.furnish(g, f, y0 + 0.03, rooms.find(r => inside(r.points, f.x, f.y))));
  }

  cut(floor) { return Math.min(CUT, floor.height); }

  /* The walls of a floor, from this height to that height. */
  makeWalls(g, floor, bottom, top) {
    const rooms = this.house.rooms.filter(r => r.floor === floor.id), y0 = floor.elevation, own = this.house.blocks.find(b => !b.background), outsideWall = this.surface(own?.material || "brick", own?.walls || "#8a5341");
    for (const w of walls(this.house, floor.id)) {
      const turn = -Math.atan2(w.dy, w.dx), inner = this.roomMaterial(w.room, "wall", "#dedad3");
      const part = (from, to, a, b) => {
        const low = Math.max(a, bottom), high = Math.min(b, top); if (to - from < 0.01 || high - low < 0.01) return;
        const mid = (from + to) / 2, put = (material, thick, shift) => {
          const o = this.box(g, material, to - from + (shift < 0 ? 0.02 : 0), high - low, thick, w.x + w.dx * mid + w.nx * shift, y0 + (low + high) / 2, w.y + w.dy * mid + w.ny * shift);
          o.rotation.y = turn;
        };
        put(inner, 0.06, 0.03);
        if (w.outside) put(outsideWall, 0.14, -0.07);
      };
      let at = 0;
      for (const o of w.openings) {
        part(at, o.from, 0, top); part(o.from, o.to, 0, o.sill);
        part(o.from, o.to, o.sill + o.height, top);
        at = Math.max(at, o.to);
      }
      part(at, w.length, 0, top);
    }
    for (const p of this.house.partitions.filter(p => p.floor === floor.id)) for (let i = 1; i < p.points.length; i++) {
      const [ax, ay] = p.points[i - 1], [bx, by] = p.points[i], room = rooms.find(r => inside(r.points, (ax + bx) / 2, (ay + by) / 2));
      this.box(g, room ? this.roomMaterial(room.id, "wall", "#dedad3") : this.m.white, Math.hypot(bx - ax, by - ay), top - bottom, 0.08, (ax + bx) / 2, y0 + (bottom + top) / 2, (ay + by) / 2).rotation.y = -Math.atan2(by - ay, bx - ax);
    }
  }

  furnish(parent, f, y0, room) {
    const o = new T.Group(); o.position.set(f.x, y0, f.y); o.rotation.y = -f.rotation * PI / 180; parent.add(o);
    const colors = { ...COLORS, own: f.color }, material = key => (room ? this.roomMaterial(room.id, key === "own" ? f.color : key, colors[key]) : this.surface("plaster", colors[key]));
    (FURNITURE[f.type] || FURNITURE.box)((key, x, y, z, w, h, d) => this.box(o, material(key), w, h, d, x, y + h / 2, z), f.width, f.depth, f.height);
  }

  makeBlock(block) {
    const [x1, y1, x2, y2] = block.rect, { eave } = block, t = block.open ? 0 : 0.14, turn = -block.rotation * PI / 180;
    const flat = block.shape === "flat" || block.ridge - eave < 0.05, lean = block.shape === "lean", rise = flat ? 0 : block.ridge - eave;
    const wall = this.surface(block.material, block.walls), photo = block.roof === "photo" && this.groundMap, roof = this.surface("roof", block.roof === "photo" ? "#4a4642" : block.roof);
    const floors = this.house.floors, parts = [], w = x2 - x1, d = y2 - y1;
    const group = part => { const g = new T.Group(); g.position.set((x1 + x2) / 2, 0, (y1 + y2) / 2); g.rotation.y = turn; this.scene.add(g); parts.push({ g, ...part }); return g; };
    /* One slice of wall per floor, so the upper floors can be taken off. */
    if (block.open) {
      const g = group({ level: 0 }), n = [Math.max(1, Math.round(w / 3)), Math.max(1, Math.round(d / 3))];
      for (let i = 0; i <= n[0]; i++) for (let k = 0; k <= n[1]; k++) if (!i || !k || i === n[0] || k === n[1]) this.box(g, wall, 0.14, eave, 0.14, -w / 2 + 0.07 + ((w - 0.14) * i) / n[0], eave / 2, -d / 2 + 0.07 + ((d - 0.14) * k) / n[1]);
    } else floors.forEach((f, i) => {
      if (block.background && i) return;
      const low = i ? f.elevation : 0, high = block.background || i === floors.length - 1 ? eave : Math.min(eave, floors[i + 1].elevation);
      if (high - low < 0.05) return;
      const g = group({ level: i }), h = high - low, y = (low + high) / 2;
      for (const s of [-1, 1]) { this.box(g, wall, w + 2 * t, h, t, 0, y, s * (d + t) / 2); this.box(g, wall, t, h, d, s * (w + t) / 2, y, 0); }
      if (block.window_room && !i) for (const [u, v, a, long] of [[0, d / 2 + t, 0, w], [0, -d / 2 - t, PI, w], [w / 2 + t, 0, PI / 2, d], [-w / 2 - t, 0, -PI / 2, d]]) {
        if (long > 2) this.opening(g, { type: "window", width: 0.95, sill: 0.95, blind: false }, u, 0.95, v, a, Math.min(0.8, eave - 1.1), block.window_room);
      }
      if (block.background) return;
      for (const e of walls(this.house, f.id)) if (e.outside) for (const o of e.openings) {
        if (!onBlock(block, o.x, o.y, 0.3)) continue;
        const height = Math.min(o.height, high - f.elevation - o.sill - 0.05), [u, v] = toBlock(block, o.x - e.nx * (t + 0.01), o.y - e.ny * (t + 0.01));
        if (height > 0.15) this.opening(g, o, u, f.elevation + o.sill, v, Math.atan2(-e.nx, -e.ny) - turn, height, e.room);
      }
    });
    /* The roof, in the direction of its ridge. It is cut at every floor, for the view into an attic. */
    const quarter = lean ? { front: 0, right: 1, back: 2, left: 3 }[block.high_side] : block.direction === "y" ? 1 : 0, side = quarter % 2 === 1;
    const half = (side ? w : d) / 2 + t, end = (side ? d : w) / 2 + t, [first, last] = side ? [block.extend[1], block.extend[0]] : block.extend;
    const from = -end - Math.max(0, first), to = end + Math.max(0, last), long = to - from, mid = (from + to) / 2;
    const cuts = [0, ...(lean ? [] : floors.map(f => f.elevation - eave).filter(h => h > 0.1 && h < rise - 0.1)), rise];
    const edge = h => (lean ? -half + (2 * half * h) / rise : -half * (1 - h / rise)); // place of the roof at this height
    for (let i = 1; i < cuts.length; i++) {
      const low = cuts[i - 1], high = cuts[i], holder = group({ roof: eave + high }), top = new T.Group(); holder.add(top); top.position.y = eave; top.rotation.y = (quarter * PI) / 2;
      if (flat) { this.box(top, roof, long + 0.3, 0.14, 2 * half + 0.3, mid, 0.07, 0); break; }
      const a = Math.atan2(high - low, edge(high) - edge(low)), over = low ? 0 : 0.35;
      for (const s of lean ? [1] : [1, -1]) {
        const z0 = edge(low) - Math.cos(a) * over, h0 = low - Math.sin(a) * over, z1 = edge(high) + (lean ? 0.2 * Math.cos(a) : 0), h1 = high + (lean ? 0.2 * Math.sin(a) : 0);
        const o = this.box(top, roof, long + 0.5, 0.12, Math.hypot(z1 - z0, h1 - h0), mid, (h0 + h1) / 2 + 0.07, (s * (z0 + z1)) / 2); o.rotation.x = -s * a;
        if (photo) this.fromPhoto(o, photo);
        if (!low) this.box(top, this.m.zinc, long + 0.5, 0.1, 0.12, mid, h0, s * (z0 - 0.03));
        if (!block.background && !lean) for (const k of this.house.skylights) {
          if (!onBlock(block, k.x, k.y)) continue;
          const [u, v] = toBlock(block, k.x, k.y), [lx, lz] = side ? [-v, u] : [u, v], h = rise * (1 - Math.abs(lz) / half);
          if (Math.sign(lz || 1) !== -s || h < low || h >= high) continue;
          const g = new T.Group(); g.position.set(lx, h + 0.16, lz); g.rotation.x = -s * a; top.add(g);
          const glass = this.make("#18222e", { roughness: 0.15, metalness: 0.3, emissive: "#ffffff", emissiveMap: this.pane(k.width, k.length), emissiveIntensity: 0 });
          this.box(g, this.m.dark, k.width + 0.14, 0.08, k.length + 0.14, 0, 0, 0); this.box(g, glass, k.width, 0.04, k.length, 0, 0.04, 0, false);
          const below = [...floors].reverse().map(f => this.house.rooms.find(q => q.floor === f.id && inside(q.points, k.x, k.y))).find(Boolean);
          this.windows.push({ room: below?.id, glass });
        }
      }
      if (high === rise) this.box(top, roof, long + 0.5, 0.12, 0.24, mid, rise + 0.12, lean ? half : 0);
      if (high === rise && !block.background) for (const c of this.house.chimneys) if (onBlock(block, c.x, c.y, 0.3)) {
        const [u, v] = toBlock(block, c.x, c.y), [x, z] = side ? [-v, u] : [u, v], low2 = rise * (1 - Math.min(1, Math.abs(z) / half)) - 0.4, tall = c.top - eave - low2; if (tall < 0.2) continue;
        this.box(top, this.surface("brick", c.color), c.width, tall, c.width, x, low2 + tall / 2, z); this.box(top, this.m.stone, c.width + 0.15, 0.08, c.width + 0.15, x, low2 + tall, z);
      }
      if (block.open) continue;
      const shape = new T.Shape((lean ? [[edge(low), low], [half, low], [half, high], [edge(high), high]] : [[edge(low), low], [-edge(low), low], [-edge(high), high], [edge(high), high]]).map(p => new T.Vector2(-p[0], p[1])));
      const gable = new T.ExtrudeGeometry(shape, { depth: 0.14, bevelEnabled: false });
      for (const x of [from, to - 0.14]) { const o = new T.Mesh(gable, wall); o.rotation.y = PI / 2; o.position.x = x; o.castShadow = o.receiveShadow = true; top.add(o); }
      if (lean) this.box(top, wall, long, rise, 0.14, mid, rise / 2, half - 0.07);
    }
    this.slices.push({ block, parts });
    if (!block.background) parts.forEach(p => p.g.traverse(o => { if (o.isMesh) { o.userData.shell = true; this.pickable.push(o); } }));
  }

  /* A roof with the colours of the photo from above. */
  fromPhoto(o, map) {
    const { center, size } = this.house.ground, v = new T.Vector3(), a = o.geometry.attributes.position, uv = o.geometry.attributes.uv;
    o.updateWorldMatrix(true, false);
    for (let i = 0; i < a.count; i++) { v.fromBufferAttribute(a, i).applyMatrix4(o.matrixWorld); uv.setXY(i, (v.x - center[0]) / size[0] + 0.5, 0.5 - (v.z - center[1]) / size[1]); }
    o.material = this.made.photo || (this.made.photo = this.make("#cfcbd2", { map, roughness: 0.9 }));
  }

  /* --- walking --- */
  get walking() { return Boolean(this.tour?.on); }

  /* Walk to a room, or start walking there. */
  walkTo(room, now = false) {
    if (!this.walking) {
      this.tour ||= new Walk(this, id => this.on.enter(id)); this.tour.on = now = true; this.tour.room = null; this.walk = null; this.last = 0;
      Object.assign(this.camera, { fov: 66, near: 0.08 }); this.camera.updateProjectionMatrix(); this.scene.background = new T.Color("#a9bdd3"); this.sun.shadow.bias = -0.0001; this.sky.intensity = 1.5; this.sky.groundColor.set("#a39382");
    }
    this.view.floor = this.house.rooms.find(r => r.id === room).floor; this.view.selected = room; this.view.camera = null;
    this.tour.go(room, now); this.tour.setLights(this.lights); this.apply();
  }

  stopWalking() {
    if (!this.walking) return;
    this.tour.on = false; this.tour.hide(); this.scene.background = null; this.sun.shadow.bias = -0.0006; this.sky.intensity = 2.5; this.sky.groundColor.set(0x5a4a3a); Object.assign(this.camera, { fov: 30, near: 1 }); this.camera.updateProjectionMatrix();
    this.now = this.goal(); this.apply();
  }

  /* --- what is shown --- */
  set(view) { Object.assign(this.view, view); this.apply(); this.move(); }

  setLooks(looks) {
    if (JSON.stringify(looks) === JSON.stringify(this.looks)) return;
    this.looks = looks; this.glow(); this.ask();
  }

  /* lights: [{ id, floor, x, y, level (0-1), color }]. Each light shines on the floor below it. */
  setLights(lights) {
    if (JSON.stringify(lights) === JSON.stringify(this.lights)) return;
    this.lights = lights;
    const key = l => `${l.room} ${l.id}`, wanted = new Set(lights.map(key));
    for (const [id, o] of this.shine) if (!wanted.has(id)) { o.removeFromParent(); o.geometry.dispose(); o.material.dispose(); this.shine.delete(id); }
    for (const l of lights) {
      let o = this.shine.get(key(l)); const f = this.house.floors.find(q => q.id === l.floor);
      if (!o) {
        const size = f ? 2.6 : 4;
        o = new T.Mesh(new T.PlaneGeometry(size, size), new T.MeshBasicMaterial({ map: this.glowing, transparent: true, blending: T.AdditiveBlending, depthWrite: false }));
        o.rotation.x = -PI / 2; (f ? this.floors[f.id] : this.outside).add(o); this.shine.set(key(l), o);
      }
      o.position.set(l.x, (f?.elevation || 0) + 0.08, l.y); o.visible = l.level > 0; o.userData.opacity = 0.25 + l.level * 0.5; o.material.opacity = this.use || this.walking ? 0 : o.userData.opacity; o.material.color.set(l.color || "#ffffff");
    }
    this.tour?.setLights(lights);
    this.ask();
  }

  /* Colour the rooms by the power they use now: { room: watt }. null: back to the lights. */
  setUse(use) {
    if (JSON.stringify(use) === JSON.stringify(this.use ?? null)) return;
    this.use = use; this.glow(); this.ask();
  }

  glow() {
    const { use } = this;
    for (const o of this.shine.values()) if (o.parent) o.material.opacity = use || this.walking ? 0 : o.userData.opacity ?? o.material.opacity;
    for (const [id, own] of Object.entries(this.rooms)) {
      if (use || this.tinted) for (const key in own) {
        const m = own[key]; m.userData.warm ??= m.emissive.clone(); m.userData.plain ??= m.color.clone(); m.color.copy(m.userData.plain);
        if (use && id in use) { m.emissive.setHSL(useHue(use[id]) / 360, 0.9, 0.45); m.color.multiplyScalar(0.3); m.emissiveIntensity = key === "floor" ? 0.9 : 0.4; } else { m.emissive.copy(m.userData.warm); m.emissiveIntensity = 0; }
      }
      if (use) continue;
      const light = this.looks[id]?.light || 0;
      for (const key in own) own[key].emissiveIntensity = light * (key === "floor" ? 0.7 : 0.45);
    }
    this.tinted = Boolean(use);
    for (const g of this.glows) g.m.opacity = this.lit(g.room) ? 0.25 + this.lit(g.room) * 0.6 : 0;
    for (const b of this.bulbs) b.o.visible = this.lit(b.room) > 0;
    for (const w of this.windows) {
      const { light = 0, open = 1 } = this.looks[w.room] || {}, closed = 1 - open;
      if (w.glass) w.glass.emissiveIntensity = light ? 0.4 + light : 0;
      if (!w.blind) continue;
      w.blind.visible = closed > 0.02; w.blind.scale.y = Math.max(0.02, closed); w.blind.position.y = w.height * (1 - closed / 2);
    }
  }

  lit(id) { return this.looks[id]?.light || 0; }

  apply() {
    const { floor, selected } = this.view, level = this.house.floors.findIndex(f => f.id === floor);
    for (const [id, g] of Object.entries(this.floors)) { g.visible = id === floor; g.userData.openings.visible = !this.walking; }
    for (const { block, parts } of this.slices) {
      const cut = level >= 0 && this.house.floors.some((f, i) => i >= level && blockHasFloor(this.house, block, f.id));
      for (const p of parts) p.g.visible = !cut || (p.roof ? p.roof <= this.house.floors[level].elevation + 0.01 : p.level < level);
    }
    const room = this.house.rooms.find(r => r.id === selected), whole = floor === "all" || floor === "outside";
    this.strings.visible = whole;
    this.outline.children.forEach(o => o.geometry.dispose()); this.outline.clear();
    this.outline.visible = Boolean(room?.points) && !this.walking && (floor === "all" || floor === room.floor);
    if (this.outline.visible) {
      const f = this.house.floors.find(q => q.id === room.floor), y = !f ? 0.1 : f.elevation + (whole ? 0.1 : Math.min(CUT, f.height) + 0.04), wide = f ? (whole ? 0.11 : 0.08) : 0.2;
      room.points.forEach((a, i) => {
        const b = room.points[(i + 1) % room.points.length], o = new T.Mesh(new T.BoxGeometry(Math.hypot(b[0] - a[0], b[1] - a[1]) + wide, wide * 0.6, wide), this.marker);
        o.rotation.y = -Math.atan2(b[1] - a[1], b[0] - a[0]); o.position.set((a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2); o.renderOrder = 9; this.outline.add(o);
      });
    }
    this.outside.visible = floor === "outside" || floor === "all";
    for (const [id, cone] of Object.entries(this.cones)) cone.visible = id === this.view.camera;
    this.glow(); this.renderer.shadowMap.needsUpdate = true; this.ask();
  }

  /* --- camera --- */
  goal() {
    const { floor } = this.view, rooms = this.house.rooms.filter(r => r.floor === floor), f = this.house.floors.find(x => x.id === floor);
    const place = this.house.rooms.find(r => r.id === this.view.selected && r.floor === "outside"), eye = this.house.cameras.find(c => c.id === this.view.camera);
    let b = this.bounds();
    if (f && rooms.length) b = this.bounds(rooms.flatMap(r => r.points));
    else if (floor === "outside" && eye) { const a = eye.direction * PI / 180, k = eye.range / 2; b = { x: eye.x + Math.sin(a) * k, z: eye.y - Math.cos(a) * k, radius: Math.max(9, eye.range) }; }
    else if (floor === "outside" && place) { b = this.bounds(place.points || [place.position]); b.radius = Math.max(9, b.radius); }
    const aspect = this.camera.aspect, fov = this.camera.fov * PI / 360, narrow = Math.min(1, aspect * 0.8);
    return { x: b.x, y: f ? f.elevation : 1.5, z: b.z, yaw: this.yaw, pitch: f ? Math.max(this.pitch, 0.95) : this.pitch, far: (b.radius * (f ? 0.92 : 0.98) / Math.tan(fov) / narrow) * this.zoom };
  }

  turn(degrees) { if (this.walking) { this.tour.turn(degrees); return; } this.yaw += degrees * PI / 180; this.move(); }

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
      if (this.walking) { this.tour.drag(dx, dy); return; }
      this.yaw -= dx * 0.006; this.pitch = Math.min(1.4, Math.max(0.25, this.pitch + dy * 0.004));
      this.walk = null; this.now = this.goal(); this.ask();
    };
    const up = e => { if (pointers.delete(e.pointerId) && e.type === "pointerup" && moved < 6) this.tap(e); };
    const wheel = e => { if (!e.ctrlKey) return; e.preventDefault(); this.setZoom(this.zoom * Math.exp(e.deltaY * 0.002)); };
    const lost = e => { e.preventDefault(); }, back = () => { this.renderer.shadowMap.needsUpdate = true; this.ask(); };
    this.events = { pointerdown: down, pointermove: drag, pointerup: up, pointercancel: up, wheel, webglcontextlost: lost, webglcontextrestored: back };
    for (const [name, f] of Object.entries(this.events)) this.canvas.addEventListener(name, f, { passive: false });
  }

  setZoom(z) { if (this.walking) return; this.zoom = Math.min(1.6, Math.max(0.45, z)); this.walk = null; this.now = this.goal(); this.ask(); }

  tap(e) {
    const r = this.canvas.getBoundingClientRect(), ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, 1 - ((e.clientY - r.top) / r.height) * 2), this.camera);
    if (this.walking) { this.tour.tap(ray.ray.direction); return; }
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
    let busy = Boolean(this.walk);
    if (this.walking) busy = this.tour.move(Math.min(0.1, this.last ? (start - this.last) / 1000 : 0.016));
    else {
      const n = this.now, flat = Math.cos(n.pitch) * n.far;
      this.camera.position.set(n.x + Math.sin(n.yaw) * flat, n.y + Math.sin(n.pitch) * n.far, n.z + Math.cos(n.yaw) * flat);
      this.camera.lookAt(n.x, n.y, n.z); this.camera.updateMatrixWorld();
    }
    this.renderer.render(this.scene, this.camera);
    this.on.frame(this.places(), this.eyes(), this.spots());
    /* Draw with fewer pixels when moving is slow on this device. */
    if (busy) {
      if (this.last && start - this.last > 45) this.slow = (this.slow || 0) + 1;
      if (this.slow > 6 && this.ratio > 1) { this.ratio = 1; this.slow = 0; this.renderer.setPixelRatio(1); }
      this.last = start; this.ask();
    } else this.last = 0;
  }

  /* Where the names go, in pixels. */
  places() {
    if (this.walking) return [];
    const { floor } = this.view, w = this.canvas.clientWidth, h = this.canvas.clientHeight, v = new T.Vector3();
    return this.house.rooms.filter(r => !r.locked && (r.floor === floor || (floor === "all" && r.id === this.view.selected))).map(r => {
      const [x, y] = r.position || centre(r.points), f = this.house.floors.find(q => q.id === r.floor);
      v.set(x, (f?.elevation || 0) + 0.4, y).project(this.camera);
      return { id: r.id, x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h, front: v.z < 1 };
    });
  }

  /* Where the lights go, in pixels. A closed house has only the lights outside. */
  spots() {
    const { floor } = this.view, w = this.canvas.clientWidth, h = this.canvas.clientHeight, v = new T.Vector3();
    return this.lights.filter(l => l.floor === (floor === "all" ? "outside" : floor) && (!this.walking || this.tour.sees(l))).map(l => {
      v.set(l.x, this.walking ? this.tour.high() : this.high(l), l.y).project(this.camera);
      return { ...l, x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h, front: v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1 };
    });
  }

  high(l) { return (this.house.floors.find(q => q.id === l.floor)?.elevation || 0) + 0.3; }

  /* The place in the house under a point of the screen, at the height of this light. */
  under(l, clientX, clientY) {
    const r = this.canvas.getBoundingClientRect(), ray = new T.Raycaster();
    ray.setFromCamera(new T.Vector2(((clientX - r.left) / r.width) * 2 - 1, 1 - ((clientY - r.top) / r.height) * 2), this.camera);
    const { origin: o, direction: d } = ray.ray, t = (this.high(l) - o.y) / d.y;
    return t > 0 && Number.isFinite(t) ? [o.x + d.x * t, o.z + d.z * t] : null;
  }

  /* Where the camera buttons go. */
  eyes() {
    if (this.view.floor !== "all" && this.view.floor !== "outside") return [];
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight, v = new T.Vector3();
    return this.house.cameras.map(c => {
      v.set(c.x, c.height, c.y).project(this.camera);
      return { id: c.id, x: (v.x + 1) / 2 * w, y: (1 - v.y) / 2 * h, front: v.z < 1 && Math.abs(v.x) < 1 && Math.abs(v.y) < 1 };
    });
  }

  dispose() {
    this.gone = true; cancelAnimationFrame(this.waiting);
    for (const [name, f] of Object.entries(this.events)) this.canvas.removeEventListener(name, f);
    this.scene.traverse(o => { o.geometry?.dispose(); for (const m of [o.material].flat()) if (m) { m.map?.dispose(); m.alphaMap?.dispose(); m.emissiveMap?.dispose(); m.dispose(); } });
    this.renderer.dispose(); this.renderer.forceContextLoss();
  }
}

/* Simple furniture. The back is at -z. b(colour, x, bottom, z, width, height, depth) */
const COLORS = { wood: "#8a6442", light: "#e8e4dc", cloth: "#6f7781", sand: "#c2a98a", rust: "#b5623b", black: "#26272a", green: "#4f6b45", blue: "#4d6b86", steel: "#a9adb1" };
const FURNITURE = {
  box(b, w, d, h) { b("own", 0, 0, 0, w, h, d); },
  table(b, w, d, h) { b("wood", 0, h - 0.06, 0, w, 0.06, d); for (const s of [-1, 1]) for (const t of [-1, 1]) b("wood", s * (w / 2 - 0.08), 0, t * (d / 2 - 0.08), 0.07, h - 0.06, 0.07); },
  chair(b, w, d) { b("cloth", 0, 0.42, 0, w, 0.06, d - 0.05); b("cloth", 0, 0.48, -d / 2 + 0.05, w, 0.42, 0.05); for (const s of [-1, 1]) for (const t of [-1, 1]) b("wood", s * (w / 2 - 0.04), 0, t * (d / 2 - 0.06), 0.04, 0.42, 0.04); },
  office_chair(b, w, d) { b("black", 0, 0.42, 0, w * 0.85, 0.1, d * 0.85); b("black", 0, 0.52, -d / 2 + 0.1, w * 0.8, 0.5, 0.08); b("steel", 0, 0.05, 0, 0.07, 0.4, 0.07); b("black", 0, 0, 0, w * 0.8, 0.06, 0.09); b("black", 0, 0, 0, 0.09, 0.06, d * 0.8); },
  sofa(b, w, d) { b("rust", 0, 0.1, 0, w, 0.32, d); b("rust", 0, 0.42, -d / 2 + 0.13, w, 0.42, 0.24); for (const s of [-1, 1]) { b("rust", s * (w / 2 - 0.1), 0.42, 0.05, 0.19, 0.2, d - 0.12); b("sand", s * w * 0.2, 0.42, 0.08, w * 0.36, 0.1, d * 0.62); } },
  tv(b, w, d, h) { b("black", 0, 0.65, 0, w, h, 0.06); b("wood", 0, 0.1, 0.15, w * 1.05, 0.32, 0.34); },
  sideboard(b, w, d, h) { b("wood", 0, 0.06, 0, w, h - 0.06, d); b("light", 0, h, 0, w + 0.02, 0.03, d + 0.02); },
  counter(b, w, d, h) { b("light", 0, 0, 0, w, h - 0.04, d); b("black", 0, h - 0.04, 0, w, 0.05, d + 0.03); if (w > 1 && w < 1.6) b("steel", 0, h + 0.01, 0, 0.5, 0.02, 0.38); },
  stove(b, w, d, h) { b("steel", 0, 0, 0, w, h - 0.04, d); b("black", 0, h - 0.04, 0, w, 0.06, d + 0.03); },
  fridge(b, w, d) { b("steel", 0, 0, 0, w, 1.45, d); },
  cabinet(b, w, d) { b("light", 0, 0, 0, w, 1.45, d); },
  desk(b, w, d, h) { b("wood", 0, h - 0.05, 0, w, 0.05, d); b("light", -w / 2 + 0.22, 0, 0, 0.4, h - 0.05, d - 0.08); b("light", w / 2 - 0.04, 0, 0, 0.05, h - 0.05, d - 0.08); b("black", 0, h + 0.1, -d / 2 + 0.2, 0.75, 0.42, 0.04); b("black", 0, h, 0.08, 0.45, 0.02, 0.16); },
  washer(b, w, d, h) { b("light", 0, 0, 0, w, h, d); b("black", 0, 0.28, d / 2, 0.32, 0.32, 0.02); },
  bed(b, w, d) { b("wood", 0, 0, 0, w, 0.26, d); b("light", 0, 0.26, 0, w - 0.06, 0.2, d - 0.06); b(w > 1.6 ? "rust" : w > 1.2 ? "blue" : "green", 0, 0.4, d * 0.16, w, 0.12, d * 0.64); b("wood", 0, 0, -d / 2, w + 0.08, 0.9, 0.06); for (const s of w > 1.2 ? [-1, 1] : [0]) b("light", s * w * 0.24, 0.46, -d / 2 + 0.3, Math.min(0.65, w * 0.7), 0.12, 0.4); },
  bath(b, w, d, h) { b("light", 0, 0, 0, w, h, d); b("blue", 0, h - 0.02, 0, w - 0.18, 0.03, d - 0.18); },
  toilet(b, w, d) { b("light", 0, 0, 0.06, w * 0.9, 0.42, d - 0.15); b("light", 0, 0.3, -d / 2 + 0.1, w, 0.5, 0.18); },
  sink(b, w, d, h) { b("wood", 0, 0.3, 0, w, h - 0.36, d); b("light", 0, h - 0.06, 0, w + 0.02, 0.08, d + 0.02); },
  stairs(b, w, d, h) { const n = 9; for (let i = 0; i < n; i++) b("wood", 0, 0, d / 2 - ((i + 0.5) * d) / n, w, (h * (i + 1)) / n, d / n); },
};
