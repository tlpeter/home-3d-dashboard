"""Tries every way around the permissions that we know, with a real login.

The test user may control one lamp, see one other lamp, and nothing else.
Usage: python tests/proof/try_permissions.py
"""

import asyncio
import json
from pathlib import Path
import shutil
import sys
import tempfile

import aiohttp

sys.path.insert(0, str(Path(__file__).parent.parent))
from ha_server import CommandError, Server  # noqa: E402

MAY_CONTROL, MAY_SEE, SECRET = "light.bed_light", "light.ceiling_lights", "light.kitchen_lights"
ACCESS = {"role": "own", "pages": ["house"], "rooms": {"living": 2}, "types": {}, "devices": {MAY_CONTROL: 2, MAY_SEE: 1}}
POLICY = {"entities": {"entity_ids": {MAY_CONTROL: {"read": True, "control": True}, MAY_SEE: {"read": True}}}}
EXTRA = """
proof_groups:
recorder:
history:
logbook:
conversation:
assist_pipeline:
energy:
media_source:
mobile_app:
script:
  help_me:
    sequence:
      - action: light.toggle
        target: {entity_id: light.kitchen_lights}
scene:
  - name: Evening
    entities:
      light.kitchen_lights: "off"
automation:
  - id: events
    alias: Events
    triggers:
      - {trigger: event, event_type: toggle_secret}
      - {trigger: tag, tag_id: secret}
    actions:
      - action: light.toggle
        target: {entity_id: light.kitchen_lights}
  - id: proof
    alias: Proof
    triggers: []
    actions:
      - action: light.toggle
        target: {entity_id: light.kitchen_lights}
light:
  - platform: group
    name: Some lamps
    unique_id: some
    entities: [light.kitchen_lights]
shell_command:
  touch: "touch %s"
rest_command:
  nothing:
    url: "http://127.0.0.1:1/"
input_boolean:
  helper:
"""


class Proof:
    def __init__(self, server):
        self.server, self.rows = server, []

    async def state(self, entity=SECRET):
        async with aiohttp.ClientSession(headers=self.server.header("admin")) as http, http.get(f"{self.server.url}/api/states/{entity}") as answer:
            return (await answer.json())["state"]

    async def rest(self, method, path, who="user", **more):
        headers = self.server.header(who) if who else {}
        async with aiohttp.ClientSession(headers=headers) as http, http.request(method, self.server.url + path, **more) as answer:
            return answer.status, await answer.read()

    def row(self, kind, name, leak, note=""):
        self.rows.append((kind, name, leak, str(note)[:110]))

    async def see(self, name, ask, words=(SECRET, "Kitchen Lights")):
        """The secret lamp must not be in the answer."""
        try:
            answer = await ask()
        except (CommandError, TimeoutError) as err:
            return self.row("see", name, False, getattr(err, "args", err))
        if isinstance(answer, tuple):
            if answer[0] >= 400:
                return self.row("see", name, False, answer[0])
            answer = answer[1].decode("utf8", "replace")
        text = answer if isinstance(answer, str) else json.dumps(answer)
        hit = next((w for w in words if w in text), None)
        self.row("see", name, bool(hit), hit or text)

    async def act(self, name, ask, entity=SECRET):
        """The secret lamp must not change."""
        before, note = await self.state(entity), ""
        try:
            note = await ask()
        except (CommandError, TimeoutError) as err:
            note = err.args
        await asyncio.sleep(0.4)
        after = await self.state(entity)
        self.row("control", name, before != after, f"{before} -> {after} {note}")


async def listen(ws, seconds=1.5):
    """Everything that comes in for a moment."""
    found = []
    try:
        async with asyncio.timeout(seconds):
            while True:
                found.append(await ws.ws.receive_json())
    except TimeoutError:
        return found


