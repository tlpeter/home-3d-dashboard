/* The look of the panel. */
export default `
:host { display: block; height: calc(100dvh - var(--safe-area-inset-top, 0px) - var(--safe-area-inset-bottom, 0px)); overflow: hidden; container-type: inline-size; --bg: #060607; --card: #17181b; --card2: #232428; --line: #34363c; --text: #f6f5f3; --soft: #a9abb1; --hot: #ff6a2b; --warm: #ffb03a;
  background: var(--bg); color: var(--text); color-scheme: dark; font-family: var(--ha-font-family-body, Roboto, system-ui, sans-serif); font-size: 15px; }
* { box-sizing: border-box; }
button, input { font: inherit; color: inherit; }
button { cursor: pointer; border: 0; background: none; }
:focus-visible { outline: 2px solid var(--warm); outline-offset: 2px; }
svg { width: 24px; height: 24px; fill: currentColor; flex: none; }
h1, h2, h3, p { margin: 0; }
.app { height: 100%; display: grid; grid-template-columns: 96px minmax(0, 1fr); grid-template-rows: minmax(0, 1fr); }
nav { display: flex; flex-direction: column; gap: 6px; padding: 16px 10px; overflow-y: auto; }
nav button { flex: none; min-height: 62px; border-radius: 20px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; font-size: 13px; font-weight: 500; color: var(--soft); }
nav button[aria-current] { background: #fff; color: #111; }
main { min-width: 0; height: 100%; display: flex; flex-direction: column; gap: 16px; padding: 20px 24px 20px 8px; overflow: auto; }
header { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; } header > .row { margin-right: auto; } .full .menu { display: none; }
h1 { font-size: 32px; line-height: 1.1; letter-spacing: -.02em; }
h2 { font-size: 24px; line-height: 1.15; } h3 { font-size: 17px; font-weight: 500; }
.soft { color: var(--soft); } .small { font-size: 13px; }
.chips { display: flex; gap: 8px; flex-wrap: wrap; }
.chip { min-height: 44px; padding: 0 18px; border-radius: 22px; border: 1px solid var(--line); font-weight: 500; }
.chip[aria-pressed=true] { background: #fff; color: #111; border-color: #fff; }
.tag { background: var(--card2); border-radius: 14px; padding: 5px 12px; font-size: 13px; white-space: nowrap; }
.house { flex: 1; min-height: 0; display: grid; grid-template-columns: minmax(0, 1fr) 340px; grid-template-rows: minmax(0, 1fr); gap: 20px; }
.stage { position: relative; border-radius: 28px; overflow: hidden; min-height: 300px; background: radial-gradient(circle at 50% 35%, #2a3040, #0f1116 75%); }
canvas { position: absolute; inset: 0; width: 100%; height: 100%; touch-action: pan-y; cursor: grab; }
.label { position: absolute; left: 0; top: 0; min-height: 32px; padding: 0 12px; border-radius: 16px; background: rgba(20,21,24,.82); font-size: 13px; font-weight: 500; white-space: nowrap; will-change: transform; }
.label::after { content: ""; position: absolute; inset: -6px; }
.label[aria-pressed=true] { background: var(--hot); color: #160700; }
.label[hidden] { display: none; }
.eye { width: 36px; height: 36px; padding: 0; border-radius: 50%; display: grid; place-items: center; color: #8fd0ff; } .eye svg { width: 20px; height: 20px; }
.eye[aria-pressed=true] { background: #8fd0ff; color: #06121c; }
.light { position: absolute; left: 0; top: 0; width: 26px; height: 26px; padding: 0; border-radius: 50%; display: grid; place-items: center; background: rgba(20,21,24,.86); border: 1.5px solid #7d8088; color: #c9cbd1; will-change: transform; }
.light::after { content: ""; position: absolute; inset: -8px; border-radius: 50%; } .light svg { width: 16px; height: 16px; } .light[hidden] { display: none; }
.light.on { background: var(--c); border-color: #fff; color: #1a1206; box-shadow: 0 0 14px 4px var(--c); } .light.off { opacity: .5; border-style: dashed; }
.light.moving { cursor: grab; touch-action: none; border-color: #8dbaff; } .light.now { cursor: grabbing; outline: 3px solid #3f8cff; outline-offset: 2px; z-index: 2; }
.tip { display: none; position: absolute; top: 31px; left: 50%; transform: translateX(-50%); max-width: 130px; overflow: hidden; text-overflow: ellipsis; padding: 2px 8px; border-radius: 9px; background: rgba(10,11,13,.86); color: var(--text); font-size: 11px; white-space: nowrap; pointer-events: none; } .named .tip { display: block; }
.energy-grid { columns: 320px; column-gap: 14px; } .energy-grid > .card { break-inside: avoid; margin-bottom: 14px; }
.label b { color: var(--c); font-weight: 500; } .label[aria-pressed=true] b { color: inherit; }
.big { font-size: 44px; font-weight: 500; letter-spacing: -.03em; line-height: 1; } .hot { color: var(--warm); font-weight: 500; }
.bars { display: flex; height: 96px; margin-top: 6px; } .bars button { position: relative; flex: 1; min-width: 0; padding: 0; } .bars span { position: absolute; left: 10%; right: 10%; min-height: 3px; border-radius: 3px; } .bars .past { opacity: .4; } .bars .now span { outline: 2px solid #fff; outline-offset: 1px; } .bars [aria-pressed=true]:not(.now) span { outline: 2px solid var(--soft); }
.hours { display: flex; } .hours span { flex: 1; }
table { width: 100%; border-collapse: collapse; } th { font-weight: 500; text-align: left; } thead th { color: var(--soft); font-size: 13px; } td, th { padding: 8px 6px 8px 0; vertical-align: top; } td, thead th { text-align: right; padding-right: 0; } tbody tr { border-top: 1px solid var(--line); }
.use-line { display: flex; flex-direction: column; gap: 4px; } .meter { flex: 1; height: 6px; border-radius: 3px; background: var(--card2); overflow: hidden; } .meter span { display: block; height: 100%; border-radius: 3px; background: var(--hot); }
.walk { position: absolute; left: 14px; top: 14px; display: flex; align-items: center; gap: 6px; z-index: 3; }
.tour { display: none; position: absolute; left: 14px; right: 14px; bottom: 14px; gap: 6px; overflow-x: auto; padding: 6px; border-radius: 28px; background: rgba(14,15,17,.82); z-index: 3; } .tour .chip { flex: none; border-color: transparent; }
.walking .tour { display: flex; justify-content: safe center; } .walking .turn { bottom: 84px; } .walking .usage { display: none; } .walking canvas { touch-action: none; }
.usage { position: absolute; left: 14px; bottom: 14px; display: flex; align-items: center; gap: 6px; } .usage[aria-pressed=true] { background: #fff; color: #111; }
.movebar .chips { flex: none; } .movebar .row > :first-child { min-height: 2.6em; display: block; overflow: hidden; } .movebar .name { display: inline-block; max-width: 100%; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; vertical-align: bottom; } .movebar:empty { display: none; } button.link { text-decoration: underline; min-height: 32px; padding: 0; }
.picture { position: relative; width: 100%; aspect-ratio: 16 / 9; border-radius: 16px; overflow: hidden; background: #0b0c0e; display: grid; place-items: center; padding: 0; }
.picture img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; } .picture img[hidden] { display: none; }
.turn { position: absolute; right: 14px; bottom: 14px; display: flex; gap: 8px; }
.round { width: 48px; height: 48px; border-radius: 50%; background: var(--card2); display: grid; place-items: center; flex: none; }
.side { overflow: auto; display: flex; flex-direction: column; gap: 12px; }
.title { display: flex; align-items: center; justify-content: space-between; gap: 10px; flex-wrap: wrap; }
.card { background: linear-gradient(#212226, #151619); border-radius: 26px; padding: 18px; display: flex; flex-direction: column; gap: 14px; flex: none; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-width: 0; }
.row > :first-child { min-width: 0; } .name { overflow-wrap: anywhere; }
.list { display: flex; flex-direction: column; gap: 10px; border-top: 1px solid var(--line); padding-top: 12px; }
.switch { width: 58px; height: 34px; border-radius: 17px; background: #494b52; position: relative; flex: none; transition: background .15s; }
.switch::before { content: ""; position: absolute; inset: -5px; }
.switch::after { content: ""; position: absolute; left: 4px; top: 4px; width: 26px; height: 26px; border-radius: 50%; background: #fff; transition: transform .15s; }
.switch[aria-checked=true] { background: var(--hot); } .switch[aria-checked=true]::after { transform: translateX(24px); }
.switch[aria-checked=mixed] { background: #3f8cff; } .switch[aria-checked=mixed]::after { transform: translateX(12px); }
.switch:disabled { opacity: .4; }
input[type=range] { width: 100%; height: 32px; margin: 0; background: none; -webkit-appearance: none; appearance: none; cursor: pointer; }
input[type=range]::-webkit-slider-runnable-track { height: 8px; border-radius: 4px; background: linear-gradient(90deg, var(--tone, var(--hot)) calc(var(--v) * 1%), #3f4147 0); }
input[type=range]::-webkit-slider-thumb { -webkit-appearance: none; width: 24px; height: 24px; margin-top: -8px; border-radius: 50%; background: #fff; border: 5px solid var(--tone, var(--hot)); }
input[type=range]::-moz-range-track { height: 8px; border-radius: 4px; background: #3f4147; } input[type=range]::-moz-range-progress { height: 8px; border-radius: 4px; background: var(--tone, var(--hot)); }
input[type=range]::-moz-range-thumb { width: 14px; height: 14px; border-radius: 50%; background: #fff; border: 5px solid var(--tone, var(--hot)); }
.pill { min-height: 44px; padding: 0 18px; border-radius: 22px; background: var(--card2); font-weight: 500; } .pill.main { background: #fff; color: #111; }
.dial { position: relative; width: 220px; height: 150px; margin: 0 auto; } .dial svg { width: 100%; height: 100%; }
.dial div { position: absolute; inset: 58px 0 auto; text-align: center; } .dial b { font-size: 36px; letter-spacing: -.02em; display: block; line-height: 1.1; }
.center { justify-content: center; }
.grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; }
.wide { grid-template-columns: repeat(auto-fill, minmax(280px, 1fr)); align-items: start; }
.room { text-align: left; min-height: 104px; align-items: stretch; justify-content: space-between; }
.room.lit { background: linear-gradient(#6b3215, #2a1810); }
.group { display: flex; flex-direction: column; gap: 12px; }
.message { max-width: 520px; margin: 12vh auto 0; }
.note { background: #2a2417; color: #ffdca0; border-radius: 16px; padding: 10px 16px; font-size: 14px; }
.note.bad { background: #3a1714; color: #ffc9bd; }
label.pill { display: inline-flex; align-items: center; cursor: pointer; flex: none; } label.link { cursor: pointer; text-decoration: underline; min-height: 32px; display: inline-flex; align-items: center; flex: none; }
.choose { align-self: flex-start; flex: none; }
.search { width: 100%; min-height: 44px; border-radius: 22px; border: 1px solid var(--line); background: #0e0f11; padding: 0 16px; }
.choices { display: flex; flex-direction: column; max-height: 46vh; overflow: auto; }
.choice { display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 6px 2px; cursor: pointer; border-bottom: 1px solid var(--card2); }
.choice > span { min-width: 0; display: flex; flex-direction: column; } .choice input { width: 24px; height: 24px; accent-color: var(--hot); flex: none; }
.staff-grid { display: grid; grid-template-columns: 300px minmax(0, 1fr); gap: 20px; align-items: start; }
.person { flex-direction: row; align-items: center; padding: 12px 16px; text-align: left; border-radius: 22px; } .person[aria-pressed=true] { background: #fff; color: #111; }
.face { width: 42px; height: 42px; border-radius: 50%; background: #3a3c43; color: #fff; display: grid; place-items: center; font-weight: 500; flex: none; }
.who { min-width: 0; display: flex; flex-direction: column; } .dim { opacity: .72; } .blue { color: #8dbaff; }
.wrap.chips { flex-wrap: wrap; margin: 0; padding: 0; } .pill:disabled { opacity: .45; cursor: default; }
.detail .card { gap: 12px; } .line { border-top: 1px solid var(--card2); padding-top: 10px; display: flex; flex-direction: column; gap: 10px; }
.line .list { padding-left: 14px; border-top: 0; padding-top: 0; }
.fold { text-align: left; min-height: 44px; display: flex; flex-direction: column; justify-content: center; flex: 1; padding: 0; } .fold:not(:disabled) .name::after { content: " ▾"; color: var(--soft); } .fold[aria-expanded=true] .name::after { content: " ▴"; }
.levels { display: flex; background: #0e0f11; border-radius: 22px; padding: 3px; flex: none; } .levels button { min-height: 40px; padding: 0 13px; border-radius: 20px; font-size: 13px; font-weight: 500; color: var(--soft); white-space: nowrap; }
.levels button[aria-pressed=true] { background: var(--hot); color: #160700; } .levels button:first-child[aria-pressed=true] { background: #494b52; color: #fff; } .levels.part button[aria-pressed=true] { background: #3f8cff; color: #04142e; }
.savebar { position: sticky; bottom: -12px; background: #2b2d34; box-shadow: 0 -8px 24px rgba(0,0,0,.5); }
.back { display: none; }
.menu { display: none; }
.narrow:not(.full) .menu { display: grid; }
.narrow header > .row { justify-content: flex-start; }
@container (max-width: 1040px) { .house { grid-template-columns: minmax(0, 1fr) 300px; } }
@container (max-width: 760px) {
  .app { grid-template-columns: minmax(0, 1fr); grid-template-rows: minmax(0, 1fr) auto; }
  nav { grid-row: 2; flex-direction: row; gap: 2px; justify-content: safe center; overflow-x: auto; padding: 8px 6px; border-top: 1px solid var(--card2); }
  nav button { min-height: 52px; min-width: 43px; padding: 0; flex: 1; max-width: 96px; font-size: 11px; border-radius: 18px; }
  header { flex-wrap: wrap; } header .chips { order: 3; flex: 1 0 calc(100% + 28px); max-width: calc(100% + 28px); } .full .stage { height: 56vh; }
  main { padding: 14px 14px 20px; } h1 { font-size: 26px; }
  .house { display: flex; flex-direction: column; flex: none; } .stage { height: 46vh; min-height: 280px; flex: none; } .side { overflow: visible; }
  .chips { flex-wrap: nowrap; overflow-x: auto; max-width: 100%; margin: 0 -14px; padding: 2px 14px; } .chip { flex: none; }
  .movebar .row { flex-wrap: wrap; } .movebar .row > :first-child { flex: 1 1 100%; height: 3.9em; }
  .staff-grid { grid-template-columns: minmax(0, 1fr); } .chosen .people, .wide-only { display: none; } .back { display: block; flex: none; }
  .detail > .row { justify-content: flex-start; } .lines { flex-wrap: wrap; } .lines .levels { width: 100%; } .levels button { flex: 1; }
}
@container (max-width: 430px) { nav button { font-size: 10px; } .energy-grid { columns: 1; } }
@media (prefers-reduced-motion: reduce) { * { transition: none !important; } }
`;
