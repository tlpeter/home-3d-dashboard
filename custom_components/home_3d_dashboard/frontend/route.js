/* Finding the way through a floor, without a screen. All sizes in metres. */
import { centre, inside, walls } from "./model.js";

export const STEP = 0.2; // size of one square of the plan
const BODY = 0.22; // you stay this far from a wall
const LOW = 2.1; // under a lower ceiling you cannot walk

/* The floors that you can walk on. A floor under a sloping roof is too low for now. */
export const walkable = house => house.floors.filter(f => f.height >= LOW && house.rooms.some(r => r.floor === f.id && !r.locked)).map(f => f.id);

/* The room on the other side of an opening. */
export const behind = (rooms, w, o) => rooms.find(r => r.id !== w.room && inside(r.points, o.x - w.nx * 0.3, o.y - w.ny * 0.3));

/* You can walk through a door between two open rooms, not through one to the outside. */
export function isPassage(rooms, w, o) {
  const here = rooms.find(r => r.id === w.room), there = behind(rooms, w, o);
  return o.type === "door" && !w.outside && !here.locked && Boolean(there) && !there.locked;
}

/* How far a point is from a line between two points. */
function distance([ax, ay, bx, by], x, y) {
  const dx = bx - ax, dy = by - ay, long = dx * dx + dy * dy, t = long ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / long)) : 0;
  return Math.hypot(x - ax - dx * t, y - ay - dy * t);
}

/* The parts of the walls that stop you, as [x1, y1, x2, y2]. */
export function solids(house, floor) {
  const rooms = house.rooms.filter(r => r.floor === floor), result = [];
  for (const w of walls(house, floor)) {
    let at = 0; const add = to => { if (to - at > 0.01) result.push([w.x + w.dx * at, w.y + w.dy * at, w.x + w.dx * to, w.y + w.dy * to]); };
    for (const o of w.openings) if (isPassage(rooms, w, o)) { add(o.from); at = Math.max(at, o.to); }
    add(w.length);
  }
  for (const p of (house.partitions || []).filter(q => q.floor === floor)) for (let i = 1; i < p.points.length; i++) result.push([...p.points[i - 1], ...p.points[i]]);
  return result;
}

/* How much of the line from a to b is free: 1 is all of it. */
export function sight(lines, [ax, ay], [bx, by]) {
  const dx = bx - ax, dy = by - ay; let free = 1;
  for (const [cx, cy, ex, ey] of lines) {
    const ux = ex - cx, uy = ey - cy, d = dx * uy - dy * ux; if (Math.abs(d) < 1e-9) continue;
    const t = ((cx - ax) * uy - (cy - ay) * ux) / d, s = ((cx - ax) * dy - (cy - ay) * dx) / d;
    if (t >= 0 && t < free && s >= 0 && s <= 1) free = t;
  }
  return free;
}

/* The plan of a floor in small squares: 0 wall, 1 furniture, 2 free. */
export function makePlan(house, floor) {
  const rooms = house.rooms.filter(r => r.floor === floor), lines = solids(house, floor), all = rooms.flatMap(r => r.points);
  const x0 = Math.min(...all.map(p => p[0])), y0 = Math.min(...all.map(p => p[1])), w = Math.ceil((Math.max(...all.map(p => p[0])) - x0) / STEP) + 1, h = Math.ceil((Math.max(...all.map(p => p[1])) - y0) / STEP) + 1;
  const doors = walls(house, floor).flatMap(wall => wall.openings.filter(o => isPassage(rooms, wall, o)).map(o => ({ ...o, wall })));
  const things = house.furniture.filter(f => f.floor === floor && f.height > 0.35).map(f => ({ ...f, a: (f.rotation * Math.PI) / 180 }));
  const plan = { x0, y0, w, h, lines, rooms, cells: new Uint8Array(w * h), room: new Int16Array(w * h).fill(-1) };
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const [x, y] = middle(plan, j * w + i), room = rooms.findIndex(r => inside(r.points, x, y));
    // Between two rooms there can be a small gap where the wall is.
    const door = room < 0 && doors.some(({ wall, ...o }) => Math.abs((x - o.x) * wall.dx + (y - o.y) * wall.dy) < o.width / 2 && Math.abs((x - o.x) * wall.nx + (y - o.y) * wall.ny) < 0.3);
    if ((room < 0 && !door) || rooms[room]?.locked || lines.some(l => distance(l, x, y) < BODY)) continue;
    const taken = things.some(f => { const dx = x - f.x, dy = y - f.y; return Math.abs(dx * Math.cos(f.a) + dy * Math.sin(f.a)) < f.width / 2 + 0.15 && Math.abs(dy * Math.cos(f.a) - dx * Math.sin(f.a)) < f.depth / 2 + 0.15; });
    plan.cells[j * w + i] = taken ? 1 : 2; plan.room[j * w + i] = room;
  }
  return plan;
}

