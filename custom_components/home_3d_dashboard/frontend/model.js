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
