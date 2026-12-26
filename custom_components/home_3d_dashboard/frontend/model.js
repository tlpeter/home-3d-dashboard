/* Calculations without a screen, so they can be tested with Node. */

export const CUT = 1.35; // height of the walls when you look into a floor, in metres
const NEAR = 0.25; // an opening this close to a wall belongs to that wall

export function inside(points, x, y) {
  let hit = false;
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i], [bx, by] = points[j];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
  }
  return hit;
}

export function centre(points) {
  let area = 0, x = 0, y = 0;
  points.forEach(([ax, ay], i) => {
    const [bx, by] = points[(i + 1) % points.length], k = ax * by - bx * ay;
    area += k; x += (ax + bx) * k; y += (ay + by) * k;
  });
  return [x / (3 * area), y / (3 * area)];
}

/* The walls of one floor. `outside` is true when no other room is behind it.
   nx, ny points into the room. Openings are measured along the wall. */
export function walls(house, floor) {
  const rooms = house.rooms.filter(r => r.floor === floor), result = [];
  const openings = house.openings.filter(o => o.floor === floor);
  for (const room of rooms) {
    room.points.forEach((a, i) => {
      const b = room.points[(i + 1) % room.points.length];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (length < 0.01) return;
      const dx = (b[0] - a[0]) / length, dy = (b[1] - a[1]) / length, nx = -dy, ny = dx;
      const along = (x, y) => (x - a[0]) * dx + (y - a[1]) * dy;
      const away = (x, y) => Math.abs((x - a[0]) * nx + (y - a[1]) * ny);
      // Cut the wall where another room begins or ends.
      const cuts = new Set([0, length]);
      for (const other of rooms) for (const [x, y] of other.points) {
        const t = along(x, y);
        if (other !== room && away(x, y) < 0.05 && t > 0.05 && t < length - 0.05) cuts.add(t);
      }
      const sorted = [...cuts].sort((p, q) => p - q);
      for (let k = 1; k < sorted.length; k++) {
        const from = sorted[k - 1], to = sorted[k], mid = (from + to) / 2;
        if (to - from < 0.05) continue;
        const mx = a[0] + dx * mid - nx * 0.2, my = a[1] + dy * mid - ny * 0.2;
        const wall = {
          room: room.id, x: a[0] + dx * from, y: a[1] + dy * from, dx, dy, nx, ny, length: to - from,
          outside: !rooms.some(r => r !== room && inside(r.points, mx, my)), openings: [],
        };
        for (const o of openings) {
          const t = along(o.x, o.y);
          if (away(o.x, o.y) < NEAR && t >= from && t <= to) {
            wall.openings.push({ ...o, from: Math.max(0, t - from - o.width / 2), to: Math.min(to - from, t - from + o.width / 2) });
          }
        }
        wall.openings.sort((p, q) => p.from - q.from);
        result.push(wall);
      }
    });
  }
  return result;
}

/* Rooms are on this floor inside the block, so the block must be opened. */
export function blockHasFloor(house, block, floor) {
  if (block.background) return false;
  return house.rooms.some(r => {
    if (r.floor !== floor) return false;
    return onBlock(block, ...centre(r.points));
  });
}

/* A point on the plan, seen from the middle of a block and turned with it. */
export function toBlock(block, x, y) {
  const [x1, y1, x2, y2] = block.rect, a = ((block.rotation || 0) * Math.PI) / 180;
  const dx = x - (x1 + x2) / 2, dy = y - (y1 + y2) / 2;
  return [dx * Math.cos(a) + dy * Math.sin(a), dy * Math.cos(a) - dx * Math.sin(a)];
}

export function onBlock(block, x, y, margin = 0) {
  const [x1, y1, x2, y2] = block.rect, [u, v] = toBlock(block, x, y);
  return Math.abs(u) < (x2 - x1) / 2 + margin && Math.abs(v) < (y2 - y1) / 2 + margin;
}

const OFF = ["unavailable", "unknown"];
export const domain = id => id.split(".")[0];
const known = s => s && !OFF.includes(s.state);

