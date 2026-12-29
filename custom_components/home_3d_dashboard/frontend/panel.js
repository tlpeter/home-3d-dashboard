/* Home 3D Dashboard: the panel in Home Assistant.
   What someone may do is decided by Home Assistant, never by this file. */
import css from "./panel.css.js";
import { translator } from "./words.js";
import { tour } from "./route.js";
import { EnergyPage } from "./energy.js";
import { StaffPage } from "./staff.js";
import { canDim, choosable, isEntrance, isKnown, keepIn, lightPlaces, roomLook, sortDevices, useHue, watt } from "./model.js";

const esc = v => String(v ?? "").replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const icon = {
  house: "M12 3 2 11.5h3V21h5v-6h4v6h5v-9.5h3z", rooms: "M3 3h8v8H3zm10 0h8v8h-8zM3 13h8v8H3zm10 0h8v8h-8z", menu: "M3 6h18v2H3zm0 5h18v2H3zm0 5h18v2H3z",
  full: "M5 5h5v2H7v3H5zm9 0h5v5h-2V7h-3zm3 9h2v5h-5v-2h3zm-7 3v2H5v-5h2v3z", small: "M14 14h5v2h-3v3h-2zm-9 0h5v5H8v-3H5zm3-9h2v5H5V8h3zm11 3v2h-5V5h2v3z",
  camera: "M4 6h11v4l5-3v10l-5-3v4H4z", cameras: "M4 6h11v4l5-3v10l-5-3v4H4z", climate: "M10 14.5V5a2 2 0 1 1 4 0v9.5a4.5 4.5 0 1 1-4 0z", music: "M9 4l11-2v13.5a3 3 0 1 1-2-2.8V6.5l-7 1.3v10.7a3 3 0 1 1-2-2.8z", outside: "M12 2l6 8h-3l4 6h-6v6h-2v-6H5l4-6H6z",
  energy: "M13 2 4 14h6l-1 8 9-12h-6z",
  staff: "M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm0 2c-4 0-8 2-8 5v3h16v-3c0-3-4-5-8-5zm8-2a3.500 3.500 0 1 0-1.600-6.600 6 6 0 0 1 0 6.200A3.500 3.500 0 0 0 17 11zm1 2.100c1.400 1.200 2 2.900 2 4.900v3h4v-3c0-2.700-3-4.500-6-4.900z",
  walk: "M13.500 5.500a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM9.800 8.900 7 23h2.100l1.800-8 2.100 2v6h2v-7.500l-2.100-2 .6-3A7.300 7.300 0 0 0 19 13v-2a5 5 0 0 1-4.300-2.400l-1-1.600a2 2 0 0 0-2.500-.8L6 8.300V13h2V9.600z",
  light: "M9 21h6v-2H9zm3-19a7 7 0 0 0-4 12.700V17h8v-2.300A7 7 0 0 0 12 2z",
  left: "M12 5V1L6.500 6.500 12 12V8a5 5 0 1 1-5 5H5a7 7 0 1 0 7-8z", right: "M12 5V1l5.500 5.500L12 12V8a5 5 0 1 0 5 5h2a7 7 0 1 1-7-8z",
};
const svg = name => `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${icon[name]}"/></svg>`;
const name = s => esc(s.attributes.friendly_name || s.entity_id);
const words = v => { const t = String(v).replaceAll("_", " "); return esc(t.charAt(0).toUpperCase() + t.slice(1)); };
const has = (s, bit) => ((s.attributes.supported_features || 0) & bit) !== 0;
const OUTSIDE = "outside";
/* Pages that show one kind of device of every room. */
const KINDS = { climate: ["climate"], cameras: ["camera"], music: ["media_player"] };
const PAGES = { house: "House", rooms: "Rooms", climate: "Climate", cameras: "Cameras", music: "Music", outside: "Outside", energy: "Energy" };

const FULL = "home_3d_dashboard_full"; // the choice of this device

