/* The Energy page. The numbers come from energy.py; what is not set up is not shown. */
import { priceColor, watt } from "./model.js";

const NAMES = { grid: "Electricity", back: "Sent back", solar: "Solar panels", battery: "From the battery", gas: "Gas", water: "Water" };
const FIRST = 8; // devices before "Show all"

export class EnergyPage {
  constructor(panel, esc) { this.panel = panel; this.esc = esc; this.data = null; this.error = null; this.bar = null; this.all = false; this.pick = null; }

  get t() { return this.panel.t; }

  /* Ask again every ten seconds, but only while somebody looks. */
  async load() {
    if (this.busy || !this.panel.hass) return;
    this.busy = true; const as = this.panel.as;
    try { const data = await this.panel.hass.callWS({ type: "home_3d_dashboard/energy", ...(as ? { as_user: as } : {}) }); if (as === this.panel.as) { this.data = data; this.error = null; } }
    catch { this.error = this.t("The energy data could not be loaded."); }
    this.busy = false; if (this.panel.data) this.panel.update();
  }

  number(v, digits = 1) { return v.toLocaleString(this.panel.language, { maximumFractionDigits: digits }); }
  money(v, digits = 2) { try { return v.toLocaleString(this.panel.language, { style: "currency", currency: this.data.currency, minimumFractionDigits: digits, maximumFractionDigits: digits }); } catch { return this.number(v, digits); } }
  power(v) { return watt(v, this.panel.language); }
  clock(date) { return date.toLocaleTimeString(this.panel.language, { hour: "2-digit", minute: "2-digit", timeZone: this.panel.hass.config?.time_zone, ...({ 12: { hour12: true }, 24: { hour12: false } }[this.panel.hass.locale?.time_format] || {}) }); }
  day(date) { return date.toLocaleDateString("en-CA", { timeZone: this.panel.hass.config?.time_zone }); }

  html() {
    const { t, esc, data } = this, bad = this.error ? `<p class="note bad" role="alert">${esc(this.error)}</p>` : "";
    if (!data) return bad || `<p class="soft">${t("Loading…")}</p>`;
    const empty = data.ready ? "" : `<div class="card"><h3>${t("Energy is not set up in Home Assistant")}</h3><p class="soft">${t(this.panel.me.admin ? "Go to Settings, Dashboards, Energy in Home Assistant and add your meter. This page uses the same settings." : "Ask your admin.")}</p></div>`;
    return `${bad}${empty}<div class="energy-grid">${this.nowHtml(data)}${this.priceHtml(data)}${this.totalsHtml(data)}${this.devicesHtml(data)}${this.chargerHtml(data)}</div>`;
  }

  nowHtml({ now, price }) {
    const { t } = this; if (!now || !Object.keys(now).length) return "";
    const line = (text, v) => `<div class="row"><span class="soft">${text}</span><span>${v == null ? t("Not available") : this.power(Math.abs(v))}</span></div>`, big = now.home ?? now.grid;
    const cost = price?.now != null && now.grid > 0 ? this.money((now.grid / 1000) * price.now) : null, more = "solar" in now || "battery" in now;
    return `<div class="card"><h3>${t("Now")}</h3><div class="big">${big == null ? "–" : this.power(big)}</div>${big == null ? `<p class="soft">${t("The power of your meter was not found. Choose a power sensor for the grid in the energy settings of Home Assistant.")}</p>` : ""}
      ${price?.now != null ? line2(t("Price of electricity"), t("{p} per kWh", { p: this.money(price.now) })) : ""}${cost ? line2(t("This costs"), t("{p} per hour", { p: cost })) : ""}
      ${more && "grid" in now ? line(t(now.grid < 0 ? "To the grid" : "From the grid"), now.grid) : ""}${"solar" in now ? line(t("Solar panels"), now.solar) : ""}${"battery" in now ? line(t(now.battery < 0 ? "To the battery" : "From the battery"), now.battery) : ""}</div>`;
    function line2(text, v) { return `<div class="row"><span class="soft">${text}</span><span>${v}</span></div>`; }
  }