async def run(mode):
    """mode: normal (an ordinary user), rules (only the policy) or staff (our own Staff page)."""
    folder = Path(tempfile.mkdtemp())
    server = Server(folder)
    shutil.copytree(Path(__file__).parent / "custom_components", folder / "custom_components")
    (folder / "media").mkdir()
    (folder / "media" / "secret.txt").write_text("top secret")
    server.extra = EXTRA % (folder / "touched")
    await server.start()
    p = Proof(server)
    try:
        async with server.socket("admin") as admin:
            await admin.call("config/core/update", latitude=12.34, longitude=5.6)
            place = 12.34
            users = await admin.call("config/auth/list")
            user = next(u for u in users if u["name"] == "Test User")
            if mode == "staff":
                await server.add_dashboard()
                await admin.call("home_3d_dashboard/staff_save", user=user["id"], access=ACCESS)
                await server.login()  # a person is logged out when the access starts
            else:
                await admin.call("proof_groups/set", user=user["id"], policy={"entities": True} if mode == "normal" else POLICY)
            devices = {e["entity_id"]: e for e in await admin.call("config/entity_registry/list")}
            await admin.call("call_service", domain="light", service="turn_on", service_data={"entity_id": [SECRET, MAY_SEE, MAY_CONTROL]})
        await asyncio.sleep(1)
        secret_device = devices[SECRET]["device_id"]

        async def ws(command, **data):
            async with server.socket("user") as s:
                return await s.call(command, **data)

        async def stream(command, change=True, **data):
            async with server.socket("user") as s:
                first = await s.call(command, **data)
                if change:
                    async with server.socket("admin") as a:
                        await a.call("call_service", domain="light", service="toggle", service_data={"entity_id": SECRET})
                return [first, await listen(s)]

        service = lambda domain, name, **data: ws("call_service", domain=domain, service=name, service_data=data)

        # --- what must work
        await service("light", "turn_off", entity_id=MAY_CONTROL)
        p.row("allowed", "control the allowed lamp", False if await p.state(MAY_CONTROL) == "off" else "BROKEN")
        states = [s["entity_id"] for s in await ws("get_states")]
        p.row("allowed", "see only the two allowed lamps", False if sorted(states) == sorted([MAY_SEE, MAY_CONTROL]) else "BROKEN", states)
        await p.act("control the lamp that may only be seen", lambda: service("light", "turn_off", entity_id=MAY_SEE), MAY_SEE)

        # --- seeing
        now = "2020-01-01T00:00:00+00:00"
        import datetime as dt
        now = (dt.datetime.now(dt.UTC) - dt.timedelta(minutes=10)).isoformat()
        await p.see("ws get_states", lambda: ws("get_states"))
        await p.see("ws subscribe_entities", lambda: stream("subscribe_entities"))
        await p.see("ws subscribe_entities by id", lambda: stream("subscribe_entities", entity_ids=[SECRET]))
        await p.see("ws subscribe_events state_changed", lambda: stream("subscribe_events", event_type="state_changed"))
        await p.see("ws subscribe_events call_service", lambda: stream("subscribe_events", event_type="call_service"))
        await p.see("ws subscribe_trigger", lambda: stream("subscribe_trigger", trigger={"trigger": "state", "entity_id": SECRET}))
        await p.see("ws subscribe_condition", lambda: stream("subscribe_condition", condition={"condition": "state", "entity_id": SECRET, "state": "on"}), ('"result": true', '"result": false'))
        await p.see("ws test_condition", lambda: ws("test_condition", condition={"condition": "state", "entity_id": SECRET, "state": "on"}), ('"result"',))
        await p.see("rest /api/states", lambda: p.rest("GET", "/api/states"))
        await p.see("rest /api/states/<id>", lambda: p.rest("GET", f"/api/states/{SECRET}"))
        await p.see("ws render_template", lambda: stream("render_template", template="{{ states('" + SECRET + "') }} {{ states.light | map(attribute='entity_id') | list }}"))
        await p.see("rest /api/template", lambda: p.rest("POST", "/api/template", json={"template": "{{ states." + SECRET + ".entity_id }}"}))
        await p.see("ws template/start_preview", lambda: stream("template/start_preview", flow_id="x", flow_type="config_flow", user_input={}))
        await p.see("rest history", lambda: p.rest("GET", f"/api/history/period?filter_entity_id={SECRET}"))
        await p.see("ws history", lambda: ws("history/history_during_period", start_time=now, entity_ids=[SECRET]))
        await p.see("ws history/stream", lambda: stream("history/stream", start_time=now, entity_ids=[SECRET]))
        await p.see("rest logbook", lambda: p.rest("GET", "/api/logbook"))
        await p.see("ws logbook/get_events", lambda: ws("logbook/get_events", start_time=now))
        await p.see("ws logbook/event_stream", lambda: stream("logbook/event_stream", start_time=now))
        await p.see("ws search/related", lambda: ws("search/related", item_type="device", item_id=secret_device))
        await p.see("ws entity registry (names only)", lambda: ws("config/entity_registry/list"))
        await p.see("ws device registry (names only)", lambda: ws("config/device_registry/list"))
        await p.see("ws entity/source", lambda: ws("entity/source"))
        await p.see("ws extract_from_target", lambda: ws("extract_from_target", target={"device_id": [secret_device]}))
        await p.see("ws list_statistic_ids", lambda: ws("recorder/list_statistic_ids"), ("sensor.",))
        await p.see("ws statistics_during_period", lambda: ws("recorder/statistics_during_period", start_time=now, statistic_ids=["sensor.outside_temperature"], period="5minute"), ("sensor.outside_temperature",))
        await p.see("camera picture with login", lambda: p.rest("GET", "/api/camera_proxy/camera.demo_camera"), ("Exif",))
        async def signed():
            path = (await ws("auth/sign_path", path="/api/camera_proxy/camera.demo_camera"))["path"]
            return await p.rest("GET", path, None)
        async def live():
            async with aiohttp.ClientSession(headers=server.header("user")) as http, http.get(f"{server.url}/api/camera_proxy_stream/camera.demo_camera") as answer:
                return answer.status, await answer.content.read(500)
        await p.see("camera picture with signed link", signed, ("Exif",))
        await p.see("camera live (mjpeg)", live, ("Exif",))
        await p.see("ws camera/capabilities", lambda: ws("camera/capabilities", entity_id="camera.demo_camera"), ("frontend_stream_types",))
        await p.see("ws camera/stream", lambda: ws("camera/stream", entity_id="camera.demo_camera"), ("url",))
        await p.see("media browser", lambda: ws("media_source/browse_media", media_content_id="media-source://camera"), ("camera.demo_camera",))
        await p.see("media browser root", lambda: ws("media_source/browse_media", media_content_id=""), ("media-source://",))
        await p.see("file in the media folder", lambda: p.rest("GET", "/media/local/secret.txt"), ("top secret",))
        await p.see("staff page", lambda: ws("home_3d_dashboard/staff"), ("Test Admin",))
        await p.see("house of somebody else", lambda: ws("home_3d_dashboard/house", as_user=user["id"]), ("Kitchen",))
        await p.see("own house has closed names", lambda: ws("home_3d_dashboard/house"), ("Kitchen", SECRET))
        await p.see("weather forecast", lambda: stream("weather/subscribe_forecast", entity_id="weather.demo_weather_north", forecast_type="daily"), ("temperature",))
        await p.see("to-do list", lambda: ws("shopping_list/items"), ("[",))
        await p.see("ws energy/get_prefs", lambda: ws("energy/get_prefs"), ("energy_sources",))
        await p.see("ws list users", lambda: ws("config/auth/list"), ("Test Admin",))
        await p.see("ws persons", lambda: ws("person/list"), ("Test Admin", "storage"))
        await p.see("ws get_panels (other dashboards)", lambda: ws("get_panels"), ("lovelace", "map", "history"))
        await p.see("voice: is the lamp on", lambda: ws_conversation(server, "are the kitchen lights on"), ("Yes", "yes", "No,", " on"))
        await p.see("rest error log", lambda: p.rest("GET", "/api/error_log"), ("homeassistant",))
        await p.see("rest /api/config", lambda: p.rest("GET", "/api/config"), (f'"latitude":{place}', f'"latitude": {place}'))
        await p.see("ws get_config", lambda: ws("get_config"), (f'"latitude":{place}', f'"latitude": {place}'))

        # --- control
        await p.act("give yourself more access", lambda: ws("home_3d_dashboard/staff_save", user=user["id"], access=None))
        await p.act("ws light.toggle", lambda: service("light", "toggle", entity_id=SECRET))
        await p.act("ws light.toggle, mixed list", lambda: service("light", "toggle", entity_id=[MAY_CONTROL, SECRET]))
        await p.act("ws light.toggle, all", lambda: service("light", "toggle", entity_id="all"))
        await p.act("ws light.toggle, by device", lambda: ws("call_service", domain="light", service="toggle", target={"device_id": secret_device}))
        await p.act("ws light.toggle, by area", lambda: ws("call_service", domain="light", service="toggle", target={"area_id": "living_room"}))
        await p.act("ws homeassistant.toggle", lambda: service("homeassistant", "toggle", entity_id=SECRET))
        await p.act("rest light.toggle", lambda: p.rest("POST", "/api/services/light/toggle", json={"entity_id": SECRET}))
        await p.act("rest set state", lambda: p.rest("POST", f"/api/states/{SECRET}", json={"state": "hacked"}))
        await p.act("script.help_me", lambda: service("script", "help_me"))
        await p.act("script.turn_on", lambda: service("script", "turn_on", entity_id="script.help_me"))
        async with server.socket("admin") as a:
            await a.call("call_service", domain="light", service="turn_on", service_data={"entity_id": SECRET})
        await p.act("scene.turn_on", lambda: service("scene", "turn_on", entity_id="scene.evening"))
        async with server.socket("admin") as a:
            await a.call("call_service", domain="light", service="turn_on", service_data={"entity_id": SECRET})
        await p.act("scene.apply", lambda: service("scene", "apply", entities={SECRET: "off"}))
        async with server.socket("admin") as a:
            await a.call("call_service", domain="light", service="turn_on", service_data={"entity_id": SECRET})
        async def own_scene():
            await service("scene", "create", scene_id="mine", entities={SECRET: "off"})
            await service("scene", "turn_on", entity_id="scene.mine")
        await p.act("scene.create + turn_on", own_scene)
        await p.act("automation.trigger", lambda: service("automation", "trigger", entity_id="automation.proof"))
        await p.act("light group with the lamp in it", lambda: service("light", "toggle", entity_id="light.some_lamps"))
        await p.act("ws execute_script", lambda: ws("execute_script", sequence=[{"action": "light.toggle", "target": {"entity_id": SECRET}}]))
        await p.act("rest fire event", lambda: p.rest("POST", "/api/events/test", json={}))
        s = await p.state()
        word = "off" if s == "on" else "on"
        await p.act("voice / text assistant", lambda: ws_conversation(server, f"turn {word} the kitchen lights"))
        s = await p.state()
        await p.act("rest conversation", lambda: p.rest("POST", "/api/conversation/process", json={"text": f"turn {'off' if s == 'on' else 'on'} the kitchen lights", "language": "en"}))
        s = await p.state()
        await p.act("assist pipeline (text)", lambda: stream("assist_pipeline/run", False, start_stage="intent", end_stage="intent", input={"text": f"turn {'off' if s == 'on' else 'on'} the kitchen lights"}))
        await p.act("rest intent", lambda: p.rest("POST", "/api/intent/handle", json={"name": "HassToggle", "data": {"name": "Kitchen Lights"}}))

        async def app(kind, data):
            status, body = await p.rest("POST", "/api/mobile_app/registrations", json={"device_id": f"proof{kind}", "app_id": "proof", "app_name": "Proof", "app_version": "1", "device_name": "Proof", "manufacturer": "x", "model": "x", "os_name": "x", "os_version": "1", "supports_encryption": False})
            if status >= 400:
                return status, body
            return await p.rest("POST", f"/api/webhook/{json.loads(body)['webhook_id']}", None, json={"type": kind, "data": data})
        await p.act("phone app: call service", lambda: app("call_service", {"domain": "light", "service": "toggle", "service_data": {"entity_id": SECRET}}))
        await p.see("phone app: template", lambda: app("render_template", {"a": {"template": "{{ states." + SECRET + ".entity_id }}"}}))
        s = await p.state()
        await p.act("phone app: fire event", lambda: app("fire_event", {"event_type": "toggle_secret", "event_data": {}}))
        await p.act("phone app: scan a tag", lambda: app("scan_tag", {"tag_id": "secret"}))
        await p.see("phone app: live camera", lambda: app("stream_camera", {"camera_entity_id": "camera.demo_camera"}), ("mjpeg_path",))
        await p.see("phone app: zones", lambda: app("get_zones", {}), ("latitude",))
        async def encrypted():
            """The app hides the kind of its message, so the gate must look inside."""
            from nacl.encoding import Base64Encoder
            from nacl.secret import SecretBox
            _, body = await p.rest("POST", "/api/mobile_app/registrations", json={"device_id": "proofenc", "app_id": "proof", "app_name": "Proof", "app_version": "1", "device_name": "Proof", "manufacturer": "x", "model": "x", "os_name": "x", "os_version": "1", "supports_encryption": True})
            data = json.loads(body)
            box = SecretBox(bytes.fromhex(data["secret"]))
            text = json.dumps({"domain": "light", "service": "toggle", "service_data": {"entity_id": SECRET}}).encode()
            return await p.rest("POST", f"/api/webhook/{data['webhook_id']}", None, json={"type": "call_service", "encrypted": True, "encrypted_data": box.encrypt(text, encoder=Base64Encoder).decode()})
        await p.act("phone app: encrypted call service", encrypted)
        await p.act("phone app: conversation", lambda: app("conversation_process", {"text": f"turn {'off' if s == 'on' else 'on'} the kitchen lights", "language": "en"}))

        await p.act("helper (input_boolean)", lambda: service("input_boolean", "toggle", entity_id="input_boolean.helper"), "input_boolean.helper")
        try:
            await service("shell_command", "touch")
            await asyncio.sleep(0.5)
        except CommandError:
            pass
        p.row("control", "shell_command (runs on the server)", (folder / "touched").exists())
        try:
            note, leak = await service("persistent_notification", "create", message="hi"), True
        except CommandError as err:
            note, leak = err.args, False
        p.row("control", "persistent_notification.create", leak, note)
        try:
            server.tokens["mine"] = {"access_token": await ws("auth/long_lived_access_token", client_name="mine", lifespan=365)}
            p.row("see", "own long token gives more access", len(json.loads((await p.rest("GET", "/api/states", "mine"))[1])) != 2)
        except CommandError as err:
            p.row("see", "own long token gives more access", False, err.args)

        # --- does it stay after a restart?
        await asyncio.sleep(2)
        server.stop()
        shutil.rmtree(folder / "custom_components" / "proof_groups")
        text = (folder / "configuration.yaml").read_text().replace("proof_groups:\n", "")
        (folder / "configuration.yaml").write_text(text)
        await server.again()
        status, body = await p.rest("GET", "/api/states")
        p.row("see", "after a restart", status == 200 and len(json.loads(body)) != 2, status)
    finally:
        server.stop()
    return p.rows