class Home3DDashboardPanel extends HTMLElement {
  static PAGES = PAGES;

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    this.page = "house"; this.floor = "all"; this.room = null; this.seen = {};
    this.staff = new StaffPage(this, esc); this.energy = new EnergyPage(this, esc);
    const root = this.shadowRoot;
    root.addEventListener("click", e => this.click(e));
    for (const type of ["pointerdown", "pointermove", "pointerup", "pointercancel"]) root.addEventListener(type, e => this.dragLight(e));
    root.addEventListener("keydown", e => this.nudgeLight(e));
    for (const type of ["keydown", "keyup"]) root.addEventListener(type, e => this.walkKey(e));
    root.addEventListener("focusout", () => this.view3d?.tour?.keys.clear());
    root.addEventListener("keydown", e => { if (e.target.matches("label[role=button]") && ["Enter", " "].includes(e.key)) { e.preventDefault(); e.target.querySelector("input").click(); } });
    root.addEventListener("input", e => { if (e.target.type === "search" && "energy" in e.target.dataset) { this.energy.search(e.target.value); return; } if (e.target.type === "search") { this.edit.text = e.target.value; this.fillChoices(); return; } if (e.target.type === "range") { this.sliding = true; this.paint(e.target); } });
    root.addEventListener("change", e => {
      if (e.target.type === "checkbox" && "energy" in e.target.dataset) { this.energy.check(e.target.dataset.id, e.target.checked); return; }
      if (e.target.type === "checkbox" && "light" in e.target.dataset) { const { id, room } = e.target.dataset; this.showLight(id, room, e.target.checked); return; }
      if (e.target.type === "checkbox") { const { id } = e.target.dataset, { chosen } = this.edit; this.edit.chosen = e.target.checked ? [...chosen, id] : chosen.filter(x => x !== id); return; }
      if (e.target.type === "file") { this.importHouse(e.target.files[0]); e.target.value = ""; return; }
      if (e.target.type === "range") this.slide(e.target); });
  }

  connectedCallback() {
    this.startFull(); if (this._hass && !this.data) this.load(); else if (this.data) this.render(); }
  disconnectedCallback() { this.stopFull(); this.drop(); this.forgetPhoto(); this.listening?.removeEventListener("ready", this.again); this.listening = null; }

  /* When the admin changes the access, Home Assistant makes a new connection. Then the house can be another one. */
  again = () => { if (!this.data?.me.admin && !this.data?.me.preview) this.load(true); };
  listen() {
    const { connection } = this._hass; if (this.listening === connection || !this.isConnected) return;
    this.listening?.removeEventListener("ready", this.again); this.listening = connection; connection?.addEventListener("ready", this.again);
  }

  set hass(hass) {
    const first = !this._hass, language = hass.language || hass.locale?.language; this._hass = hass;
    if (language !== this.language) { this.language = language; this.t = translator(language); if (this.data) this.render(); }
    this.listen();
    if (first) { if (this.isConnected) this.load(); } else if (this.data) this.update(); // else connectedCallback loads it
  }
  get hass() { return this._hass; }
  set narrow(v) { this._narrow = v; this.shadowRoot.querySelector(".app")?.classList.toggle("narrow", !!v); }

  /* --- full screen --- */
  /* Two things: Home Assistant hides its menu, and the browser hides its bars.
     Not every device can do the second. This device remembers the choice. */
  startFull() {
    try { this.full = localStorage.getItem(FULL) === "1"; } catch { this.full = false; }
    this.leaving = () => { if (!document.fullscreenElement && this.browserFull) this.setFull(false); this.browserFull = Boolean(document.fullscreenElement); };
    document.addEventListener("fullscreenchange", this.leaving);
    if (this.full) this.hideMenu(true);
  }

  /* On another page of Home Assistant everything is normal again. */
  stopFull() {
    document.removeEventListener("fullscreenchange", this.leaving);
    this.hideMenu(false);
    if (this.browserFull && !document.hidden) document.exitFullscreen?.().catch(() => {});
    this.browserFull = false;
  }

  hideMenu(hide) {
    if (Boolean(this.menuHidden) === hide || (hide && this._hass?.kioskMode)) return; // somebody else hid it already
    this.menuHidden = hide; window.dispatchEvent(new CustomEvent("hass-kiosk-mode", { detail: { enable: hide } }));
  }

  /* A browser only allows this right after a tap. */
  fillScreen() { if (document.fullscreenEnabled && !document.fullscreenElement) document.documentElement.requestFullscreen({ navigationUI: "hide" }).catch(() => {}); }

  setFull(on) {
    this.full = on;
    try { if (on) localStorage.setItem(FULL, "1"); else localStorage.removeItem(FULL); } catch { /* then it is not remembered */ }
    this.hideMenu(on);
    if (on) this.fillScreen(); else if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    this.shadowRoot.querySelector(".app")?.classList.toggle("full", on);
    const b = this.shadowRoot.querySelector("[data-do=full]"); if (b) b.outerHTML = this.fullButton();
    this.shadowRoot.querySelector("[data-do=full]")?.focus({ preventScroll: true });
  }

  fullButton() { const text = this.t(this.full ? "Leave full screen" : "Full screen"); return `<button class="round" data-do="full" aria-label="${text}" title="${text}">${svg(this.full ? "small" : "full")}</button>`; }

  get me() { return this.data.me; }
  /* May this person control it? Home Assistant checks this again. */
  may(s) { return this.me.admin || this.me.levels[s.entity_id] === 2; }
  pages() { return this.me.admin ? { ...PAGES, staff: "Staff" } : Object.fromEntries(Object.entries(PAGES).filter(([id]) => this.me.pages.includes(id))); }
  open() { return this.data.house.rooms.filter(r => !r.locked); }
  top() { this.shadowRoot.querySelector("main")?.scrollTo(0, 0); }

  /* The admin looks at the dashboard of somebody else. The buttons do nothing then. */
  async preview(id) { this.energy.data = this.energy.pick = null; this.usage = false; this.as = id; this.back = this.page; this.page = "house"; this.floor = "all"; await this.load(); }
  async stopPreview() { this.energy.data = null; this.usage = false; this.as = null; this.page = this.back; await this.load(); }

  async load(quiet = false) {
    if (!quiet) this.message(this.t("Loading your home…"));
    try {
      this.data = await this._hass.callWS({ type: "home_3d_dashboard/house", ...(this.as ? { as_user: this.as } : {}) });
    } catch (err) {
      this.data = this.as = null;
      const text = err?.code === "unauthorized" ? this.t("You have no access to this dashboard. Ask your admin.") : err?.code === "invalid_house" ? err.message : this.t("The house could not be loaded.");
      this.message(err?.code === "invalid_house" ? this.t("Your house file has a mistake") : this.t("This does not work now"), text, err?.code !== "unauthorized", err?.code === "invalid_house");
      return;
    }
    await this.getPhoto();
    const { cameras } = this.data.house, rooms = this.open();
    if (!cameras.some(c => c.id === this.eye)) this.eye = null;
    if (!rooms.some(r => r.id === this.room)) this.room = (rooms.find(r => r.floor !== OUTSIDE) || rooms[0])?.id ?? null;
    const pages = Object.keys(this.pages()); if (!pages.includes(this.page)) this.page = pages[0] || null;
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

  message(title, text = "", again = false, own = false) {
    this.drop();
    this.shadowRoot.innerHTML = `<style>${css}</style><div class="card message" role="status"><h2>${esc(title)}</h2>${text ? `<p class="soft">${esc(text)}</p>` : ""}
      ${again ? `<div><button class="pill main" data-do="load">${this.t("Try again")}</button> ${own ? this.importButton("pill") : ""}</div>` : ""}${this.full ? `<div>${this.fullButton()}</div>` : ""}</div>`;
  }

  /* One button for a zip or a house file. */
  importButton(look) { return `<label class="${look}" tabindex="0" role="button">${this.t(this.busy ? "Importing…" : "Import a house")}<input type="file" accept=".zip,.json,application/zip,application/json" hidden ${this.busy ? "disabled" : ""}></label>`; }

  async importHouse(file) {
    if (!file || this.busy) return;
    this.busy = true; this.problem = null; if (this.data) this.render();
    try {
      const answer = await this._hass.fetchWithAuth("/api/home_3d_dashboard/house", { method: "POST", body: file, headers: { "Content-Type": "application/octet-stream" } });
      if (!answer.ok) this.problem = (await answer.json().catch(() => ({}))).message || this.t("The house could not be imported.");
    } catch { this.problem = this.t("The house could not be imported."); }
    this.busy = false;
    if (!this.problem) { this.floor = "all"; await this.load(); } else if (this.data) this.render(); else this.message(this.t("Your house file has a mistake"), this.problem, true, true);
  }

  drop() { clearInterval(this.fresh); this.sizer?.disconnect(); this.view3d?.dispose(); this.view3d = this.sizer = null; this.turnNo = (this.turnNo || 0) + 1; }

  /* --- pages --- */
  render() {
    this.edit = this.moving = this.energy.pick = null; this.walking = false; this.drop(); this.seen = {};
    const { t } = this, { house, source, me } = this.data, pages = this.pages(), tab = (id, text) => `<button data-do="page" data-id="${id}" ${this.page === id ? 'aria-current="page"' : ""}>${svg(id)}${t(text)}</button>`;
    const floors = [["all", t("All")], ...(house.rooms.some(r => r.floor === OUTSIDE) ? [[OUTSIDE, t("Outside")]] : []), ...house.floors.map(f => [f.id, f.name])];
    this.shadowRoot.innerHTML = `<style>${css}</style><div class="app ${this._narrow ? "narrow" : ""} ${this.full ? "full" : ""}">
      <nav aria-label="${t("Pages")}">${Object.entries(pages).map(([id, text]) => tab(id, text)).join("")}</nav>
      <main><header><div class="row"><button class="round menu" data-do="menu" aria-label="${t("Open the Home Assistant menu")}">${svg("menu")}</button><div><p class="soft date">${esc(this.today())}</p><h1>${this.page ? t(pages[this.page]) : ""}</h1></div></div>
        ${this.page === "house" ? `<div class="chips" role="group" aria-label="${t("Floor")}">${floors.map(([id, text]) => `<button class="chip" data-do="floor" data-id="${esc(id)}" aria-pressed="${this.floor === id}">${esc(text)}</button>`).join("")}</div>` : ""}${this.fullButton()}</header>
        ${me.preview ? `<div class="note row"><span>${t("You see the dashboard as {name}. The buttons do nothing now.", { name: esc(me.name) })}</span><button class="pill main" data-do="stop-preview">${t("Stop")}</button></div>` : ""}
        ${this.page ? "" : `<p class="soft">${t("Nothing is open for you yet. Ask your admin.")}</p>`}
        ${this.problem ? `<p class="note bad" role="alert">${esc(this.problem)}</p>` : ""}
        ${source === "example" && me.admin && this.page !== "staff" ? `<div class="note row"><span>${t("This is a made-up example house. Add your own house file to see your home here.")}</span>${this.importButton("pill main")}</div>` : ""}
        ${this.noPhoto && me.admin ? `<p class="note">${t("The photo of the ground was not found: {name}. Put it next to the house file.", { name: esc(house.ground.image) })}</p>` : ""}
        ${this.page === "house" ? `<div class="movebar"></div><div class="house"><div class="stage"><canvas tabindex="0" aria-label="${t("3D view of the house. Drag to turn.")}"></canvas><div class="labels"></div><div class="lights"></div><div class="eyes"></div>
          ${pages.energy ? `<button class="pill usage" data-do="usage" aria-pressed="${Boolean(this.usage)}">${svg("energy")}${t("Usage")}</button>` : ""}${this.tourRooms().length ? `<button class="pill walk" data-do="walk">${svg("walk")}<span>${t("Walk")}</span></button><div class="tour" role="group" aria-label="${t("Walk to a room")}"></div>` : ""}<div class="turn"><button class="round" data-do="turn" data-id="-45" aria-label="${t("Turn left")}">${svg("left")}</button><button class="round" data-do="turn" data-id="45" aria-label="${t("Turn right")}">${svg("right")}</button></div></div>
          <section class="side" aria-label="${t("Room")}"></section></div><div class="row soft small"><span>${esc(house.credit)}</span>${me.admin ? `<span class="chips"><button class="pill" data-do="move">${t("Lights in 3D")}</button>${source === "own" ? this.importButton("link") : ""}</span>` : ""}</div>` : this.page ? `<div class="group ${{ rooms: "rooms", staff: "staff", energy: "energy" }[this.page] || "kinds"}"></div>` : ""}
      </main></div>`;
    this.update();
    if (this.page === "house") this.start3d(); else if (this.page === "staff") this.staff.load(); else if (this.page === "energy") this.energy.load();
    this.fresh = setInterval(() => this.newPictures(), 10000);
  }

  today() {
    const text = new Date().toLocaleDateString(this.language, { weekday: "long", day: "numeric", month: "long", timeZone: this._hass.config?.time_zone });
    return text.charAt(0).toUpperCase() + text.slice(1);
  }

  /* Camera pictures are renewed every ten seconds, only while you look. */
  newPictures() {
    if (document.hidden) return;
    if (this.page === "energy" || this.usage) this.energy.load();
    const date = this.shadowRoot.querySelector(".date"); if (date) date.textContent = this.today();
    this.shadowRoot.querySelectorAll("img[data-picture]").forEach(i => { i.hidden = false; i.src = `${i.dataset.picture}&time=${Date.now()}`; });
  }

  async start3d() {
    const turn = this.turnNo, canvas = this.shadowRoot.querySelector("canvas"), { house } = this.data;
    try {
      const { House3D } = await import("./house3d.js");
      if (turn !== this.turnNo || !canvas.isConnected) return;
      this.view3d = new House3D(canvas, house, { pick: id => this.pick(id), floor: id => this.show(id), enter: id => this.enter(id), frame: (places, eyes, lights) => { this.label(this.moving ? [] : places, [...eyes, ...(this.usage ? [] : lights).map(l => ({ ...l, small: true }))]); this.putEyes(this.moving ? [] : eyes); this.putLights(this.usage ? [] : lights); } }, this.photo);
      this.sizer = new ResizeObserver(() => this.view3d?.resize()); this.sizer.observe(canvas);
      this.view3d.set({ floor: this.floor, selected: this.room, camera: this.eye });
      this.update();
    } catch (err) {
      if (turn !== this.turnNo) return;
      console.warn("Home 3D Dashboard: the 3D view does not start", err);
      const stage = this.shadowRoot.querySelector(".stage");
      if (stage) stage.innerHTML = `<div class="message card"><h3>${this.t("The 3D view does not work on this device")}</h3><p class="soft">${this.t("You can use every room from the Rooms page.")}</p><div><button class="pill main" data-do="page" data-id="rooms">${this.t("Open Rooms")}</button></div></div>`;
    }
  }

  /* Put the names on the rooms, and move them apart when they overlap. */
  label(places, eyes = []) {
    const box = this.shadowRoot.querySelector(".labels"); if (!box) return;
    const use = this.usage && this.energy.data?.rooms || {}, power = id => (id in use ? watt(use[id], this.language) : ""), key = places.map(p => p.id + power(p.id)).join();
    if (box.dataset.key !== key) {
      box.dataset.key = key;
      box.innerHTML = places.map(p => `<button class="label" data-do="room" data-id="${esc(p.id)}">${esc(this.find(p.id).name)}${power(p.id) ? ` <b style="--c:hsl(${useHue(use[p.id])} 85% 65%)">${power(p.id)}</b>` : ""}</button>`).join("");
      this.sizes = [...box.children].map(b => [b.offsetWidth + 6, b.offsetHeight + 4]);
    }
    const w = box.parentElement.clientWidth, h = box.parentElement.clientHeight;
    const keep = (v, low, high) => Math.min(high, Math.max(low, v));
    const at = places.map((p, i) => ({ ...p, x: keep(p.x, 0, w), y: keep(p.y, 0, h), w: this.sizes[i][0], h: this.sizes[i][1] }));
    // The names also stay away from the cameras and the turn buttons.
    const fixed = [...eyes.filter(e => e.front).map(e => ({ ...e, w: e.small ? 26 : 38, h: e.small ? 26 : 38, stay: true })), { x: w - 66, y: h - 38, w: 112, h: 56, stay: true, up: true }, ...(this.pages().energy ? [{ x: 72, y: h - 38, w: 134, h: 56, stay: true, up: true }] : []), ...(this.shadowRoot.querySelector(".walk") ? [{ x: 66, y: 36, w: 124, h: 56, stay: true, down: true }] : [])], all = [...at, ...fixed];
    for (let round = 0; round < 24; round++) {
      all.forEach((a, i) => all.slice(i + 1).forEach(b => {
        if (b.stay && a.stay) return;
        const dx = (a.w + b.w) / 2 - Math.abs(a.x - b.x), dy = (a.h + b.h) / 2 - Math.abs(a.y - b.y);
        if (dx > 0 && dy > 0) { const s = (b.up || (!b.down && a.y < b.y) ? -dy : dy) / (b.stay ? 1 : 2); a.y += s; if (!b.stay) b.y -= s; }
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
      box.innerHTML = eyes.map(e => `<button class="label eye" data-do="eye" data-id="${esc(e.id)}" aria-label="${this.t("Camera")} ${esc(this.data.house.cameras.find(c => c.id === e.id).name)}">${svg("camera")}</button>`).join("");
    }
    [...box.children].forEach((b, i) => { const e = eyes[i]; b.hidden = !e.front; b.style.transform = `translate(${e.x - 18 | 0}px, ${e.y - 18 | 0}px)`; b.setAttribute("aria-pressed", e.id === this.eye); });
  }

  /* --- the lights in the 3D house --- */
  /* The places only change when the house, the devices or the saved places change. */
  places() {
    const { house, entities, lights } = this.data, key = JSON.stringify([entities, lights]);
    if (this.placed?.key !== key || this.placed.house !== house) this.placed = { key, house, list: lightPlaces(house, entities, lights) };
    return this.placed.list;
  }

  showLights() {
    const { states } = this._hass, drag = this.moving?.drag;
    this.view3d?.setLights(this.places().filter(l => states[l.id]).map(l => {
      const s = states[l.id], on = isKnown(s) && s.state === "on", color = s.attributes.rgb_color, at = drag?.id === l.id && drag.room === l.room ? drag.at : [l.x, l.y];
      return { ...l, x: at[0], y: at[1], level: on ? (s.attributes.brightness ?? 255) / 255 : 0, color: on && color ? `rgb(${color.map(Number).join()})` : null };
    }));
  }

  putLights(lights) {
    const box = this.shadowRoot.querySelector(".lights"); if (!box) return;
    const { states } = this._hass, { moving } = this, key = lights.map(l => `${l.room} ${l.id}`).join();
    if (box.dataset.key !== key) {
      box.dataset.key = key;
      box.innerHTML = lights.map(l => `<button class="light" data-do="light" data-id="${esc(l.id)}" data-room="${esc(l.room)}">${svg("light")}<span class="tip" aria-hidden="true"></span></button>`).join("");
    }
    [...box.children].forEach((b, i) => {
      const l = lights[i], s = states[l.id]; if (!s) { b.hidden = true; return; }
      const title = s.attributes.friendly_name || s.entity_id, now = moving?.id === l.id && moving.room === l.room;
      b.hidden = !l.front; b.style.transform = `translate(${l.x - 13 | 0}px, ${l.y - 13 | 0}px)`; b.style.setProperty("--c", l.color || "#ffc46b");
      b.classList.toggle("on", l.level > 0); b.classList.toggle("off", !isKnown(s)); b.classList.toggle("moving", Boolean(moving)); b.classList.toggle("now", now);
      b.classList.toggle("named", Boolean(moving) && l.room === moving.room);
      if (b.title !== title) { b.title = title; b.setAttribute("aria-label", title); b.lastChild.textContent = title; }
      if (this.may(s) && isKnown(s) && !moving) b.setAttribute("aria-pressed", l.level > 0); else b.removeAttribute("aria-pressed");
    });
  }

  /* A tap switches the light and shows its room. When you may only look, it only shows the room. */
  tapLight(id, room) {
    if (this.moving) { this.choose(id, room); return; }
    const s = this._hass.states[id];
    if (!this.walking) this.room = room; this.eye = this.edit = null; this.seen = {};
    // Outside, choosing a place moves the view. The light must stay under your finger.
    if (!this.walking && this.floor !== "outside" && this.floor !== "all") this.view3d?.set({ selected: room, camera: null });
    this.update();
    if (s && isKnown(s) && this.may(s)) this.call("light", s.state === "on" ? "turn_off" : "turn_on", { entity_id: id });
  }

  /* Colour the rooms by what they use now. The house must be open for that. */
  toggleUsage() {
    this.stopWalking();
    this.usage = !this.usage; this.shadowRoot.querySelector(".usage")?.setAttribute("aria-pressed", this.usage);
    if (this.moving) this.stopMoving();
    if (this.usage) { if (!this.data.house.floors.some(f => f.id === this.floor)) this.show(this.data.house.floors[0].id); this.energy.load(); }
    this.update(); this.view3d?.ask();
  }

  /* --- walking through the house --- */
  tourRooms() { const { house } = this.data; if (this.toured?.house !== house) this.toured = { house, rooms: tour(house) }; return this.toured.rooms; }

  startWalking() {
    const rooms = this.tourRooms(); if (!this.view3d || !rooms.length) return;
    if (this.usage) this.toggleUsage(); if (this.moving) this.stopMoving();
    const room = rooms.find(r => r.id === this.room) || rooms.find(r => r.floor === this.floor) || rooms[0];
    this.walking = true; this.walkTo(room.id); this.top();
    this.shadowRoot.querySelector("canvas").focus({ preventScroll: true });
  }

  walkTo(id) { this.view3d.walkTo(id); this.enter(id); }

  stopWalking() {
    if (!this.walking) return;
    this.walking = false; this.view3d?.stopWalking(); this.floor = this.find(this.room).floor; this.view3d?.set({ floor: this.floor, selected: this.room }); this.enter(this.room);
  }

  /* You are in this room now: its devices are next to the house. */
  enter(id) {
    this.room = id; if (this.walking) this.floor = this.find(id).floor; this.eye = this.edit = null; this.seen = {};
    this.shadowRoot.querySelector(".stage")?.classList.toggle("walking", this.walking);
    this.shadowRoot.querySelectorAll("[data-do=floor]").forEach(b => b.setAttribute("aria-pressed", b.dataset.id === this.floor));
    const text = this.shadowRoot.querySelector(".walk span"); if (text) text.textContent = this.t(this.walking ? "Back to the overview" : "Walk");
    const bar = this.shadowRoot.querySelector(".tour");
    if (bar) {
      if (this.walking && !bar.children.length) bar.innerHTML = this.tourRooms().map(r => `<button class="chip" data-do="tour" data-id="${esc(r.id)}">${esc(r.name)}</button>`).join("");
      for (const b of bar.children) {
        const here = b.dataset.id === id; b.setAttribute("aria-pressed", here);
        if (here && this.walking) bar.scrollTo({ left: b.offsetLeft - (bar.clientWidth - b.offsetWidth) / 2, behavior: "smooth" });
      }
    }
    this.update();
  }

  /* The arrow keys, or W, A, S and D. */
  walkKey(e) {
    const name = { ArrowUp: "up", KeyW: "up", ArrowDown: "down", KeyS: "down", ArrowLeft: "left", KeyA: "left", ArrowRight: "right", KeyD: "right" }[e.code];
    if (!this.walking || !name || e.ctrlKey || e.metaKey || e.altKey || (e.type === "keydown" && e.target.matches?.("input"))) return;
    e.preventDefault(); this.view3d?.tour.key(name, e.type === "keydown");
  }

  startMoving() {
    if (!this.me.admin || !this.view3d) return;
    this.stopWalking();
    if (this.usage) this.toggleUsage();
    this.edit = null; this.seen = {}; this.moving = { undo: [], error: null };
    if (this.floor === "all") this.show(this.data.house.floors[0].id); else this.update();
    this.view3d.ask(); this.top();
  }
  stopMoving() { this.moving = null; this.seen = {}; this.update(); this.view3d?.ask(); }

  choose(id, room) { Object.assign(this.moving, { id, room, error: null }); this.update(); this.view3d?.ask(); }

  /* The bar always has the same buttons and height, or the house would jump away under your finger. */
  moveHtml3d() {
    const { t, moving } = this; if (!moving) return "";
    const s = moving.id && this._hass.states[moving.id], own = moving.id && this.data.lights[moving.room]?.[moving.id];
    return `<div class="note"><div class="row"><span>${moving.error ? `<b role="alert">${esc(moving.error)}</b>` : s ? `<b class="name">${name(s)}</b><br>${t(own ? "This place is saved." : "The dashboard chose this place.")}` : t("Choose which lights you see here, and drag them to their place. It is saved right away.")}</span>
      <span class="chips wrap"><button class="pill" data-do="hide-light" data-key="hide-light" ${s ? "" : "disabled"}>${t("Hide")}</button><button class="pill" data-do="auto-place" data-key="auto-place" ${own ? "" : "disabled"}>${t("Automatic place")}</button><button class="pill" data-do="undo-place" data-key="undo-place" ${moving.undo.length ? "" : "disabled"}>${t("Undo")}</button><button class="pill main" data-do="stop-move" data-key="stop-move">${t("Done")}</button></span></div></div>`;
  }

  /* All lights of this floor, to choose from. */
  chooseLightsHtml() {
    const { t } = this, { states } = this._hass, where = this.floor === "all" ? OUTSIDE : this.floor;
    const rooms = this.open().filter(r => r.floor === where).map(r => [r, this.ids(r.id).filter(id => id.startsWith("light.") && states[id])]).filter(([, ids]) => ids.length);
    return `<div class="title"><h2>${t("Lights in 3D")}</h2></div>${rooms.map(([r, ids]) => `<div class="card"><h3>${esc(r.name)}</h3><div>${ids.map(id => `<label class="choice"><input type="checkbox" data-light data-id="${esc(id)}" data-room="${esc(r.id)}" data-key="light ${esc(r.id)} ${esc(id)}" ${id in (this.data.lights[r.id] || {}) ? "checked" : ""}><span class="name">${name(states[id])}</span></label>`).join("")}</div></div>`).join("") || `<div class="card"><p class="soft">${t("There are no lights here. Choose another floor.")}</p></div>`}`;
  }

  /* undefined: not shown, null: shown in an automatic place. */
  async showLight(id, room, on) {
    if (on) Object.assign(this.moving, { id, room }); else if (this.moving.id === id) this.moving.id = null;
    await this.place(id, room, on ? null : undefined);
    this.seen = {}; this.update(); // also puts the tick back when it was not saved
  }

  dragLight(e) {
    const { moving } = this; if (!moving) return;
    if (e.type === "pointerdown") {
      const b = e.target.closest?.(".light"); if (!b || moving.drag || e.button) return;
      const l = this.places().find(p => p.id === b.dataset.id && p.room === b.dataset.room), at = l && this.view3d.under(l, e.clientX, e.clientY); if (!at) return;
      e.preventDefault(); b.setPointerCapture(e.pointerId); b.focus({ preventScroll: true });
      moving.drag = { pointer: e.pointerId, id: l.id, room: l.room, l, at: [l.x, l.y], off: [l.x - at[0], l.y - at[1]], from: [e.clientX, e.clientY], far: false };
      this.choose(l.id, l.room); return;
    }
    const { drag } = moving; if (!drag || drag.pointer !== e.pointerId) return;
    if (e.type === "pointermove") {
      if (!drag.far && Math.hypot(e.clientX - drag.from[0], e.clientY - drag.from[1]) < 5) return;
      drag.far = true; const at = this.view3d.under(drag.l, e.clientX, e.clientY), to = at && this.fit(drag.room, at[0] + drag.off[0], at[1] + drag.off[1]);
      if (to) { drag.at = to; this.showLights(); }
      return;
    }
    if (e.type === "pointerup" && drag.far) this.place(drag.id, drag.room, drag.at); // it stays there until it is saved
    else { moving.drag = null; this.showLights(); }
  }

  /* With the arrow keys: ten centimetres, as seen on the plan. */
  nudgeLight(e) {
    const { moving } = this, step = { ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] }[e.key], b = moving && step && e.target.closest?.(".light"); if (!b) return;
    e.preventDefault(); if (moving.drag) return;
    const { id, room } = b.dataset, l = this.places().find(p => p.id === id && p.room === room), to = l && this.fit(room, l.x + step[0], l.y + step[1]);
    this.choose(id, room); if (to) { moving.drag = { id, room, at: to }; this.place(id, room, to); }
  }

  fit(room, x, y) {
    const r = this.find(room), to = keepIn(r.floor === OUTSIDE ? null : r.points, x, y);
    return to && to.every(n => Math.abs(n) <= 1000) ? to.map(n => Math.round(n * 100) / 100) : null;
  }

  async place(id, room, at, undoing = false) {
    const { moving, data } = this, before = data.lights[room]?.[id];
    try {
      const { lights } = await this._hass.callWS({ type: "home_3d_dashboard/set_light", room, entity: id, ...(at === undefined ? { shown: false } : { place: at }) });
      data.lights = { ...data.lights, [room]: lights }; if (moving && !undoing) moving.undo.push([id, room, before]);
      if (moving) moving.error = null;
    } catch { if (moving) moving.error = this.t("The place could not be saved."); }
    if (moving?.drag?.id === id) moving.drag = null;
    if (this.data) this.update();
  }

  async undoPlace() {
    const last = this.moving.undo.pop(); if (!last) return;
    const [id, room, at] = last; this.floorOf(room); this.choose(at === undefined ? null : id, room); await this.place(id, room, at, true);
  }
  floorOf(room) { const { floor } = this.find(room); if (this.floor !== floor) { const { moving } = this; this.show(floor); this.moving = moving; } }

  find(id) { return this.data.house.rooms.find(r => r.id === id); }
  ids(id) { return this.data.entities[id] || []; }

  /* Draw again only what has changed. */
  update() {
    const { states } = this._hass, { house } = this.data;
    const looks = Object.fromEntries(this.open().map(r => [r.id, roomLook(this.ids(r.id), states)]));
    this.view3d?.setLooks(looks); if (this.view3d) { this.showLights(); this.view3d.setUse(this.usage && this.energy.data?.rooms ? this.energy.data.rooms : null); if (this.usage && this.usedData !== this.energy.data) { this.usedData = this.energy.data; this.view3d.ask(); } }
    const bar = this.shadowRoot.querySelector(".movebar"); if (bar) this.fill(bar, this.moveHtml3d());
    const side = this.shadowRoot.querySelector(".side"), list = this.shadowRoot.querySelector(".rooms"), kinds = this.shadowRoot.querySelector(".kinds"), staff = this.shadowRoot.querySelector(".staff");
    if (staff) this.fill(staff, this.staff.html());
    if (!this.energy.pick) this.draw();
    if (side && !this.sliding && !this.edit) this.fill(side, this.moving ? this.chooseLightsHtml() : this.eye ? this.eyeHtml(house.cameras.find(c => c.id === this.eye), states) : this.room ? this.roomHtml(this.find(this.room), states) : `<div class="card"><h3>${this.t("No rooms are open for you yet.")}</h3></div>`);
    if (list && !this.sliding) this.fill(list, this.alone ? `<button class="pill choose" data-do="alone" data-key="alone">${this.t("Back")}</button><div class="group alone">${this.roomHtml(this.find(this.alone), states)}</div>` : this.roomsHtml(looks, states));
    if (kinds && !this.sliding) this.fill(kinds, this.kindsHtml(states));
  }

  /* Not while the admin is choosing sensors: that would empty the search box. */
  draw() { const box = this.shadowRoot.querySelector(".energy"); if (box) this.fill(box, this.energy.html()); }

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

  /* All climate, all cameras, all music, or everything outside: per room. */
  kindsHtml(states) {
    const rooms = this.open(), types = KINDS[this.page];
    const html = rooms.filter(r => types || r.floor === OUTSIDE).map(r => {
      const cards = this.cards(sortDevices(this.ids(r.id), states), types);
      return cards ? `<div class="group"><h3 class="soft">${esc(r.name)}</h3><div class="grid wide">${cards}</div></div>` : "";
    }).join("");
    return html || `<p class="soft">${this.t("There is nothing here yet.")}</p>`;
  }

  roomsHtml(looks, states) {
    const { house } = this.data, floors = [...house.floors, { id: OUTSIDE, name: this.t("Outside") }];
    return floors.map(f => {
      const rooms = this.open().filter(r => r.floor === f.id); if (!rooms.length) return "";
      return `<div class="group"><h3 class="soft">${esc(f.name)}</h3><div class="grid">${rooms.map(r => {
        const d = sortDevices(this.ids(r.id), states), on = d.light.filter(s => s.state === "on").length, t = d.temperature;
        return `<button class="card room ${looks[r.id].light ? "lit" : ""}" data-do="open" data-id="${esc(r.id)}" data-key="open ${esc(r.id)}"><h3>${esc(r.name)}</h3>
          <span class="row soft"><span>${this.ids(r.id).length ? (d.light.length ? (on ? this.t("{on} of {all} on", { on, all: d.light.length }) : this.t("Lights off")) : this.t("No lights")) : this.t("No devices")}</span>${t ? `<span>${this.value(t)}</span>` : ""}</span></button>`;
      }).join("")}</div></div>`;
    }).join("");
  }

  value(s) {
    const n = Number(s.state), text = Number.isFinite(n) ? n.toLocaleString(this.language, { maximumFractionDigits: 1 }) : s.state;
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
  onOff(title, list, extra = "", together = true) {
    if (!list.length) return "";
    const live = list.filter(isKnown), on = live.filter(s => s.state === "on"), mine = live.filter(s => this.may(s)), ids = mine.map(s => s.entity_id), lit = mine.filter(s => s.state === "on").length;
    const all = !lit ? "false" : lit === mine.length ? "true" : "mixed", only = s => isKnown(s) && !this.may(s);
    const status = !live.length ? this.t("Not available") : list.length === 1 ? this.t(on.length ? "On" : "Off") : on.length ? this.t("{on} of {all} on", { on: on.length, all: list.length }) : this.t("{all} devices, off", { all: list.length });
    return `<div class="card"><div class="row"><div><h3>${title}</h3><span class="soft">${status}</span></div>${(!together && list.length > 1) || (live.length && !mine.length) ? "" : this.toggle(ids, all, title)}</div>${extra}
      ${list.length > 1 ? `<div class="list">${list.map(s => `<div class="row"><span class="name">${name(s)}${isKnown(s) ? "" : ` <span class="soft small">${this.t("Not available")}</span>`}</span>${only(s) ? `<span class="soft">${this.t(s.state === "on" ? "On" : "Off")}</span>` : this.toggle(isKnown(s) ? [s.entity_id] : [], s.state === "on", name(s))}</div>`).join("")}</div>` : ""}</div>`;
  }

  roomHtml(room, states) {
    const d = sortDevices(this.ids(room.id), states), f = this.data.house.floors.find(x => x.id === room.floor), body = this.cards(d);
    return `<div class="title"><h2>${esc(room.name)}</h2><div class="chips">${d.temperature ? `<span class="tag">${this.value(d.temperature)}</span>` : ""}${d.humidity ? `<span class="tag">${this.value(d.humidity)}</span>` : ""}<span class="tag">${f ? esc(f.name) : this.t("Outside")}</span></div></div>
      ${body || `<div class="card"><h3>${this.t("No devices here yet")}</h3><p class="soft">${!this.me.admin ? "" : room.area ? this.t("Add devices to the area “{name}” in Home Assistant, or choose another area for this room in the house file.", { name: esc(room.area) }) : this.t("Give this room an area in the house file.")}</p></div>`}
      ${this.me.admin ? `<button class="pill choose" data-do="edit" data-key="edit">${this.t("Choose devices")}</button>` : ""}`;
  }

  /* --- choosing the devices of a room --- */
  startEdit() {
    const { t } = this, room = this.find(this.room), side = this.shadowRoot.querySelector(".side"); if (!side) return;
    this.edit = { room: room.id, chosen: [...this.ids(room.id)], text: "" }; this.seen = {};
    side.innerHTML = `<div class="title"><h2>${esc(room.name)}</h2></div><div class="card"><h3>${t("Choose devices")}</h3>
      <p class="soft small">${t("This only changes what you see here. Nothing changes in the areas of Home Assistant.")}</p>
      <input type="search" class="search" placeholder="${t("Search all devices")}" aria-label="${t("Search all devices")}">
      <p class="note bad" role="alert" hidden></p><div class="choices"></div>
      <div class="chips"><button class="pill main" data-do="save">${t("Save")}</button><button class="pill" data-do="cancel">${t("Cancel")}</button>${(this.data.changed || []).includes(room.id) ? `<button class="pill" data-do="standard">${t("Back to standard")}</button>` : ""}</div></div>`;
    this.fillChoices();
  }

  fillChoices() {
    const { t } = this, { room, chosen, text } = this.edit, wanted = this.find(room).area, { areas = {} } = this._hass;
    const area = Object.values(areas).find(a => a.area_id === wanted || a.name.toLowerCase() === String(wanted).toLowerCase())?.area_id;
    const { list, more } = choosable(chosen, area, this._hass, text);
    this.shadowRoot.querySelector(".choices").innerHTML = (list.map(e => `<label class="choice"><input type="checkbox" data-id="${esc(e.id)}" ${chosen.includes(e.id) ? "checked" : ""}><span><span class="name">${esc(e.name)}</span><span class="soft small name">${esc([e.area, e.id].filter(Boolean).join(", "))}</span></span></label>`).join("") || `<p class="soft">${t("Nothing found.")}</p>`)
      + (more ? `<p class="soft small">${t("And {n} more. Type more letters to find them.", { n: more })}</p>` : "");
  }

  async saveEdit(entities) {
    const { edit } = this; if (!edit || edit.busy) return; edit.busy = true;
    try {
      const answer = await this._hass.callWS({ type: "home_3d_dashboard/set_devices", room: edit.room, ...(entities ? { entities } : {}) });
      this.data.entities[edit.room] = answer.entities;
      this.data.changed = [...(this.data.changed || []).filter(id => id !== edit.room), ...(answer.changed ? [edit.room] : [])];
      if (this.edit === edit) this.stopEdit(); else this.update();
    } catch {
      edit.busy = false; const alert = this.edit === edit && this.shadowRoot.querySelector(".side [role=alert]");
      if (alert) { alert.hidden = false; alert.textContent = this.t("The devices could not be saved."); }
    }
  }

  stopEdit() { this.edit = null; this.seen = {}; this.update(); }

  /* The cards of a room. With `types` only those kinds. */
  cards(all, types) {
    const { t } = this, cards = [], d = types ? { ...sortDevices([], {}), ...Object.fromEntries(types.map(k => [k, all[k]])) } : all;
    const dim = d.light.filter(s => isKnown(s) && canDim(s) && this.may(s)), lit = dim.filter(s => s.state === "on" && s.attributes.brightness);
    const level = lit.length ? lit.reduce((a, s) => a + s.attributes.brightness, 0) / lit.length / 2.55 : 1;
    cards.push(this.onOff(t("Lights"), d.light, dim.length ? this.slider("brightness", (lit.length ? lit : dim).map(s => s.entity_id), Math.max(1, level), t("Brightness"), "hot", 1) : ""));
    for (const s of d.climate) cards.push(this.climateHtml(s));
    for (const s of d.cover) cards.push(this.moveHtml(s, "cover"));
    for (const s of d.media_player) cards.push(this.mediaHtml(s));
    for (const s of d.fan) cards.push(this.onOff(name(s), [s], isKnown(s) && has(s, 1) && this.may(s) ? this.slider("percentage", [s.entity_id], s.attributes.percentage || 0, t("Speed"), "warm") : ""));
    for (const s of d.valve) cards.push(this.moveHtml(s, "valve"));
    cards.push(this.onOff(t("Switches"), d.switch, "", false));
    for (const s of d.lock) cards.push(`<div class="card"><div class="row"><h3 class="name">${name(s)}</h3><span class="soft">${this.state(s)}</span></div></div>`);
    for (const s of d.camera) cards.push(this.pictureHtml(s));
    return cards.join("");
  }

  /* The state in the language of Home Assistant. */
  state(s, attribute) {
    try {
      const text = attribute ? this._hass.formatEntityAttributeValue(s, attribute) : this._hass.formatEntityState(s);
      if (text) return words(text);
    } catch { /* older versions do not have this */ }
    return words(attribute ? s.attributes[attribute] : s.state);
  }

  pictureHtml(s, title) {
    const link = isKnown(s) && s.attributes.entity_picture;
    return `<div class="card"><h3 class="name">${title ? esc(title) : name(s)}</h3>${link ? `<button class="picture" data-do="more" data-id="${esc(s.entity_id)}" data-key="more ${esc(s.entity_id)}" aria-label="${this.t("Open live view")}"><span class="soft">${this.t("No picture")}</span><img data-picture="${esc(link)}" src="${esc(link)}" alt=""></button>
      <span class="soft small">${this.t("Renewed every 10 seconds. Tap for live view.")}</span>` : `<span class="soft">${this.t("Not available")}</span>`}</div>`;
  }

  eyeHtml(c, states) {
    const s = c.entity && states[c.entity];
    return `<div class="title"><h2>${esc(c.name)}</h2><span class="tag">${this.t("Camera")}</span></div>${s ? this.pictureHtml(s, this.t("Picture")) : `<div class="card"><h3>${this.t("No picture")}</h3><p class="soft">${c.entity ? this.t("Home Assistant has no {name}.", { name: esc(c.entity) }) : this.t("This camera is not linked to Home Assistant. Add its entity in the house file.")}</p></div>`}`;
  }

  climateHtml(s) {
    const a = s.attributes, low = a.min_temp ?? 7, high = a.max_temp ?? 35, goal = a.temperature, step = a.target_temp_step || 0.5, unit = "°", n = 25;
    const num = v => v.toLocaleString(this.language, { maximumFractionDigits: 1 });
    if (!isKnown(s)) return `<div class="card"><div class="row"><h3 class="name">${name(s)}</h3><span class="soft">${this.t("Not available")}</span></div></div>`;
    const now = a.current_temperature != null ? `<span class="tag">${this.t("Now {t}°", { t: num(a.current_temperature) })}</span>` : "";
    if (goal == null) return `<div class="card"><div class="row"><h3 class="name">${name(s)}</h3>${now}</div><span class="soft">${this.state(s)}</span></div>`;
    const at = Math.round(((goal - low) / (high - low)) * (n - 1));
    const dots = Array.from({ length: n }, (_, i) => { const r = Math.PI * (1 - i / (n - 1)); return `<circle cx="${(110 + 92 * Math.cos(r)).toFixed(1)}" cy="${(112 - 92 * Math.sin(r)).toFixed(1)}" r="${i === at ? 9 : 5}" fill="${i === at ? "#fff" : i < at ? (i < n / 2 ? "#ffb03a" : "#ff6a2b") : "#494b52"}"/>`; }).join("");
    const set = (v, sign, label) => `<button class="round" data-do="temp" data-id="${esc(s.entity_id)}" data-value="${Math.min(high, Math.max(low, Math.round(v / step) * step)).toFixed(2)}" data-key="temp${sign} ${esc(s.entity_id)}" aria-label="${label}"><b>${sign}</b></button>`;
    return `<div class="card"><div class="row"><h3 class="name">${name(s)}</h3>${now}</div><div class="dial"><svg viewBox="0 0 220 124" aria-hidden="true">${dots}</svg><div><b>${num(goal)}${unit}</b><span class="soft">${a.hvac_action ? this.state(s, "hvac_action") : this.state(s)}</span></div></div>
      ${!this.may(s) ? "" : `<div class="row center">${set(goal - step, "−", this.t("Cooler"))}${set(goal + step, "+", this.t("Warmer"))}</div>`}</div>`;
  }

  moveHtml(s, kind) {
    const known = isKnown(s), pos = s.attributes.current_position, id = s.entity_id, locked = !this.may(s) || isEntrance(s) || (kind === "valve" && ["water", "gas"].includes(s.attributes.device_class));
    const status = !known ? this.t("Not available") : pos != null && !["opening", "closing"].includes(s.state) ? (pos === 0 ? this.t("Closed") : this.t("{n}% open", { n: pos })) : this.state(s);
    const button = (action, text) => `<button class="pill" data-do="call" data-id="${esc(id)}" data-action="${action}" data-key="${action} ${esc(id)}">${text}</button>`;
    const slide = known && !locked && pos != null && has(s, 4), stop = kind === "cover" ? "stop_cover" : "stop_valve";
    return `<div class="card"><div class="row"><h3 class="name">${name(s)}</h3><span class="soft">${status}</span></div>${slide ? this.slider(`${kind}_position`, [id], pos, this.t("Position"), "warm") : ""}
      ${known && !locked ? `<div class="row">${has(s, 1) ? button(`open_${kind}`, this.t("Open")) : ""}${has(s, 8) ? button(stop, this.t("Stop")) : ""}${has(s, 2) ? button(`close_${kind}`, this.t("Close")) : ""}</div>` : ""}</div>`;
  }

  mediaHtml(s) {
    const a = s.attributes, known = isKnown(s), playing = s.state === "playing", can = known && this.may(s) && (playing ? has(s, 1) || has(s, 4096) : has(s, 16384)) && !["off", "standby"].includes(s.state);
    const action = playing ? (has(s, 1) ? "media_pause" : "media_stop") : "media_play";
    return `<div class="card"><div class="row"><div><h3 class="name">${name(s)}</h3><span class="soft name">${known ? esc([a.media_title, a.media_artist].filter(Boolean).join(", ")) || this.state(s) : this.t("Not available")}</span></div>
      ${can ? `<button class="pill main" data-do="call" data-id="${esc(s.entity_id)}" data-action="${action}" data-key="play ${esc(s.entity_id)}">${this.t(playing ? "Pause" : "Play")}</button>` : ""}</div>
      ${known && this.may(s) && has(s, 4) && a.volume_level != null ? this.slider("volume", [s.entity_id], a.volume_level * 100, this.t("Volume"), "warm") : ""}</div>`;
  }

  /* --- what you do --- */
  show(floor) {
    this.stopWalking();
    this.floor = floor; this.eye = null; this.edit = null; this.seen = {};
    const rooms = this.open().filter(r => r.floor === floor);
    if (rooms.length && !rooms.some(r => r.id === this.room)) this.room = rooms[0].id;
    this.shadowRoot.querySelectorAll("[data-do=floor]").forEach(b => b.setAttribute("aria-pressed", b.dataset.id === floor));
    this.view3d?.set({ floor, selected: this.room, camera: null }); this.update();
  }

  pick(id) { if (this.moving) Object.assign(this.moving, { room: id, id: null }); this.room = id; this.eye = null; this.edit = null; this.seen = {}; this.view3d?.set({ selected: id, camera: null }); this.update(); }

  look(id) { this.eye = id; this.edit = null; this.seen = {}; this.view3d?.set({ camera: id }); this.update(); }

  call(domain, service, data) {
    if (this.me.preview) return Promise.resolve().then(() => { this.seen = {}; this.update(); });
    // Home Assistant shows the message itself when something is refused.
    return Promise.resolve(this._hass.callService(domain, service, data)).catch(() => {}).finally(() => { this.seen = {}; if (this.data) this.update(); });
  }

  click(e) {
    // After a new start only the menu is hidden. The first tap fills the screen again.
    if (this.full && !e.target.closest("[data-do=full]")) this.fillScreen();
    const b = e.target.closest("[data-do]"); if (!b || b.disabled) return;
    const { id, ids, action, value } = b.dataset;
    switch (b.dataset.do) {
      case "load": this.load(); break;
      case "full": this.setFull(!this.full); break;
      case "menu": this.dispatchEvent(new Event("hass-toggle-menu", { bubbles: true, composed: true })); break;
      case "page": this.page = id; this.alone = null; this.render(); break;
      case "staff": this.staff.click(b.dataset); break;
      case "energy": this.energy.click(b.dataset); break;
      case "usage": this.toggleUsage(); break;
      case "stop-preview": this.stopPreview(); break;
      case "alone": this.alone = null; this.seen = {}; this.update(); break;
      case "floor": this.show(id); break;
      case "turn": this.view3d?.turn(Number(id)); break;
      case "room": this.pick(id); break;
      case "eye": this.look(id); break;
      case "walk": if (this.walking) this.stopWalking(); else this.startWalking(); break;
      case "tour": this.walkTo(id); break;
      case "light": this.tapLight(id, b.dataset.room); break;
      case "move": this.startMoving(); break;
      case "stop-move": this.stopMoving(); break;
      case "undo-place": this.undoPlace(); break;
      case "hide-light": this.showLight(this.moving.id, this.moving.room, false); break;
      case "auto-place": this.place(this.moving.id, this.moving.room, null); break;
      case "edit": this.startEdit(); break;
      case "save": this.saveEdit(this.edit.chosen); break;
      case "standard": this.saveEdit(null); break;
      case "cancel": this.stopEdit(); break;
      case "more": this.dispatchEvent(new CustomEvent("hass-more-info", { bubbles: true, composed: true, detail: { entityId: id } })); break;
      case "open": if (!this.pages().house) { this.alone = id; this.seen = {}; this.update(); this.top(); break; } this.eye = null; this.room = id; this.floor = this.find(id).floor; this.page = "house"; this.render(); break;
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