const middle = (p, i) => [p.x0 + ((i % p.w) + 0.5) * STEP, p.y0 + (Math.floor(i / p.w) + 0.5) * STEP];
const square = (p, x, y) => { const i = Math.floor((x - p.x0) / STEP), j = Math.floor((y - p.y0) / STEP); return i < 0 || j < 0 || i >= p.w || j >= p.h ? -1 : j * p.w + i; };

/* May you stand here? `need` 2: also not in furniture. */
export const free = (plan, x, y, need = 2) => { const i = square(plan, x, y); return i >= 0 && plan.cells[i] >= need; };

/* The id of the room at this point. */
export const roomAt = (plan, x, y) => plan.rooms.find(r => !r.locked && inside(r.points, x, y))?.id ?? null;

function nearest(plan, x, y, need) {
  let best = -1, far = 1.5;
  for (let i = 0; i < plan.cells.length; i++) if (plan.cells[i] >= need) { const [px, py] = middle(plan, i), d = Math.hypot(px - x, py - y); if (d < far) { far = d; best = i; } }
  return best;
}

function straight(plan, a, b, need) {
  const n = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / 0.08));
  for (let i = 0; i <= n; i++) if (!free(plan, a[0] + ((b[0] - a[0]) * i) / n, a[1] + ((b[1] - a[1]) * i) / n, need)) return false;
  return true;
}

/* The way from a to b as points, through the doors. Null: there is none, such as to a loose garage. */
export function route(plan, a, b) { return find(plan, a, b, 2) || find(plan, a, b, 1); }

function find(plan, a, b, need) {
  const start = nearest(plan, ...a, need), end = nearest(plan, ...b, need); if (start < 0 || end < 0) return null;
  const from = new Int32Array(plan.cells.length).fill(-1), queue = [start]; from[start] = start;
  const open = i => plan.cells[i] >= need;
  for (let q = 0; q < queue.length && from[end] < 0; q++) {
    const c = queue[q], x = c % plan.w, y = Math.floor(c / plan.w);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]]) {
      const i = x + dx, j = y + dy, n = j * plan.w + i;
      if (i < 0 || j < 0 || i >= plan.w || j >= plan.h || from[n] >= 0 || !open(n)) continue;
      if (dx && dy && (!open(y * plan.w + i) || !open(j * plan.w + x))) continue; // not around a corner
      from[n] = c; queue.push(n);
    }
  }
  if (from[end] < 0) return null;
  const cells = [middle(plan, end)]; for (let c = end; c !== start; c = from[c]) cells.unshift(middle(plan, from[c]));
  // Take every shortcut that is free.
  const path = [a]; let at = cells[0], i = 0;
  if (Math.hypot(at[0] - a[0], at[1] - a[1]) > 0.01) path.push(at);
  while (i < cells.length - 1) { let k = cells.length - 1; while (k > i + 1 && !straight(plan, at, cells[k], need)) k--; i = k; at = cells[k]; path.push(at); }
  return path;
}

/* The rooms to walk to. In a cupboard there is no place to stand. */
export function tour(house) {
  return walkable(house).flatMap(floor => {
    const plan = makePlan(house, floor), space = plan.rooms.map(() => 0);
    plan.cells.forEach((c, i) => { if (c === 2 && plan.room[i] >= 0) space[plan.room[i]]++; });
    return plan.rooms.filter((r, i) => !r.locked && space[i] >= 12);
  });
}

/* A good place to see a room: far from its middle, with nothing but the room in between. */
export function standing(plan, id) {
  const at = plan.rooms.findIndex(r => r.id === id), points = plan.rooms[at].points, look = centre(points), wide = plan.lines;
  let best = null;
  for (let i = 0; i < plan.cells.length; i++) {
    if (plan.room[i] !== at || !plan.cells[i]) continue;
    const p = middle(plan, i), room = Math.min(...wide.map(l => distance(l, ...p)));
    const score = Math.min(4.5, Math.hypot(p[0] - look[0], p[1] - look[1])) + (plan.cells[i] === 2 ? 3 : 0) + Math.min(room, 0.5) * 3 + (sight(plan.lines, p, look) === 1 ? 5 : 0);
    if (!best || score > best.score + 1e-9) best = { score, at: p };
  }
  return { at: best?.at || look, look };
}