/* Sort the entities of a room by what you can do with them. */
export function sortDevices(ids, states) {
  const out = { light: [], climate: [], cover: [], media_player: [], fan: [], switch: [], valve: [], lock: [], camera: [], temperature: null, humidity: null };
  for (const id of ids || []) {
    const s = states[id], d = domain(id);
    if (!s) continue;
    if (d === "sensor") {
      const kind = s.attributes.device_class;
      if ((kind === "temperature" || kind === "humidity") && known(s) && !out[kind]) out[kind] = s;
    } else if (Array.isArray(out[d])) out[d].push(s);
  }
  return out;
}

const SHOWN = ["light", "climate", "cover", "media_player", "fan", "switch", "valve", "lock", "camera"];

/* The devices you can choose for a room: first what is in it, then the rest of
   its area, and with a search text everything that fits. */
export function choosable(chosen, areaId, hass, text = "", limit = 60) {
  const { states, entities = {}, devices = {}, areas = {} } = hass, find = text.trim().toLowerCase();
  const list = Object.values(states).filter(s => {
    const d = domain(s.entity_id);
    return SHOWN.includes(d) || (d === "sensor" && ["temperature", "humidity"].includes(s.attributes.device_class));
  }).map(s => {
    const known = entities[s.entity_id], area = known?.area_id || devices[known?.device_id]?.area_id || null;
    return { id: s.entity_id, name: s.attributes.friendly_name || s.entity_id, area: areas[area]?.name || "", here: Boolean(areaId) && area === areaId, on: chosen.includes(s.entity_id), hidden: Boolean(known?.hidden || known?.entity_category) };
  });
  for (const id of chosen) if (!states[id]) list.push({ id, name: id, area: "", here: false, on: true, hidden: false });
  const fits = list.filter(e => (find ? `${e.name} ${e.id} ${e.area}`.toLowerCase().includes(find) : e.on || (e.here && !e.hidden)));
  fits.sort((a, b) => b.on - a.on || b.here - a.here || a.name.localeCompare(b.name));
  return { list: fits.slice(0, limit), more: Math.max(0, fits.length - limit) };
}

export const canDim = s => (s.attributes.supported_color_modes || []).some(m => m !== "onoff" && m !== "unknown");
/* Doors and gates are only shown, not moved: nobody can see from here if the way is clear. */
export const isEntrance = s => ["garage", "gate", "door"].includes(s.attributes.device_class);
export const isKnown = known;

/* Only these are in front of a window. A ventilation valve can also be a "cover". */
const isBlind = s => ["blind", "shade", "shutter", "curtain", undefined, null].includes(s.attributes.device_class);

/* How bright a room is (0-1) and how far the blinds are open (0-1), for the 3D house. */
export function roomLook(ids, states) {
  const lights = [], covers = [];
  for (const id of ids || []) {
    const s = states[id];
    if (!known(s)) continue;
    if (domain(id) === "light") lights.push(s.state !== "on" ? 0 : (s.attributes.brightness ?? 255) / 255);
    if (domain(id) === "cover" && isBlind(s)) covers.push((s.attributes.current_position ?? (s.state === "closed" ? 0 : 100)) / 100);
  }
  return {
    light: Math.max(0, ...lights),
    open: covers.length ? covers.reduce((a, b) => a + b, 0) / covers.length : 1,
  };
}

/* --- the lights in the 3D house --- */
const edges = points => points.map((a, i) => [a, points[(i + 1) % points.length]]);
/* The nearest point on the walls of a room. */
function nearestWall(points, x, y) {
  let best = null;
  for (const [[ax, ay], [bx, by]] of edges(points)) {
    const dx = bx - ax, dy = by - ay, long = dx * dx + dy * dy, t = long ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / long)) : 0;
    const px = ax + dx * t, py = ay + dy * t, away = Math.hypot(x - px, y - py);
    if (!best || away < best.away) best = { x: px, y: py, away, dx, dy };
  }
  return best;
}