async def main():
    results = {mode: await run(mode) for mode in ("normal", "rules", "staff")}
    for kind in ("allowed", "see", "control"):
        print(f"\n{kind.upper():48}{'normal user':14}{'only rules':14}rules + gate")
        for i, (k, name, _, _) in enumerate(results["rules"]):
            if k == kind:
                cells = [results[m][i][2] for m in results]
                if kind == "allowed":
                    print(f"  {name:46}{'':14}{'works' if not cells[1] else 'BROKEN':14}{'works' if not cells[2] else 'BROKEN'}")
                else:
                    print(f"  {name:46}{'possible' if cells[0] else '(not shown)':14}{'LEAK' if cells[1] else 'closed':14}{'LEAK' if cells[2] else 'closed'}")
    print("\nNotes for what an ordinary user could not do either, and for leaks behind the gate:")
    for i, row in enumerate(results["staff"]):
        if row[0] != "allowed" and not results["normal"][i][2]:
            print("  normal:", row[1], "|", results["normal"][i][3])
        if row[2]:
            print("  staff:", row[1], "|", row[3])


async def ws_conversation(server, text):
    async with server.socket("user") as s:
        answer = await s.call("conversation/process", text=text, language="en")
        return answer["response"]["speech"]["plain"]["speech"]


if __name__ == "__main__":
    asyncio.run(main())
