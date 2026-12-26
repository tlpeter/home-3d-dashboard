/* The Staff page: the admin chooses here what other people may see and do.
   This only shows and sends it. Home Assistant decides, in staff.py. */
import { domain } from "./model.js";

export const LEVELS = ["No access", "View", "Control"];
export const TYPES = { light: "Lights", climate: "Climate", cover: "Blinds and doors", camera: "Cameras", media_player: "Music", fan: "Fans", valve: "Valves", switch: "Switches", lock: "Locks", sensor: "Temperature and humidity" };
export const ROLES = { family: "Family", child: "Child", guest: "Guest", tablet: "Wall tablet", own: "Own choice" };
const PRESETS = {
  family: { pages: ["house", "rooms", "climate", "cameras", "music", "outside"], levels: [2, 2, 2, 1, 2, 2, 2, 2, 1, 1], room: 2 },
  child: { pages: ["house", "rooms", "music"], levels: [2, 1, 2, 0, 2, 0, 0, 0, 0, 1], room: 2 },
  guest: { pages: ["house", "rooms"], levels: [2, 0, 1, 0, 1, 0, 0, 0, 0, 1], room: 0 },
  tablet: { pages: ["house", "rooms", "climate", "music"], levels: [2, 2, 2, 1, 2, 2, 2, 2, 1, 1], room: 2 },
};

/* What a role starts with. */
export function preset(role, rooms) {
  const p = PRESETS[role];
  if (!p) return { role: "own", pages: [], rooms: {}, types: {}, devices: {} };
  return { role, pages: [...p.pages], rooms: Object.fromEntries(rooms.map(r => [r.id, p.room])), types: Object.fromEntries(Object.keys(TYPES).map((k, i) => [k, p.levels[i]])), devices: {} };
}

/* The same sum as `device_levels` in access.py. */
export const wanted = (access, id) => access.devices[id] ?? access.types[domain(id)] ?? 0;
export const inRoom = (access, id, room, highest) => Math.min(access.rooms[room] ?? 0, wanted(access, id), highest[id] ?? 1);
export const effective = (access, id, rooms, highest) => Math.max(0, ...rooms.filter(r => r.entities.includes(id)).map(r => inRoom(access, id, r.id, highest)));

/* How many devices are open, and if they are not all the same as `level`. */
export function count(level, ids, get, highest) {
  const levels = ids.map(get);
  return { open: levels.filter(l => l > 0).length, all: ids.length, part: ids.some((id, i) => levels[i] !== Math.min(level, highest[id] ?? 1)) };
}

export class StaffPage {
  constructor(panel, esc) { this.panel = panel; this.esc = esc; this.data = null; this.person = null; this.draft = null; this.unfolded = new Set(); this.error = null; }

  get t() { return this.panel.t; }
  get who() { return this.data?.people.find(p => p.id === this.person); }
  get access() { return this.draft || this.who?.access; }

  async load() { await this.send({ type: "home_3d_dashboard/staff" }); }

  async send(message) {
    if (this.busy) return;
    this.busy = true; this.error = null; this.panel.update();
    try { this.data = await this.panel.hass.callWS(message); if (message.type !== "home_3d_dashboard/staff") this.draft = null; }
    catch { this.error = this.t(this.data ? "The access could not be saved. Nothing has changed." : "The people could not be loaded."); }
    this.busy = false; this.panel.update();
  }

  /* --- html --- */
  html() {
    const { t, esc, data } = this;
    if (!data) return this.error ? `<p class="note bad" role="alert">${esc(this.error)}</p>` : `<p class="soft">${t("Loading…")}</p>`;
    const kind = p => p.kind === "admin" ? t(p.owner ? "Owner" : "Admin") : p.kind === "open" ? t("Full access") : t(ROLES[p.access?.role] || "Own choice");
    return `${data.problem ? `<p class="note bad" role="alert">${t("Restricting people does not work with this version of Home Assistant ({v}). Restricted people cannot log in until this is solved.", { v: esc(data.version) })}</p>` : ""}
      ${!data.problem && !data.tested ? `<p class="note">${t("This is not tested yet with Home Assistant {v}. Check it with a test person first.", { v: esc(data.version) })}</p>` : ""}
      ${this.error ? `<p class="note bad" role="alert">${esc(this.error)}</p>` : ""}
      <div class="staff-grid ${this.who ? "chosen" : ""}"><div class="group people">
        ${data.people.map(p => `<button class="card person" data-do="staff" data-id="person" data-value="${esc(p.id)}" data-key="person ${esc(p.id)}" aria-pressed="${p.id === this.person}"><span class="face" aria-hidden="true">${esc([...p.name][0]?.toUpperCase())}</span><span class="who"><span class="name">${esc(p.name)}</span><span class="small dim">${kind(p)}${p.active ? "" : `, ${t("account closed")}`}</span></span></button>`).join("")}
        <p class="soft small">${t("Add new people in Home Assistant: Settings, People.")}</p>${this.logHtml()}</div>
        <div class="group detail">${this.who ? this.detailHtml(this.who) : `<p class="soft wide-only">${t("Choose a person.")}</p>`}</div></div>`;
  }