const GAP = 0.2; // a light stays this far from the wall, in metres
/* A light stays in its room. Returns the nearest place in it, or null when there is none close by. */
export function keepIn(points, x, y) {
  if (!points) return [x, y];
  const wall = nearestWall(points, x, y);
  if (inside(points, x, y) && wall.away >= GAP) return [x, y];
  const long = Math.hypot(wall.dx, wall.dy) || 1, nx = (-wall.dy / long) * GAP, ny = (wall.dx / long) * GAP;
  const [cx, cy] = centre(points), far = Math.hypot(cx - wall.x, cy - wall.y) || 1, k = (GAP * 1.5) / far;
  return [[wall.x + nx, wall.y + ny], [wall.x - nx, wall.y - ny], [wall.x + (cx - wall.x) * k, wall.y + (cy - wall.y) * k]]
    .find(([px, py]) => inside(points, px, py) && nearestWall(points, px, py).away >= GAP * 0.7) || null;
}

/* Spread `n` lights over a room, away from the walls and from the lights that have a place. */
export function spread(points, n, taken = []) {
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]), low = [Math.min(...xs), Math.min(...ys)], size = [Math.max(...xs) - low[0], Math.max(...ys) - low[1]];
  const step = Math.max(0.1, Math.max(...size) / 24), free = [];
  for (let x = low[0] + step / 2; x < low[0] + size[0]; x += step) for (let y = low[1] + step / 2; y < low[1] + size[1]; y += step) {
    if (inside(points, x, y)) free.push({ x, y, wall: nearestWall(points, x, y).away });
  }
  const used = [...taken], result = [];
  for (let i = 0; i < n; i++) {
    let best = null;
    for (const p of free) {
      const score = Math.min(p.wall * 2, ...used.map(([x, y]) => Math.hypot(p.x - x, p.y - y)));
      if (!best || score > best.score + 1e-6) best = { score, at: [p.x, p.y] };
    }
    const at = best?.at || centre(points);
    used.push(at); result.push(at);
  }
  return result;
}

/* The lights that the admin chose, with their place: where the admin put it, or else a place in the room. */
export function lightPlaces(house, entities, saved = {}) {
  const result = [];
  for (const room of house.rooms) {
    if (room.locked) continue;
    const ids = (entities[room.id] || []).filter(id => domain(id) === "light" && id in (saved[room.id] || {})), own = saved[room.id] || {};
    const fits = id => own[id] && (!room.points || room.floor === "outside" || inside(room.points, ...own[id]));
    const loose = ids.filter(id => !fits(id)), taken = ids.filter(fits).map(id => own[id]);
    // Outside, the lamp posts of the house file come first.
    const posts = room.floor === "outside" ? house.lamps.filter(l => l.room === room.id).map(l => [l.x, l.y]).filter(p => !taken.some(q => Math.hypot(p[0] - q[0], p[1] - q[1]) < 0.5)).slice(0, loose.length) : [];
    const rest = loose.length - posts.length;
    const round = room.points ? spread(room.points, rest, [...taken, ...posts]) : Array.from({ length: rest }, (_, i) => { const a = (i / rest) * 2 * Math.PI, r = rest > 1 ? Math.max(1.5, rest * 0.4) : 0; return [room.position[0] + r * Math.cos(a), room.position[1] + r * Math.sin(a)]; });
    const auto = [...posts, ...round];
    for (const id of ids) { const [x, y] = fits(id) ? own[id] : auto[loose.indexOf(id)]; result.push({ id, room: room.id, floor: room.floor, x, y, own: Boolean(fits(id)) }); }
  }
  return result;
}

/* --- energy --- */
/* Green is cheap, red is expensive, compared with the other hours. */
export const priceColor = (price, low, high) => `hsl(${Math.round(135 - 130 * (high > low ? (price - low) / (high - low) : 0.5))} 70% 50%)`;

/* From green (5 watt or less) to red (2000 watt or more). Each step is as many times more, like you notice it. */
export const useHue = w => Math.round(120 * (1 - Math.min(1, Math.max(0, Math.log(Math.max(w, 5) / 5) / Math.log(400)))));

export const watt = (w, language) => (Math.abs(w) >= 1000 ? `${(w / 1000).toLocaleString(language, { maximumFractionDigits: 2 })} kW` : `${Math.round(w).toLocaleString(language)} W`);