  priceHtml({ price }) {
    const { t, esc } = this, slots = (price?.slots || []).map(s => ({ price: s.price, start: new Date(s.start) })); if (slots.length < 2) return "";
    const now = Date.now(), step = slots[1].start - slots[0].start, current = slots.findIndex(s => s.start <= now && now < s.start.getTime() + step), low = Math.min(...slots.map(s => s.price)), high = Math.max(...slots.map(s => s.price));
    const bottom = Math.min(0, low), size = Math.max(high, 0) - bottom || 1, at = this.bar ?? current, chosen = slots[at], today = this.day(new Date());
    const name = s => `${this.clock(s.start)}, ${this.money(s.price, 3)}`, days = [[t("Today"), s => this.day(s.start) === today], [t("Tomorrow"), s => this.day(s.start) !== today]];
    const left = slots.filter(s => s.start.getTime() + step > now), best = left.length ? left.reduce((a, b) => (b.price < a.price ? b : a)) : null;
    return `<div class="card prices"><div class="row"><h3>${t("Price per hour")}</h3>${chosen ? `<span class="tag">${esc(name(chosen))}</span>` : ""}</div>
      ${days.map(([title, fits]) => { const list = slots.map((s, i) => [s, i]).filter(([s]) => fits(s)); if (!list.length) return ""; const best = Math.max(1, Math.round((6 * 3600000) / step));
        return `<div><span class="soft small">${title}</span><div class="bars" role="group" aria-label="${title}">${list.map(([s, i]) => `<button data-do="energy" data-id="bar" data-value="${i}" data-key="bar ${i}" aria-label="${esc(name(s))}" title="${esc(name(s))}" aria-pressed="${i === at}" class="${i === current ? "now" : ""} ${s.start.getTime() + step <= now ? "past" : ""}"><span style="height:${((Math.abs(s.price) / size) * 100).toFixed(1)}%;bottom:${(((Math.min(0, s.price) - bottom) / size) * 100).toFixed(1)}%;background:${priceColor(s.price, low, high)}"></span></button>`).join("")}</div>
          <div class="hours small soft" aria-hidden="true">${list.filter((_, i) => i % best === 0).map(([s]) => `<span>${this.clock(s.start)}</span>`).join("")}</div></div>`; }).join("")}
      ${best ? `<p class="soft small">${t("Cheapest from now: {time}, {p}", { time: `${this.day(best.start) === today ? "" : `${t("Tomorrow").toLowerCase()} `}${this.clock(best.start)}`, p: this.money(best.price, 3) })}</p>` : ""}</div>`;
  }

  totalsHtml({ totals = [] }) {
    const { t } = this, rows = totals.filter(r => r.used_month != null && !(r.kind === "back" && !r.used_month)); if (!rows.length) return "";
    const cell = (r, when) => `<td>${r[`used_${when}`] == null ? "–" : `${this.number(r[`used_${when}`], r.unit === "m³" ? 2 : 1)} ${r.unit}`}${r[`cost_${when}`] != null ? `<br><span class="soft small">${this.money(r[`cost_${when}`])}</span>` : ""}</td>`;
    return `<div class="card"><h3>${t("Used")}</h3><table><thead><tr><td></td><th scope="col">${t("Today")}</th><th scope="col">${t("This month")}</th></tr></thead><tbody>${rows.map(r => `<tr><th scope="row">${t(NAMES[r.kind])}</th>${cell(r, "today")}${cell(r, "month")}</tr>`).join("")}</tbody></table>
      <p class="soft small">${t("From the meters in Home Assistant, a few minutes behind. Costs are without fixed charges.")}</p></div>`;
  }

  devicesHtml({ devices = [] }) {
    const { t, esc } = this; if (!devices.length) return "";
    const list = [...devices].sort((a, b) => (b.power || 0) - (a.power || 0) || (b.today || 0) - (a.today || 0)), top = Math.max(1, ...list.map(d => d.today || 0)), shown = this.all ? list : list.slice(0, FIRST), room = id => this.panel.data.house.rooms.find(r => r.id === id)?.name;
    return `<div class="card"><h3>${t("Biggest users")}</h3><div class="row soft small"><span>${t("Now")}</span><span>${t("Today")}</span></div>${shown.map(d => `<div class="use-line"><div class="row"><span class="name">${esc(d.name)}${d.room && room(d.room) ? ` <span class="soft small">${esc(room(d.room))}</span>` : ""}</span><span class="${d.power > 5 ? "hot" : "soft"}">${d.power == null ? "" : d.power > 5 ? this.power(d.power) : t("Off")}</span></div>
      <div class="row"><span class="meter"><span style="width:${((d.today || 0) / top) * 100}%"></span></span><span class="small soft">${d.today == null ? "–" : `${this.number(d.today, 2)} kWh`}</span></div></div>`).join("")}
      ${list.length > FIRST ? `<button class="pill choose" data-do="energy" data-id="all" data-key="all">${t(this.all ? "Show less" : "Show all {n}", { n: list.length })}</button>` : ""}</div>`;
  }