  logHtml() {
    const { t, esc, data } = this; if (!data.log.length) return "";
    const texts = { opened: "{name}: full access again", changed: "{name}: access changed", restricted: "{name}: now restricted", undone: "{name}: last change undone" };
    const time = v => new Date(v).toLocaleString(this.panel.language, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: this.panel.hass.config?.time_zone });
    return `<div class="card"><div class="row"><h3>${t("Last changes")}</h3>${data.can_undo ? `<button class="pill" data-do="staff" data-id="undo" data-key="undo">${t("Undo")}</button>` : ""}</div>${data.log.slice(0, 5).map(l => `<div class="small"><span class="name">${t(texts[l.what] || texts.changed, { name: esc(l.name) })}</span><br><span class="soft">${esc(time(l.time))}, ${esc(l.by)}</span></div>`).join("")}</div>`;
  }

  detailHtml(p) {
    const { t, esc, access } = this, title = `<div class="row"><button class="pill back" data-do="staff" data-id="back">${t("Back")}</button><h2 class="name">${esc(p.name)}</h2></div>`;
    if (p.kind === "admin") return `${title}<div class="card"><h3>${t("Always full access")}</h3><p class="soft">${t("The owner and admins can do everything in Home Assistant, so they cannot be restricted here.")}</p></div>`;
    const roles = `<div class="card"><h3>${t(access ? "Role" : "Restrict this person")}</h3>${access ? "" : `<p class="soft">${t("This person can use everything in Home Assistant now. Choose a role to begin. Nothing changes until you save.")}</p>`}
      <div class="chips wrap" role="group" aria-label="${t("Role")}">${Object.entries(ROLES).map(([id, text]) => `<button class="chip" data-do="staff" data-id="role" data-value="${id}" data-key="role ${id}" aria-pressed="${access?.role === id}">${t(text)}</button>`).join("")}</div>
      ${p.kind === "restricted" ? `<div class="chips wrap"><button class="pill" data-do="staff" data-id="preview" data-key="preview" ${this.draft ? "disabled" : ""}>${t("View as {name}", { name: esc(p.name) })}</button><button class="pill" data-do="staff" data-id="open" data-key="open">${t(this.asking ? "Yes, give full access" : "No longer restrict")}</button></div>${this.asking ? `<p class="note">${t("{name} can then see and control everything in Home Assistant.", { name: esc(p.name) })}</p>` : ""}` : ""}</div>`;
    if (!access) return title + roles;
    return `${title}${roles}${this.pagesHtml(access)}${this.typesHtml(access)}${this.roomsHtml(access)}
      ${this.draft ? `<div class="savebar card"><p class="small">${p.kind === "open" ? t("After saving, {name} is logged out once, also in the phone app, and must log in again.", { name: esc(p.name) }) : t("You have changes that are not saved.")}</p><div class="chips"><button class="pill main" data-do="staff" data-id="save" data-key="save" ${this.busy ? "disabled" : ""}>${t("Save")}</button><button class="pill" data-do="staff" data-id="cancel" data-key="cancel">${t("Cancel")}</button></div></div>` : ""}`;
  }

  pagesHtml(access) {
    const { t } = this;
    return `<div class="card"><h3>${t("Pages in the menu")}</h3><p class="soft small">${t("This is only the menu. The devices and rooms below decide what is open.")} ${t("Except Energy: who gets that page sees the use and the costs of the whole house, and the devices in open rooms.")}</p><div class="chips wrap">${Object.entries(this.panel.constructor.PAGES).map(([id, text]) => `<button class="chip" data-do="staff" data-id="page" data-value="${id}" data-key="staffpage ${id}" aria-pressed="${access.pages.includes(id)}">${t(text)}</button>`).join("")}</div></div>`;
  }

  /* Three buttons: no access, view, control. Blue when it is not the same for all devices. */
  choice(what, id, level, label, top = 2, part = false) {
    const { t, esc } = this;
    return `<div class="levels ${part ? "part" : ""}" role="group" aria-label="${label}">${LEVELS.slice(0, top + 1).map((text, i) => `<button data-do="staff" data-id="${what}" data-value="${esc(id)}" data-level="${i}" data-key="${what} ${esc(id)} ${i}" aria-pressed="${level === i}">${t(text)}</button>`).join("")}</div>`;
  }

  line(what, id, name, level, ids, get, extra) {
    const { t, esc, data: { highest } } = this, c = count(level, ids, get, highest), open = this.unfolded.has(`${what} ${id}`);
    const top = what === "type" ? Math.max(1, ...ids.map(x => highest[x] ?? 1)) : 2;
    return `<div class="line"><div class="row lines"><button class="fold" data-do="staff" data-id="fold" data-value="${what} ${esc(id)}" data-key="fold ${what} ${esc(id)}" aria-expanded="${open}" ${ids.length ? "" : "disabled"}><span class="name">${name}</span><span class="small ${c.part ? "blue" : "soft"}">${ids.length ? t("{on} of {all} devices", { on: c.open, all: c.all }) : t("No devices")}</span></button>${this.choice(what, id, level, name, top, c.part)}</div>
      ${open ? `<div class="list">${ids.map(extra).join("")}</div>` : ""}</div>`;
  }

  device(id, access, now, closed) {
    const { t, esc, data: { highest } } = this, name = esc(this.panel.hass.states[id]?.attributes.friendly_name || id), level = Math.min(wanted(access, id), highest[id] ?? 1);
    return `<div class="row lines"><span class="who"><span class="name">${name}</span>${closed ? `<span class="small soft">${t("The room is closed")}</span>` : now < level ? `<span class="small soft">${t("The room only allows viewing")}</span>` : ""}</span>${this.choice("device", id, level, name, highest[id] ?? 1)}</div>`;
  }

  typesHtml(access) {
    const { t, data: { rooms, highest } } = this, all = [...new Set(rooms.flatMap(r => r.entities))], get = id => effective(access, id, rooms, highest);
    const rows = Object.entries(TYPES).map(([type, text]) => {
      const ids = all.filter(id => domain(id) === type); if (!ids.length) return "";
      return this.line("type", type, t(text), access.types[type] ?? 0, ids, get, id => this.device(id, access, get(id), !rooms.some(r => r.entities.includes(id) && access.rooms[r.id])));
    }).join("");
    return `<div class="card"><h3>${t("Kinds of devices")}</h3><p class="soft small">${t("Tap a name to choose per device. Blue: not all devices are the same.")}</p>${rows || `<p class="soft">${t("No devices")}</p>`}</div>`;
  }

  roomsHtml(access) {
    const { t, esc, data: { rooms, highest } } = this;
    const all = [0, 1, 2].find(l => rooms.every(r => (access.rooms[r.id] ?? 0) === l));
    return `<div class="card"><h3>${t("Rooms")}</h3><p class="soft small">${t("A device never allows more than its room.")}</p><div class="row lines"><span>${t("All rooms")}</span>${this.choice("allrooms", "", all, t("All rooms"))}</div>
      ${rooms.map(r => this.line("room", r.id, esc(r.name), access.rooms[r.id] ?? 0, r.entities, id => inRoom(access, id, r.id, highest), id => this.device(id, access, inRoom(access, id, r.id, highest), !access.rooms[r.id]))).join("")}</div>`;
  }

  /* --- what you do --- */
  change(edit) { this.draft = structuredClone(this.access); edit(this.draft); this.error = null; }

  click({ id, value, level }) {
    const l = Number(level); if (this.busy) return;
    if (id !== "open") this.asking = false;
    switch (id) {
      case "person": if (this.draft && value !== this.person) { this.error = this.t("First save or cancel your changes."); break; } this.person = value; this.error = null; this.panel.top(); break;
      case "back": if (this.draft) { this.error = this.t("First save or cancel your changes."); this.panel.top(); } else this.person = null; break;
      case "role": this.draft = preset(value, this.data.rooms); if (value === "own" && this.who.access) this.draft = { ...structuredClone(this.who.access), role: "own" }; break;
      case "page": this.change(a => { a.pages = a.pages.includes(value) ? a.pages.filter(p => p !== value) : [...a.pages, value]; a.role = "own"; }); break;
      case "type": this.change(a => { a.types[value] = l; for (const d of Object.keys(a.devices)) if (domain(d) === value) delete a.devices[d]; a.role = "own"; }); break;
      case "device": this.change(a => { if ((a.types[domain(value)] ?? 0) === l) delete a.devices[value]; else a.devices[value] = l; a.role = "own"; }); break;
      case "room": this.change(a => { a.rooms[value] = l; }); break;
      case "allrooms": this.change(a => { for (const r of this.data.rooms) a.rooms[r.id] = l; }); break;
      case "fold": this.unfolded.has(value) ? this.unfolded.delete(value) : this.unfolded.add(value); break;
      case "cancel": this.draft = this.error = null; break;
      case "save": this.send({ type: "home_3d_dashboard/staff_save", user: this.person, access: this.draft }); return;
      case "open": if (!this.asking) { this.asking = true; break; } this.asking = false; this.send({ type: "home_3d_dashboard/staff_save", user: this.person, access: null }); return;
      case "undo": if (this.draft) { this.error = this.t("First save or cancel your changes."); break; } this.send({ type: "home_3d_dashboard/staff_undo" }); return;
      case "preview": this.panel.preview(this.person); return;
    }
    this.panel.update();
  }
}
