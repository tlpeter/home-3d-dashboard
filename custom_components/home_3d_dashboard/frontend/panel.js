/* Home 3D Dashboard: the panel in Home Assistant.
   What someone may do is decided by Home Assistant, never by this file. */
import css from "./panel.css.js";
import { canDim, isEntrance, isKnown, roomLook, sortDevices } from "./model.js";

const esc = v => String(v ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const icon = {
  house: "M12 3 2 11.5h3V21h5v-6h4v6h5v-9.5h3z", rooms: "M3 3h8v8H3zm10 0h8v8h-8zM3 13h8v8H3zm10 0h8v8h-8z", menu: "M3 6h18v2H3zm0 5h18v2H3zm0 5h18v2H3z",
  camera: "M4 6h11v4l5-3v10l-5-3v4H4z", left: "M12 5V1L6.500 6.500 12 12V8a5 5 0 1 1-5 5H5a7 7 0 1 0 7-8z", right: "M12 5V1l5.500 5.500L12 12V8a5 5 0 1 0 5 5h2a7 7 0 1 1-7-8z",
};
const svg = name => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icon[name]}"/></svg>`;
const name = s => esc(s.attributes.friendly_name || s.entity_id);
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : word.endsWith("h") ? "es" : "s"}`;
const words = v => { const t = String(v).replaceAll("_", " "); return esc(t.charAt(0).toUpperCase() + t.slice(1)); };
const has = (s, bit) => ((s.attributes.supported_features || 0) & bit) !== 0;
const OUTSIDE = "outside";

class Home3DDashboardPanel extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.page = "house"; this.floor = "all"; this.room = null; this.seen = {};
    const root = this.shadowRoot;
    root.addEventListener("click", e => this.click(e));
    root.addEventListener("input", e => { if (e.target.type === "range") { this.sliding = true; this.paint(e.target); } });
    root.addEventListener("change", e => { if (e.target.type === "range") this.slide(e.target); });
  }

  connectedCallback() { if (this._hass && !this.data) this.load(); else if (this.data) this.render(); }
  disconnectedCallback() { this.drop(); this.forgetPhoto(); }

  set hass(hass) {
    const first = !this._hass; this._hass = hass;
    if (first) this.load(); else if (this.data) this.update();
  }
  get hass() { return this._hass; }
  set narrow(v) { this._narrow = v; this.shadowRoot.querySelector(".app")?.classList.toggle("narrow", !!v); }

  async load() {
    this.message("Loading your home…");
    try {
      this.data = await this._hass.callWS({ type: "home_3d_dashboard/house" });
    } catch (err) {
      this.data = null;
      const text = err?.code === "unauthorized" ? "Only an admin can open this dashboard." : err?.code === "invalid_house" ? err.message : "The house could not be loaded.";
      this.message(err?.code === "invalid_house" ? "Your house file has a mistake" : "This does not work now", text, err?.code !== "unauthorized");
      return;
    }
    await this.getPhoto();
    const { rooms, cameras } = this.data.house;
    if (!cameras.some(c => c.id === this.eye)) this.eye = null;
    if (!rooms.some(r => r.id === this.room)) this.room = (rooms.find(r => r.floor !== OUTSIDE) || rooms[0]).id;
    this.render();
  }

  /* The photo of the ground needs a login, so it cannot be a normal address. */
  async getPhoto() {
    this.forgetPhoto();
    if (!this.data.house.ground) return;
    try {
      const answer = await this._hass.fetchWithAuth("/api/home_3d_dashboard/ground");
      if (answer.ok) this.photo = URL.createObjectURL(await answer.blob()); else this.noPhoto = true;
    } catch { this.noPhoto = true; }
  }

  forgetPhoto() { if (this.photo) URL.revokeObjectURL(this.photo); this.photo = null; this.noPhoto = false; }

  message(title, text = "", again = false) {
    this.drop();
    this.shadowRoot.innerHTML = `<style>${css}</style><div class="card message" role="status"><h2>${esc(title)}</h2>${text ? `<p class="soft">${esc(text)}</p>` : ""}
      ${again ? `<div><button class="pill main" data-do="load">Try again</button></div>` : ""}</div>`;
  }

  drop() { clearInterval(this.fresh); this.sizer?.disconnect(); this.view3d?.dispose(); this.view3d = this.sizer = null; this.turnNo = (this.turnNo || 0) + 1; }

  /* --- pages --- */
  render() {
    this.drop(); this.seen = {};
    const { house, source } = this.data, tab = (id, text) => `<button data-do="page" data-id="${id}" ${this.page === id ? 'aria-current="page"' : ""}>${svg(id)}${text}</button>`;
    const floors = [["all", "All"], ...(house.rooms.some(r => r.floor === OUTSIDE) ? [[OUTSIDE, "Outside"]] : []), ...house.floors.map(f => [f.id, f.name])];
    this.shadowRoot.innerHTML = `<style>${css}</style><div class="app ${this._narrow ? "narrow" : ""}">
      <nav aria-label="Pages">${tab("house", "House")}${tab("rooms", "Rooms")}</nav>
      <main><header><div class="row"><button class="round menu" data-do="menu" aria-label="Open the Home Assistant menu">${svg("menu")}</button><h1>${this.page === "house" ? "House" : "Rooms"}</h1></div>
        ${this.page === "house" ? `<div class="chips" role="group" aria-label="Floor">${floors.map(([id, text]) => `<button class="chip" data-do="floor" data-id="${esc(id)}" aria-pressed="${this.floor === id}">${esc(text)}</button>`).join("")}</div>` : ""}</header>
        ${source === "example" ? `<p class="note">This is a made-up example house. Add your own house file to see your home here.</p>` : ""}
        ${this.noPhoto ? `<p class="note">The photo of the ground was not found: ${esc(house.ground.image)}. Put it next to the house file.</p>` : ""}
        ${this.page === "house" ? `<div class="house"><div class="stage"><canvas aria-label="3D view of the house. Drag to turn."></canvas><div class="labels"></div><div class="eyes"></div>
          <div class="turn"><button class="round" data-do="turn" data-id="-45" aria-label="Turn left">${svg("left")}</button><button class="round" data-do="turn" data-id="45" aria-label="Turn right">${svg("right")}</button></div></div>
          <section class="side" aria-label="Room"></section></div>${house.credit ? `<p class="soft small">${esc(house.credit)}</p>` : ""}` : `<div class="group rooms"></div>`}
      </main></div>`;
    this.update();
    if (this.page === "house") { this.start3d(); this.fresh = setInterval(() => this.newPictures(), 10000); }
  }

  /* Camera pictures are renewed every ten seconds, only while you look. */
  newPictures() {
    if (document.hidden) return;
    this.shadowRoot.querySelectorAll("img[data-picture]").forEach(i => { i.hidden = false; i.src = `${i.dataset.picture}&time=${Date.now()}`; });
  }

  async start3d() {
    const turn = this.turnNo, canvas = this.shadowRoot.querySelector("canvas"), { house } = this.data;
    try {
      const { House3D } = await import("./house3d.js");
      if (turn !== this.turnNo || !canvas.isConnected) return;
      this.view3d = new House3D(canvas, house, { pick: id => this.pick(id), floor: id => this.show(id), frame: (places, eyes) => { this.label(places, eyes); this.putEyes(eyes); } }, this.photo);
      this.sizer = new ResizeObserver(() => this.view3d?.resize()); this.sizer.observe(canvas);
      this.view3d.set({ floor: this.floor, selected: this.room, camera: this.eye });
      this.update();
    } catch (err) {
      if (turn !== this.turnNo) return;
      console.warn("Home 3D Dashboard: the 3D view does not start", err);
      const stage = this.shadowRoot.querySelector(".stage");
      if (stage) stage.innerHTML = `<div class="message card"><h3>The 3D view does not work on this device</h3><p class="soft">You can use every room from the Rooms page.</p><div><button class="pill main" data-do="page" data-id="rooms">Open Rooms</button></div></div>`;
    }
  }

  /* Put the names on the rooms, and move them apart when they overlap. */
  label(places, eyes = []) {
    const box = this.shadowRoot.querySelector(".labels"); if (!box) return;
    const key = places.map(p => p.id).join();
    if (box.dataset.key !== key) {
      box.dataset.key = key;
      box.innerHTML = places.map(p => `<button class="label" data-do="room" data-id="${esc(p.id)}">${esc(this.find(p.id).name)}</button>`).join("");
      this.sizes = [...box.children].map(b => [b.offsetWidth + 6, b.offsetHeight + 4]);
    }
    const w = box.parentElement.clientWidth, h = box.parentElement.clientHeight;
    const keep = (v, low, high) => Math.min(high, Math.max(low, v));
    const at = places.map((p, i) => ({ ...p, x: keep(p.x, 0, w), y: keep(p.y, 0, h), w: this.sizes[i][0], h: this.sizes[i][1] }));
    // The names also stay away from the cameras and the turn buttons.
    const fixed = [...eyes.filter(e => e.front).map(e => ({ ...e, w: 38, h: 38, stay: true })), { x: w - 66, y: h - 38, w: 112, h: 56, stay: true, up: true }], all = [...at, ...fixed];
    for (let round = 0; round < 24; round++) {
      all.forEach((a, i) => all.slice(i + 1).forEach(b => {
        if (b.stay && a.stay) return;
        const dx = (a.w + b.w) / 2 - Math.abs(a.x - b.x), dy = (a.h + b.h) / 2 - Math.abs(a.y - b.y);
        if (dx > 0 && dy > 0) { const s = (b.up || a.y < b.y ? -dy : dy) / (b.stay ? 1 : 2); a.y += s; if (!b.stay) b.y -= s; }
      }));
      for (const a of at) { a.x = keep(a.x, a.w / 2 + 4, w - a.w / 2 - 4); a.y = keep(a.y, a.h / 2 + 4, h - a.h / 2 - 4); }
    }
    [...box.children].forEach((b, i) => {
      const p = at[i], x = Math.min(w - p.w - 4, Math.max(4, p.x - p.w / 2)), y = Math.min(h - p.h - 4, Math.max(4, p.y - p.h / 2));
      b.style.transform = `translate(${x | 0}px, ${y | 0}px)`; b.hidden = !p.front; b.setAttribute("aria-pressed", p.id === this.room);
    });
  }

  putEyes(eyes) {
    const box = this.shadowRoot.querySelector(".eyes"); if (!box) return;
    const key = eyes.map(e => e.id).join();
    if (box.dataset.key !== key) {
      box.dataset.key = key;
      box.innerHTML = eyes.map(e => `<button class="label eye" data-do="eye" data-id="${esc(e.id)}" aria-label="Camera ${esc(this.data.house.cameras.find(c => c.id === e.id).name)}">${svg("camera")}</button>`).join("");
    }
    [...box.children].forEach((b, i) => { const e = eyes[i]; b.hidden = !e.front; b.style.transform = `translate(${e.x - 18 | 0}px, ${e.y - 18 | 0}px)`; b.setAttribute("aria-pressed", e.id === this.eye); });
  }

  find(id) { return this.data.house.rooms.find(r => r.id === id); }
  ids(id) { return this.data.entities[id] || []; }

  /* Draw again only what has changed. */
  update() {
    const { states } = this._hass, { house } = this.data;
    const looks = Object.fromEntries(house.rooms.map(r => [r.id, roomLook(this.ids(r.id), states)]));
    this.view3d?.setLooks(looks);
    const side = this.shadowRoot.querySelector(".side"), list = this.shadowRoot.querySelector(".rooms");
    if (side && !this.sliding) this.fill(side, this.eye ? this.eyeHtml(house.cameras.find(c => c.id === this.eye), states) : this.roomHtml(this.find(this.room), states));
    if (list) this.fill(list, this.roomsHtml(looks, states));
  }

  fill(box, html) {
    if (this.seen[box.className] === html) return;
    this.seen[box.className] = html;
    const focus = this.shadowRoot.activeElement?.dataset.key;
    box.innerHTML = html;
    box.querySelectorAll("input[type=range]").forEach(i => this.paint(i));
    box.querySelectorAll("img[data-picture]").forEach(i => { i.onerror = () => { i.hidden = true; }; });
    if (focus) [...box.querySelectorAll("[data-key]")].find(e => e.dataset.key === focus)?.focus({ preventScroll: true });
  }

  paint(input) { input.style.setProperty("--v", ((input.value - input.min) / (input.max - input.min)) * 100); }

  roomsHtml(looks, states) {
    const { house } = this.data, floors = [...house.floors, { id: OUTSIDE, name: "Outside" }];
    return floors.map(f => {
      const rooms = house.rooms.filter(r => r.floor === f.id); if (!rooms.length) return "";
      return `<div class="group"><h3 class="soft">${esc(f.name)}</h3><div class="grid">${rooms.map(r => {
        const d = sortDevices(this.ids(r.id), states), on = d.light.filter(s => s.state === "on").length, t = d.temperature;
        return `<button class="card room ${looks[r.id].light ? "lit" : ""}" data-do="open" data-id="${esc(r.id)}" data-key="open ${esc(r.id)}"><h3>${esc(r.name)}</h3>
          <span class="row soft"><span>${this.ids(r.id).length ? (d.light.length ? (on ? `${on} of ${plural(d.light.length, "light")} on` : "Lights off") : "No lights") : "No devices"}</span>${t ? `<span>${this.value(t)}</span>` : ""}</span></button>`;
      }).join("")}</div></div>`;
    }).join("");
  }

  value(s) {
    const n = Number(s.state), text = Number.isFinite(n) ? n.toLocaleString(this._hass.locale?.language, { maximumFractionDigits: 1 }) : s.state;
    return `${esc(text)}${esc(s.attributes.unit_of_measurement || "")}`;
  }

  toggle(ids, state, label) {
    return `<button class="switch" role="switch" aria-checked="${state}" aria-label="${label}" data-do="toggle" data-ids="${esc(ids.join())}" data-key="toggle ${esc(ids.join())}" ${ids.length ? "" : "disabled"}></button>`;
  }

  slider(kind, ids, value, label, tone = "hot", low = 0) {
    return `<input type="range" min="${low}" max="100" value="${Math.round(value)}" aria-label="${label}" data-kind="${kind}" data-ids="${esc(ids.join())}" data-key="${kind} ${esc(ids.join())}" style="--tone:var(--${tone})">`;
  }

  /* A group of things that can be on or off. Switches get no button for all at once:
     you never know what is plugged in. */
  onOff(title, word, list, extra = "") {
    if (!list.length) return "";
    const live = list.filter(isKnown), on = live.filter(s => s.state === "on"), ids = live.map(s => s.entity_id);
    const all = !on.length ? "false" : on.length === live.length ? "true" : "mixed";
    const status = !live.length ? "Not available" : list.length === 1 ? (on.length ? "On" : "Off") : on.length ? `${on.length} of ${list.length} on` : `${plural(list.length, word)}, off`;
    return `<div class="card"><div class="row"><div><h3>${title}</h3><span class="soft">${status}</span></div>${word === "switch" && list.length > 1 ? "" : this.toggle(ids, all, title)}</div>${extra}
      ${list.length > 1 ? `<div class="list">${list.map(s => `<div class="row"><span class="name">${name(s)}${isKnown(s) ? "" : ` <span class="soft small">Not available</span>`}</span>${this.toggle(isKnown(s) ? [s.entity_id] : [], s.state === "on", name(s))}</div>`).join("")}</div>` : ""}</div>`;
  }

  roomHtml(room, states) {
    const ids = this.ids(room.id), d = sortDevices(ids, states), f = this.data.house.floors.find(x => x.id === room.floor), cards = [];
    const dim = d.light.filter(s => isKnown(s) && canDim(s)), lit = dim.filter(s => s.state === "on" && s.attributes.brightness);
    const level = lit.length ? lit.reduce((a, s) => a + s.attributes.brightness, 0) / lit.length / 2.55 : 1;
    cards.push(this.onOff("Lights", "light", d.light, dim.length ? this.slider("brightness", (lit.length ? lit : dim).map(s => s.entity_id), Math.max(1, level), "Brightness", "hot", 1) : ""));
    for (const s of d.climate) cards.push(this.climateHtml(s));
    for (const s of d.cover) cards.push(this.moveHtml(s, "cover"));
    for (const s of d.media_player) cards.push(this.mediaHtml(s));
    for (const s of d.fan) cards.push(this.onOff(name(s), "fan", [s], isKnown(s) && has(s, 1) ? this.slider("percentage", [s.entity_id], s.attributes.percentage || 0, "Speed", "warm") : ""));
    for (const s of d.valve) cards.push(this.moveHtml(s, "valve"));
    cards.push(this.onOff("Switches", "switch", d.switch));
    for (const s of d.lock) cards.push(`<div class="card"><div class="row"><h3 class="name">${name(s)}</h3><span class="soft">${words(s.state)}</span></div></div>`);
    for (const s of d.camera) cards.push(this.pictureHtml(s));
    const body = cards.join("");
    return `<div class="title"><h2>${esc(room.name)}</h2><div class="chips">${d.temperature ? `<span class="tag">${this.value(d.temperature)}</span>` : ""}${d.humidity ? `<span class="tag">${this.value(d.humidity)}</span>` : ""}<span class="tag">${esc(f ? f.name : "Outside")}</span></div></div>
      ${body || `<div class="card"><h3>No devices here yet</h3><p class="soft">${room.area ? `Add devices to the area “${esc(room.area)}” in Home Assistant, or choose another area for this room in the house file.` : "Give this room an area in the house file."}</p></div>`}`;
  }

  pictureHtml(s, title) {
    const link = isKnown(s) && s.attributes.entity_picture;
    return `<div class="card"><h3 class="name">${title ? esc(title) : name(s)}</h3>${link ? `<button class="picture" data-do="more" data-id="${esc(s.entity_id)}" data-key="more ${esc(s.entity_id)}" aria-label="Open live view"><span class="soft">No picture</span><img data-picture="${esc(link)}" src="${esc(link)}" alt=""></button>
      <span class="soft small">Renewed every 10 seconds. Tap for live view.</span>` : `<span class="soft">Not available</span>`}</div>`;
  }

  eyeHtml(c, states) {
    const s = c.entity && states[c.entity];
    return `<div class="title"><h2>${esc(c.name)}</h2><span class="tag">Camera</span></div>${s ? this.pictureHtml(s, "Picture") : `<div class="card"><h3>No picture</h3><p class="soft">${c.entity ? `Home Assistant has no ${esc(c.entity)}.` : "This camera is not linked to Home Assistant. Add its entity in the house file."}</p></div>`}`;
  }

  climateHtml(s) {
    const a = s.attributes, low = a.min_temp ?? 7, high = a.max_temp ?? 35, goal = a.temperature, step = a.target_temp_step || 0.5, unit = "°", n = 25;
    const num = v => v.toLocaleString(this._hass.locale?.language, { maximumFractionDigits: 1 });
    if (!isKnown(s)) return `<div class="card"><div class="row"><h3 class="name">${name(s)}</h3><span class="soft">Not available</span></div></div>`;
    const now = a.current_temperature != null ? `<span class="tag">Now ${num(a.current_temperature)}${unit}</span>` : "";
    if (goal == null) return `<div class="card"><div class="row"><h3 class="name">${name(s)}</h3>${now}</div><span class="soft">${words(s.state)}</span></div>`;
    const at = Math.round(((goal - low) / (high - low)) * (n - 1));
    const dots = Array.from({ length: n }, (_, i) => { const r = Math.PI * (1 - i / (n - 1)); return `<circle cx="${(110 + 92 * Math.cos(r)).toFixed(1)}" cy="${(112 - 92 * Math.sin(r)).toFixed(1)}" r="${i === at ? 9 : 5}" fill="${i === at ? "#fff" : i < at ? (i < n / 2 ? "#ffb03a" : "#ff6a2b") : "#494b52"}"/>`; }).join("");
    const set = (v, sign, label) => `<button class="round" data-do="temp" data-id="${esc(s.entity_id)}" data-value="${Math.min(high, Math.max(low, Math.round(v / step) * step)).toFixed(2)}" data-key="temp${sign} ${esc(s.entity_id)}" aria-label="${label}"><b>${sign}</b></button>`;
    return `<div class="card"><div class="row"><h3 class="name">${name(s)}</h3>${now}</div><div class="dial"><svg viewBox="0 0 220 124" aria-hidden="true">${dots}</svg><div><b>${num(goal)}${unit}</b><span class="soft">${words(a.hvac_action || s.state)}</span></div></div>
      <div class="row center">${set(goal - step, "−", "Cooler")}${set(goal + step, "+", "Warmer")}</div></div>`;
  }

  moveHtml(s, kind) {
    const known = isKnown(s), pos = s.attributes.current_position, id = s.entity_id, locked = isEntrance(s) || (kind === "valve" && ["water", "gas"].includes(s.attributes.device_class));
    const status = !known ? "Not available" : pos != null && !["opening", "closing"].includes(s.state) ? (pos === 0 ? "Closed" : `${pos}% open`) : words(s.state);
    const button = (action, text) => `<button class="pill" data-do="call" data-id="${esc(id)}" data-action="${action}" data-key="${action} ${esc(id)}">${text}</button>`;
    const slide = known && !locked && pos != null && has(s, 4), stop = kind === "cover" ? "stop_cover" : "stop_valve";
    return `<div class="card"><div class="row"><h3 class="name">${name(s)}</h3><span class="soft">${status}</span></div>${slide ? this.slider(`${kind}_position`, [id], pos, "Position", "warm") : ""}
      ${known && !locked ? `<div class="row">${has(s, 1) ? button(`open_${kind}`, "Open") : ""}${has(s, 8) ? button(stop, "Stop") : ""}${has(s, 2) ? button(`close_${kind}`, "Close") : ""}</div>` : ""}</div>`;
  }

  mediaHtml(s) {
    const a = s.attributes, known = isKnown(s), playing = s.state === "playing", can = known && (playing ? has(s, 1) || has(s, 4096) : has(s, 16384)) && !["off", "standby"].includes(s.state);
    const action = playing ? (has(s, 1) ? "media_pause" : "media_stop") : "media_play";
    return `<div class="card"><div class="row"><div><h3 class="name">${name(s)}</h3><span class="soft name">${known ? esc([a.media_title, a.media_artist].filter(Boolean).join(", ")) || words(s.state) : "Not available"}</span></div>
      ${can ? `<button class="pill main" data-do="call" data-id="${esc(s.entity_id)}" data-action="${action}" data-key="play ${esc(s.entity_id)}">${playing ? "Pause" : "Play"}</button>` : ""}</div>
      ${known && has(s, 4) && a.volume_level != null ? this.slider("volume", [s.entity_id], a.volume_level * 100, "Volume", "warm") : ""}</div>`;
  }

  /* --- what you do --- */
  show(floor) {
    this.floor = floor; this.eye = null;
    const rooms = this.data.house.rooms.filter(r => r.floor === floor);
    if (rooms.length && !rooms.some(r => r.id === this.room)) this.room = rooms[0].id;
    this.shadowRoot.querySelectorAll("[data-do=floor]").forEach(b => b.setAttribute("aria-pressed", b.dataset.id === floor));
    this.view3d?.set({ floor, selected: this.room, camera: null }); this.update();
  }

  pick(id) { this.room = id; this.eye = null; this.view3d?.set({ selected: id, camera: null }); this.update(); }

  look(id) { this.eye = id; this.view3d?.set({ camera: id }); this.update(); }

  call(domain, service, data) {
    // Home Assistant shows the message itself when something is refused.
    return Promise.resolve(this._hass.callService(domain, service, data)).catch(() => {}).finally(() => { this.seen = {}; if (this.data) this.update(); });
  }

  click(e) {
    const b = e.target.closest("[data-do]"); if (!b || b.disabled) return;
    const { id, ids, action, value } = b.dataset;
    switch (b.dataset.do) {
      case "load": this.load(); break;
      case "menu": this.dispatchEvent(new Event("hass-toggle-menu", { bubbles: true, composed: true })); break;
      case "page": this.page = id; this.render(); break;
      case "floor": this.show(id); break;
      case "turn": this.view3d?.turn(Number(id)); break;
      case "room": this.pick(id); break;
      case "eye": this.look(id); break;
      case "more": this.dispatchEvent(new CustomEvent("hass-more-info", { bubbles: true, composed: true, detail: { entityId: id } })); break;
      case "open": this.eye = null; this.room = id; this.floor = this.find(id).floor; this.page = "house"; this.render(); break;
      case "toggle": { // A partly lit room is switched off first.
        const list = ids.split(","), on = b.getAttribute("aria-checked") === "false";
        this.call(list[0].split(".")[0], on ? "turn_on" : "turn_off", { entity_id: list }); break;
      }
      case "temp": this.call("climate", "set_temperature", { entity_id: id, temperature: Number(value) }); break;
      case "call": this.call(id.split(".")[0], action, { entity_id: id }); break;
    }
  }

  slide(input) {
    const list = input.dataset.ids.split(","), v = Number(input.value), kind = input.dataset.kind;
    const [domain, service, data] = {
      brightness: ["light", "turn_on", { brightness_pct: v }], percentage: ["fan", "set_percentage", { percentage: v }], volume: ["media_player", "volume_set", { volume_level: v / 100 }],
      cover_position: ["cover", "set_cover_position", { position: v }], valve_position: ["valve", "set_valve_position", { position: v }],
    }[kind];
    clearTimeout(this.rest);
    this.call(domain, service, { entity_id: list, ...data }).then(() => { this.rest = setTimeout(() => { this.sliding = false; if (this.data) this.update(); }, 800); });
  }
}

if (!customElements.get("home-3d-dashboard-panel")) customElements.define("home-3d-dashboard-panel", Home3DDashboardPanel);