  chargerHtml({ charger = [] }) {
    const { t, esc } = this, admin = this.panel.me.admin; if (!charger.length && !admin) return "";
    if (this.pick) return `<div class="card charger"><h3>${t("Car charger")}</h3><p class="soft small">${t("Choose the sensors to show. This page never controls the charger.")}</p><input type="search" class="search" data-energy placeholder="${t("Search all sensors")}" aria-label="${t("Search all sensors")}"><p class="note bad" role="alert" hidden></p><div class="choices">${this.choices()}</div>
      <div class="chips wrap"><button class="pill main" data-do="energy" data-id="save">${t("Save")}</button><button class="pill" data-do="energy" data-id="cancel">${t("Cancel")}</button>${this.data.charger_chosen ? `<button class="pill" data-do="energy" data-id="auto">${t("Back to standard")}</button>` : ""}</div></div>`;
    const value = c => { const n = Number(c.state); return `${c.state !== "" && Number.isFinite(n) ? this.number(n, 2) : esc(["unavailable", "unknown"].includes(c.state) ? t("Not available") : c.state)}${c.unit ? ` ${esc(c.unit)}` : ""}`; };
    return `<div class="card charger"><h3>${t("Car charger")}</h3>${charger.map(c => `<div class="row"><span class="soft name">${esc(c.name)}</span><span>${value(c)}</span></div>`).join("") || `<p class="soft">${t("No charger was found. Choose its sensors, or leave this out: only you see this.")}</p>`}
      ${admin ? `<button class="pill choose" data-do="energy" data-id="pick" data-key="pick">${t("Choose sensors")}</button>` : ""}</div>`;
  }

  choices() {
    const { t, esc, pick } = this, find = pick.text.trim().toLowerCase(), { states } = this.panel.hass;
    const all = Object.values(states).filter(s => /^(binary_)?sensor\./.test(s.entity_id)).map(s => ({ id: s.entity_id, name: s.attributes.friendly_name || s.entity_id }));
    const list = all.filter(s => (find ? `${s.name} ${s.id}`.toLowerCase().includes(find) : pick.chosen.includes(s.id))).sort((a, b) => a.name.localeCompare(b.name)), more = Math.max(0, list.length - 60);
    return (list.slice(0, 60).map(s => `<label class="choice"><input type="checkbox" data-energy data-id="${esc(s.id)}" ${pick.chosen.includes(s.id) ? "checked" : ""}><span><span class="name">${esc(s.name)}</span><span class="soft small name">${esc(s.id)}</span></span></label>`).join("") || `<p class="soft">${t(find ? "Nothing found." : "Type a few letters to find a sensor.")}</p>`)
      + (more ? `<p class="soft small">${t("And {n} more. Type more letters to find them.", { n: more })}</p>` : "");
  }

  search(text) { this.pick.text = text; this.panel.shadowRoot.querySelector(".charger .choices").innerHTML = this.choices(); }
  check(id, on) { this.pick.chosen = on ? [...this.pick.chosen, id] : this.pick.chosen.filter(x => x !== id); }

  async save(entities) {
    try { await this.panel.hass.callWS({ type: "home_3d_dashboard/set_charger", entities }); this.pick = null; await this.load(); this.panel.update(); }
    catch { const alert = this.panel.shadowRoot.querySelector(".charger [role=alert]"); if (alert) { alert.hidden = false; alert.textContent = this.t(this.pick.chosen.length > 12 ? "Choose 12 sensors at most." : "The choice could not be saved."); } }
  }

  click({ id, value }) {
    switch (id) {
      case "bar": this.bar = this.bar === Number(value) ? null : Number(value); break;
      case "all": this.all = !this.all; break;
      case "pick": this.pick = { chosen: this.data.charger.map(c => c.id), text: "" }; this.panel.draw(); return;
      case "cancel": this.pick = null; break;
      case "save": this.save(this.pick.chosen); return;
      case "auto": this.save(null); return;
    }
    this.panel.update();
  }
}
