"""The panel in a real browser, inside a real Home Assistant."""

import asyncio
import json
import os
import re
import time
import zipfile

import pytest

import energy_demo
from ha_server import Server

playwright = pytest.importorskip("playwright.async_api")
ON_SCREEN = """() => {
  const read = n => n.nodeType === 3 ? n.data.trim() : ["STYLE", "SCRIPT"].includes(n.nodeName) ? "" : [...(n.shadowRoot?.childNodes || []), ...n.childNodes].map(read).filter(Boolean).join(" | ");
  return `${location.pathname}: ${read(document.body)}`.slice(0, 3000);
}"""
ARGS = ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"]


@pytest.fixture(scope="module")
def loop():
    loop = asyncio.new_event_loop()
    yield loop
    loop.close()


@pytest.fixture(scope="module")
def server(tmp_path_factory, loop):
    server = Server(tmp_path_factory.mktemp("ha"))
    energy_demo.prepare(server)

    async def start():
        await server.start()
        await server.add_dashboard()
        async with server.socket("admin") as ws:
            await energy_demo.fill(ws)
            for entity in ("light.bed_light", "light.ceiling_lights", "light.kitchen_lights"):
                await ws.call("home_3d_dashboard/set_light", room="living", entity=entity, place=None)

    loop.run_until_complete(start())
    yield server
    server.stop()


@pytest.fixture
def run(server, loop):
    """Run a test with a page of one person: run(test, "admin")."""

    async def go(test, who, args):
        async with playwright.async_playwright() as pw:
            browser = await pw.chromium.launch(args=args)
            page = await browser.new_page(viewport={"width": 1280, "height": 800})
            tokens = {**server.tokens[who], "hassUrl": server.url, "clientId": f"{server.url}/", "expires": int(time.time() * 1000) + 1_800_000}
            await page.add_init_script(f"localStorage.setItem('hassTokens', {json.dumps(json.dumps(tokens))})")
            await page.goto(f"{server.url}/home-3d-dashboard")
            try:
                await test(page)
            except BaseException:
                # Tell what was on the screen, so a failure on GitHub can be understood.
                print("ON SCREEN:", await page.evaluate(ON_SCREEN))
                raise
            finally:
                await browser.close()

    return lambda test, who="admin", args=ARGS: loop.run_until_complete(go(test, who, args))


@pytest.fixture
def state(server):
    async def get(entity):
        async with server.socket("admin") as ws:
            return next(s for s in await ws.call("get_states") if s["entity_id"] == entity)

    async def until(entity, check):
        for _ in range(50):
            if check(await get(entity)):
                return
            await asyncio.sleep(0.1)
        raise AssertionError(await get(entity))

    return until


@pytest.fixture
def own_house(server):
    file = server.folder / "home_3d_dashboard" / "house.json"
    file.parent.mkdir(exist_ok=True)
    yield file
    file.unlink(missing_ok=True)


def test_control_devices(run, state):
    async def test(page):
        await page.get_by_role("switch", name="Bed Light").click()
        await state("light.bed_light", lambda s: s["state"] == "on")
        slider = page.get_by_role("slider", name="Brightness")
        await slider.fill("40")
        await state("light.ceiling_lights", lambda s: s["attributes"]["brightness"] == 102)
        await page.get_by_role("button", name="Warmer").click()
        await state("climate.heatpump", lambda s: s["attributes"]["temperature"] > 20)

    run(test)


def test_choose_a_room_by_name_and_in_3d(run):
    async def test(page):
        await page.get_by_role("button", name="Ground floor").click()
        await page.locator(".label[data-id=garage]").click()
        await page.locator(".side h2", has_text="Garage").wait_for()
        await page.wait_for_timeout(1200)
        box = await page.locator(".label[data-id=kitchen]").bounding_box()
        await page.mouse.click(box["x"] + box["width"] / 2 - 20, box["y"] + box["height"] + 12)
        await page.locator(".side h2", has_text="Kitchen").wait_for()

    run(test)


def test_names_never_hide_behind_the_turn_buttons(run):
    async def test(page):
        await page.locator(".chip", has_text="Outside").click()
        for _ in range(8):
            await page.get_by_role("button", name="Turn left").click()
            await page.wait_for_timeout(900)
            for name in ("Garden", "Front garden"):
                await page.locator(".label", has_text=re.compile(f"^{name}$")).click(trial=True, timeout=3000)

    run(test)


def test_pages_per_kind_of_device(run, state):
    async def test(page):
        await page.locator("nav button", has_text="Climate").click()
        await page.locator(".kinds h3", has_text="Living room").wait_for()
        before = []
        await state("climate.heatpump", lambda s: before.append(s["attributes"]["temperature"]) or True)
        await page.get_by_role("button", name="Cooler").first.click()
        await state("climate.heatpump", lambda s: s["attributes"]["temperature"] < before[0])
        assert await page.locator(".kinds").get_by_text("Ceiling Lights").count() == 0
        await page.locator("nav button", has_text="Outside").click()
        await page.locator(".kinds", has_text="Back Garden").wait_for()
        await page.locator("nav button", has_text="Music").click()
        await page.get_by_text("There is nothing here yet.").wait_for()

    run(test)


def test_all_pages_fit_on_a_phone(run):
    async def test(page):
        await page.set_viewport_size({"width": 390, "height": 844})
        last = page.locator("nav button").last
        await last.wait_for()
        box = await last.bounding_box()
        assert box["x"] + box["width"] <= 390

    run(test)


def test_dutch_when_home_assistant_is_dutch(run):
    async def test(page):
        await page.evaluate("localStorage.setItem('selectedLanguage', '\"nl\"')")
        await page.reload()
        await page.locator("nav button", has_text="Kamers").wait_for()
        await page.locator(".side", has_text="Verlichting").wait_for()

    run(test)


def test_garage_door_has_no_buttons(run):
    async def test(page):
        await page.get_by_role("button", name="Ground floor").click()
        await page.locator(".label[data-id=garage]").click()
        card = page.locator(".side .card", has_text="Garage Door")
        await card.wait_for()
        assert await card.locator("button, input").count() == 0

    run(test)


def test_3d_view_rests_when_nothing_happens(run):
    async def test(page):
        await page.locator(".side h2").wait_for()
        await page.wait_for_timeout(2500)
        count = await page.evaluate("""async () => {
          const find = root => { for (const e of root.querySelectorAll('*')) { if (e.localName === 'home-3d-dashboard-panel') return e; const f = e.shadowRoot && find(e.shadowRoot); if (f) return f; } };
          const view = find(document).view3d, draw = view.draw.bind(view); let n = 0;
          view.draw = () => { n++; draw(); }; await new Promise(r => setTimeout(r, 1500)); const rest = n;
          view.turn(45); await new Promise(r => setTimeout(r, 1500)); return [rest, n];
        }""")
        assert count[0] == 0
        assert count[1] > 0

    run(test)


def test_works_without_3d(run):
    async def test(page):
        await page.get_by_text("The 3D view does not work on this device").wait_for()
        await page.get_by_role("button", name="Open Rooms").click()
        await page.get_by_role("button", name="Bedroom").click()
        await page.locator(".side h2", has_text="Bedroom").wait_for()

    run(test, args=["--disable-gpu", "--disable-3d-apis"])


def test_normal_user_does_not_get_the_panel(run):
    async def test(page):
        await page.get_by_text("Test User", exact=True).wait_for()
        await page.wait_for_timeout(1500)
        assert await page.locator("home-3d-dashboard-panel").count() == 0

    run(test, "user")


async def middle(locator):
    box = await locator.bounding_box()
    return box["x"] + box["width"] / 2, box["y"] + box["height"] / 2


async def ground_floor(page):
    await page.get_by_role("button", name="Ground floor").click()
    await page.locator(".light[data-id='light.bed_light']").wait_for()
    await page.wait_for_timeout(1000)


def test_lights_in_3d_can_be_switched(run, state):
    async def test(page):
        await ground_floor(page)
        light = page.locator(".light[data-id='light.bed_light']")
        before = []
        await state("light.bed_light", lambda s: before.append(s["state"]) or True)
        assert await light.get_attribute("aria-pressed") == ("true" if before[0] == "on" else "false")
        await light.click()
        await state("light.bed_light", lambda s: s["state"] != before[0])
        await page.locator(f".light[data-id='light.bed_light'][aria-pressed={'false' if before[0] == 'on' else 'true'}]").wait_for()
        # Dragging does nothing when you are not moving lights.
        old = await middle(light)
        await page.mouse.move(*old)
        await page.mouse.down()
        await page.mouse.move(old[0] + 40, old[1] + 20, steps=4)
        await page.mouse.up()
        await page.wait_for_timeout(300)
        assert await middle(light) == old

    run(test)


def test_only_chosen_lights_are_shown(run):
    async def test(page):
        await ground_floor(page)
        study = page.locator(".light[data-id='light.entrance_color_white_lights']")
        assert await page.locator(".light").count() == 3  # the light of the study is not chosen
        await page.get_by_role("button", name="Lights in 3D").click()
        choice = page.get_by_role("checkbox", name="Entrance Color + White Lights")
        assert await choice.is_checked() is False
        await choice.check()
        await study.wait_for()
        await page.reload()
        await ground_floor(page)
        await study.wait_for()
        await page.get_by_role("button", name="Lights in 3D").click()
        await study.click()
        await page.get_by_role("button", name="Hide").click()
        await study.wait_for(state="detached")
        assert await choice.is_checked() is False
        await page.get_by_role("button", name="Undo").click()
        await study.wait_for()
        await choice.uncheck()
        await study.wait_for(state="detached")

    run(test)


@pytest.mark.parametrize("touch", [False, True])
def test_move_a_light(run, server, touch):
    async def test(page):
        if touch:
            await page.set_viewport_size({"width": 390, "height": 844})
        await page.locator(".side h2").wait_for()
        await page.locator("canvas").wait_for()
        await page.wait_for_timeout(1500)
        await page.get_by_role("button", name="Lights in 3D").click()
        light = page.locator(".light[data-id='light.bed_light']")
        await light.wait_for()
        await page.wait_for_timeout(1000)
        start = await middle(light)
        goal = (start[0] + 25, start[1] + 12)
        if touch:
            cdp = await page.context.new_cdp_session(page)
            point = lambda x, y: {"touchPoints": [{"x": x, "y": y}]}
            await cdp.send("Input.dispatchTouchEvent", {"type": "touchStart", **point(*start)})
            for i in range(1, 6):
                await cdp.send("Input.dispatchTouchEvent", {"type": "touchMove", **point(start[0] + 5 * i, start[1] + 2.4 * i)})
            await cdp.send("Input.dispatchTouchEvent", {"type": "touchEnd", "touchPoints": []})
        else:
            await page.mouse.move(*start)
            await page.mouse.down()
            await page.mouse.move(*goal, steps=5)
            await page.mouse.up()
        await page.get_by_text("This place is saved.").wait_for()
        end = await middle(light)
        assert abs(end[0] - goal[0]) < 3 and abs(end[1] - goal[1]) < 3
        # Far away: it stays in its room.
        await page.mouse.move(*end)
        await page.mouse.down()
        await page.mouse.move(end[0] - 30, end[1] - 700, steps=8)
        await page.mouse.up()
        await page.wait_for_timeout(500)
        async with server.socket("admin") as ws:
            x, y = (await ws.call("home_3d_dashboard/house"))["lights"]["living"]["light.bed_light"]
        assert 0 < x < 6.5 and -8 < y < -3.2
        # Undo goes back one step, also after a reload it is remembered.
        await page.get_by_role("button", name="Undo").click()
        await page.wait_for_timeout(500)
        again = await middle(light)
        assert abs(again[0] - end[0]) < 2 and abs(again[1] - end[1]) < 2
        await page.keyboard.press("Escape")
        await light.focus()
        await page.keyboard.press("ArrowRight")
        await page.wait_for_timeout(500)
        assert await middle(light) != again
        await page.get_by_role("button", name="Automatic place").click()
        await page.get_by_text("The dashboard chose this place.").wait_for()
        await page.get_by_role("button", name="Done").click()
        await page.locator(".movebar > *").first.wait_for(state="detached")
        await page.locator(".label[data-id=kitchen]").wait_for()

    run(test)


ACCESS = {
    "role": "own", "pages": ["house", "rooms"], "rooms": {"living": 2, "bedroom": 1, "garage": 2},
    "types": {"light": 2, "climate": 1, "cover": 2}, "devices": {"light.kitchen_lights": 0, "light.ceiling_lights": 1},
}


@pytest.fixture
def give(server, loop):
    """Restrict the test user, and give full access back after the test."""

    async def save(access):
        async with server.socket("admin") as ws:
            people = (await ws.call("home_3d_dashboard/staff"))["people"]
            user = next(p["id"] for p in people if p["name"] == "Test User")
            await ws.call("home_3d_dashboard/staff_save", user=user, access=access)

    async def start(access):
        await save(access)
        await server.login()

    yield save, lambda access: loop.run_until_complete(start(access))
    loop.run_until_complete(save(None))


def test_restricted_person_only_gets_what_is_open(run, state, give):
    save, start = give
    start(ACCESS)

    async def test(page):
        await page.locator(".side h2", has_text="Living room").wait_for()
        assert [t.strip() for t in await page.locator("nav button").all_inner_texts()] == ["House", "Rooms"]
        for text in ("Choose devices", "Import a house", "Staff"):
            assert await page.get_by_text(text).count() == 0
        # Control one lamp, only see the other, and know nothing of the third.
        before = []
        await state("light.bed_light", lambda s: before.append(s["state"]) or True)
        await page.get_by_role("switch", name="Bed Light").click()
        await state("light.bed_light", lambda s: s["state"] != before[0])
        assert await page.locator(".side", has_text="Ceiling Lights").count() == 1
        assert await page.get_by_role("switch", name="Ceiling Lights").count() == 0
        assert await page.get_by_text("Kitchen").count() == 0
        assert await page.get_by_text("Lights in 3D").count() == 0
        # A closed room has no name, and cannot be chosen.
        await page.get_by_role("button", name="Ground floor").click()
        await page.locator(".label[data-id=garage]").wait_for()
        await page.wait_for_timeout(1200)
        assert await page.locator(".labels .label").all_inner_texts() == ["Living room", "Garage"]
        # Only the lights that are open. The one to view does not switch.
        assert {await b.get_attribute("data-id") for b in await page.locator(".light").all()} == {"light.bed_light", "light.ceiling_lights"}
        assert await page.locator(".light[data-id='light.ceiling_lights']").get_attribute("aria-pressed") is None
        await state("light.ceiling_lights", lambda s: before.append(s["state"]) or True)
        await page.locator(".light[data-id='light.ceiling_lights']").click()
        await page.wait_for_timeout(500)
        await state("light.ceiling_lights", lambda s: s["state"] == before[1])
        await page.locator("nav button", has_text="Rooms").click()
        assert await page.locator(".card.room").count() == 3
        # The admin takes a room away: the open screen follows by itself.
        await save(ACCESS | {"rooms": {"living": 1}})
        await page.locator(".card.room").nth(1).wait_for(state="detached", timeout=20000)
        await page.locator(".card.room", has_text="Living room").wait_for()

    run(test, "user")


def test_restricted_person_opens_the_address_without_a_page(run, give):
    """Like the phone app does. The start page is the dashboard, and only that is in the menu."""
    give[1](ACCESS | {"pages": ["rooms"]})

    async def test(page):
        await page.set_viewport_size({"width": 390, "height": 844})
        await page.goto(page.url.split("/home-3d")[0])
        await page.locator(".card.room", has_text="Living room").click()
        await page.get_by_role("switch", name="Bed Light").wait_for()
        assert await page.locator("canvas").count() == 0
        await page.get_by_role("button", name="Back").click()
        await page.locator(".card.room", has_text="Bedroom").wait_for()
        await page.get_by_role("button", name="Open the Home Assistant menu").click()
        await page.get_by_text("3D dashboard").first.wait_for()
        for text in ("Overview", "Map", "Logbook", "History"):
            assert await page.get_by_text(text, exact=True).count() == 0

    run(test, "user")


def test_staff_page(run, server, give):
    async def test(page):
        await page.locator("nav button", has_text="Staff").click()
        await page.locator(".person", has_text="Test Admin").click()
        await page.get_by_text("Always full access").wait_for()
        await page.locator(".person", has_text="Test User").click()
        await page.get_by_role("button", name="Child", exact=True).click()
        await page.get_by_text("is logged out once").wait_for()
        lights = page.locator(".line", has=page.locator("[data-value='type light']"))
        assert await lights.locator(".levels.part").count() == 0
        await lights.locator(".fold").click()
        await page.get_by_role("group", name="Bed Light").get_by_role("button", name="No access").click()
        await lights.locator(".levels.part").wait_for()  # blue: not all the same
        await page.get_by_role("button", name="Save", exact=True).click()
        await page.get_by_role("button", name="View as Test User").wait_for()
        await page.locator(".savebar").wait_for(state="detached")
        async with server.socket("admin") as ws:
            person = next(p for p in (await ws.call("home_3d_dashboard/staff"))["people"] if p["name"] == "Test User")
        assert person["access"]["devices"] == {"light.bed_light": 0}
        # Look as this person.
        await page.get_by_role("button", name="View as Test User").click()
        await page.get_by_text("You see the dashboard as Test User").wait_for()
        await page.locator(".side", has_text="Ceiling Lights").wait_for()
        assert await page.get_by_text("Bed Light").count() == 0
        assert await page.locator("nav button", has_text="Staff").count() == 0
        await page.locator(".note").get_by_role("button", name="Stop").click()
        await page.get_by_role("button", name="Undo").click()
        await page.get_by_text("This person can use everything").wait_for()

    run(test)


def test_staff_page_on_a_phone(run):
    async def test(page):
        await page.set_viewport_size({"width": 390, "height": 844})
        await page.locator("nav button", has_text="Staff").click()
        await page.locator(".person", has_text="Test User").click()
        await page.get_by_role("button", name="Guest", exact=True).click()
        await page.locator(".savebar").wait_for()
        assert await page.evaluate("""() => {
          const find = root => { for (const e of root.querySelectorAll('*')) { if (e.localName === 'home-3d-dashboard-panel') return e; const f = e.shadowRoot && find(e.shadowRoot); if (f) return f; } };
          const main = find(document).shadowRoot.querySelector('main'); return main.scrollWidth <= main.clientWidth;
        }""")
        await page.get_by_role("button", name="Cancel").click()
        await page.get_by_role("button", name="Back").click()
        await page.locator(".person", has_text="Test Admin").wait_for()

    run(test)


def test_energy_page(run):
    async def test(page):
        await page.locator("nav button", has_text="Energy").click()
        await page.locator(".big", has_text="1.5 kW").wait_for()
        await page.get_by_text("€0.25 per kWh").wait_for()
        await page.get_by_text("€0.38 per hour").wait_for()  # 1.5 kW for a quarter of a euro
        assert await page.locator(".bars button").count() == 48
        await page.locator(".bars button").nth(3).click()
        await page.locator(".tag", has_text="€0.200").wait_for()
        await page.locator(".use-line", has_text="Boiler").get_by_text("1.2 kW").wait_for()
        for text in ("Solar panels", "Battery", "Sent back", "Water"):  # not set up, so not there
            assert await page.locator(".energy-grid").get_by_text(text, exact=True).count() == 0
        # The admin chooses what to see of the charger.
        await page.get_by_role("button", name="Choose sensors").click()
        await page.get_by_role("searchbox").fill("wi-fi")
        await page.wait_for_timeout(11000)  # new numbers do not close it
        await page.get_by_role("checkbox", name="Test charger wi-fi").check()
        await page.get_by_role("button", name="Save").click()
        await page.locator(".charger .row", has_text="80 %").wait_for()
        await page.get_by_role("button", name="Choose sensors").click()
        await page.get_by_role("button", name="Back to standard").click()
        await page.locator(".charger .row", has_text="80 %").wait_for(state="detached")

    run(test)


def test_usage_colours_in_the_house(run):
    async def test(page):
        await page.get_by_role("button", name="Usage", exact=True).click()
        await page.locator(".labels .label", has_text="Kitchen 1.28 kW").wait_for()
        await page.locator(".labels .label", has_text="Bedroom").wait_for(state="detached")
        assert await page.locator(".lights .light").count() == 0
        await page.get_by_role("button", name="Usage", exact=True).click()
        await page.locator(".lights .light").first.wait_for()
        assert await page.locator(".labels .label", has_text="kW").count() == 0

    run(test)


def test_energy_page_of_a_restricted_person(run, give):
    give[1](ACCESS | {"pages": ["energy"]})

    async def test(page):
        await page.locator(".big", has_text="1.5 kW").wait_for()
        assert [t.strip() for t in await page.locator("nav button").all_inner_texts()] == ["Energy"]
        await page.locator(".use-line", has_text="Cooker").wait_for()  # its room is open
        for text in ("Boiler", "Choose sensors"):
            assert await page.get_by_text(text).count() == 0

    run(test, "user")


def test_after_an_update_no_old_files_are_used(loop, tmp_path):
    """A browser kept some files of the old version, and mixed them with the new ones."""
    server = Server(tmp_path)

    async def test():
        await server.start()
        files = list((tmp_path / "custom_components" / "home_3d_dashboard" / "frontend").glob("*.js"))
        for file in files:
            os.utime(file, (1_600_000_000, 1_600_000_000))  # a browser keeps an old file longer
        await server.add_dashboard()
        async with playwright.async_playwright() as pw:
            browser = await pw.chromium.launch(args=ARGS)
            context = await browser.new_context()
            tokens = {**server.tokens["admin"], "hassUrl": server.url, "clientId": f"{server.url}/", "expires": int(time.time() * 1000) + 1_800_000}
            await context.add_init_script(f"localStorage.setItem('hassTokens', {json.dumps(json.dumps(tokens))})")

            async def works():
                page = await context.new_page()
                await page.goto(f"{server.url}/home-3d-dashboard")
                await page.locator(".side h2").wait_for()
                await page.locator(".labels .label").first.wait_for()
                await page.close()

            await works()
            server.stop()
            for file in files:  # the update: two files need each other's new version
                file.write_text(file.read_text().replace("roomLook", "roomLookNew").replace("blockHasFloor", "blockHasFloorNew"))
                os.utime(file, (1_600_000_100, 1_600_000_100))
            manifest = tmp_path / "custom_components" / "home_3d_dashboard" / "manifest.json"
            manifest.write_text(manifest.read_text().replace('"version": "', '"version": "9'))
            await server.again()
            await works()
            await browser.close()

    try:
        loop.run_until_complete(asyncio.wait_for(test(), 200))
    finally:
        if server.process.poll() is None:
            server.stop()


TOUR = """() => { const find = root => { for (const e of root.querySelectorAll('*')) { if (e.localName === 'home-3d-dashboard-panel') return e; const f = e.shadowRoot && find(e.shadowRoot); if (f) return f; } };
  const { tour, waiting } = find(document).view3d; return { x: tour.x, y: tour.y, yaw: tour.yaw, room: tour.room, busy: Boolean(waiting) }; }"""


async def still(page):
    """Wait until you stand still."""
    for _ in range(150):
        await page.wait_for_timeout(200)
        now = await page.evaluate(TOUR)
        if not now["busy"]:
            return now
    raise AssertionError("still walking")


def test_walk_through_the_house(run, state):
    async def test(page):
        await page.locator(".labels .label").first.wait_for()
        await page.get_by_role("button", name="Walk", exact=True).click()
        await page.locator(".tour .chip").first.wait_for()
        here = await still(page)
        assert here["room"] == "living"
        # The devices of the room are next to it, and a light in the room can be tapped.
        await page.locator(".side h2", has_text="Living room").wait_for()
        light = page.locator(".light:visible").first
        entity = await light.get_attribute("data-id")
        before = []
        await state(entity, lambda s: before.append(s["state"]) or True)
        await light.click()
        await state(entity, lambda s: s["state"] != before[0])
        # Walk through the hall to the study.
        await page.locator(".tour .chip", has_text="Study").click()
        await page.locator(".side h2", has_text="Hall").wait_for()
        await page.locator(".side h2", has_text="Study").wait_for()
        there = await still(page)
        assert there["room"] == "study"
        assert await page.locator(".tour .chip[aria-pressed=true]").all_inner_texts() == ["Study"]
        # Look around, the keys, and a tap on the floor.
        x, y = await middle(page.locator("canvas"))
        await page.mouse.move(x, y)
        await page.mouse.down()
        await page.mouse.move(x + 200, y, steps=5)
        await page.mouse.up()
        around = await still(page)
        assert around["yaw"] > there["yaw"] + 0.5
        assert (around["x"], around["y"]) == (there["x"], there["y"])
        await page.locator("canvas").focus()
        await page.keyboard.down("ArrowLeft")
        await page.wait_for_timeout(400)
        await page.keyboard.up("ArrowLeft")
        assert (await still(page))["yaw"] > around["yaw"]
        old = await still(page)
        await page.mouse.click(x, y + 130)
        new = await still(page)
        assert (new["x"], new["y"]) != (old["x"], old["y"])
        assert new["room"] == "study"
        # Another floor, and back to the view from above.
        await page.locator(".tour .chip", has_text="Bathroom").click()
        assert (await still(page))["room"] == "bathroom"
        await page.get_by_role("button", name="Back to the overview").click()
        await page.locator(".labels .label", has_text="Bathroom").wait_for()
        assert await page.locator(".tour .chip:visible").count() == 0

    run(test)


def test_walk_only_in_open_rooms(run, give):
    give[1](ACCESS)

    async def test(page):
        await page.set_viewport_size({"width": 390, "height": 844})
        await page.locator(".labels .label").first.wait_for()
        await page.get_by_role("button", name="Walk", exact=True).click()
        await page.locator(".tour .chip").first.wait_for()
        assert await page.locator(".tour .chip").all_inner_texts() == ["Living room", "Garage", "Bedroom"]
        here = await still(page)
        # Walk ahead for a long time: the doors to closed rooms stop you.
        await page.locator("canvas").focus()
        for key in ("ArrowUp", "ArrowLeft", "ArrowUp"):
            await page.keyboard.down(key)
            await page.wait_for_timeout(2500)
            await page.keyboard.up(key)
        there = await still(page)
        assert there["room"] == here["room"] == "living"
        assert 0 < there["x"] < 6.5 and -8 < there["y"] < -3.2
        assert await page.get_by_text("Kitchen").count() == 0

    run(test, "user")


FULL = "Boolean(document.fullscreenElement)"
STAGE = """() => { const find = root => { for (const e of root.querySelectorAll('*')) { if (e.localName === 'home-3d-dashboard-panel') return e; const f = e.shadowRoot && find(e.shadowRoot); if (f) return f; } }; return find(document).getBoundingClientRect().width; }"""


@pytest.mark.parametrize("who", ["admin", "user"])
def test_full_screen(run, give, who):
    if who == "user":
        give[1](ACCESS)

    async def test(page):
        await page.locator(".side h2").wait_for()
        before = await page.evaluate(STAGE)
        assert before < 1280  # the menu of Home Assistant is next to it
        await page.get_by_role("button", name="Full screen", exact=True).click()
        await page.get_by_role("button", name="Leave full screen").wait_for()
        await page.wait_for_function(FULL)
        await page.wait_for_timeout(600)
        assert await page.evaluate(STAGE) == await page.evaluate("innerWidth")
        # A new start remembers it. The browser fills the screen after the first tap.
        await page.reload()
        await page.get_by_role("button", name="Leave full screen").wait_for()
        await page.wait_for_timeout(600)
        assert await page.evaluate(STAGE) == await page.evaluate("innerWidth")
        await page.locator("nav button", has_text="Rooms").click()
        await page.wait_for_function(FULL)
        # The Escape key of the browser, and our own button, both end everything.
        await page.evaluate("document.exitFullscreen()")
        await page.get_by_role("button", name="Full screen", exact=True).click()
        await page.wait_for_function(FULL)
        await page.get_by_role("button", name="Leave full screen").click()
        await page.wait_for_function(f"!{FULL}")
        await page.wait_for_timeout(600)
        assert await page.evaluate(STAGE) == before
        await page.reload()
        await page.get_by_role("button", name="Full screen", exact=True).wait_for()

    run(test, who)


def test_full_screen_without_help_of_the_browser(run):
    """Such as on an iPhone. Then only the menu of Home Assistant is hidden, and it comes back on another page."""

    async def test(page):
        await page.add_init_script("Object.defineProperty(document, 'fullscreenEnabled', { get: () => false })")
        await page.reload()
        await page.get_by_role("button", name="Full screen", exact=True).click()
        await page.wait_for_timeout(600)
        assert await page.evaluate(STAGE) == 1280
        await page.evaluate("history.pushState(null, '', '/profile/general'); dispatchEvent(new CustomEvent('location-changed', { detail: { replace: false } }))")
        await page.get_by_text("3D dashboard", exact=False).first.wait_for()  # the menu is back

    run(test)


def test_camera_picture_and_missing_photo(run, own_house):
    own_house.write_text(json.dumps({
        "version": 1,
        "ground": {"image": "ground.png", "center": [0, 0], "size": [40, 40]},
        "floors": [{"id": "ground", "name": "Ground floor", "elevation": 0}],
        "rooms": [{"id": "one", "name": "One", "floor": "ground", "points": [[0, 0], [4, 0], [4, 4], [0, 4]]}],
        "cameras": [{"id": "yard", "name": "Yard", "entity": "camera.demo_camera", "x": 4, "y": 0, "direction": 45}, {"id": "gone", "name": "Gone", "entity": "camera.gone", "x": 0, "y": 4}],
    }))

    async def test(page):
        await page.get_by_text("The photo of the ground was not found").wait_for()
        await page.get_by_role("button", name="Camera Yard").click()
        await page.wait_for_function("""() => {
          const find = root => { for (const e of root.querySelectorAll('*')) { if (e.localName === 'home-3d-dashboard-panel') return e; const f = e.shadowRoot && find(e.shadowRoot); if (f) return f; } };
          return find(document).shadowRoot.querySelector('.picture img')?.naturalWidth > 0;
        }""")
        await page.wait_for_timeout(1000)
        await page.get_by_role("button", name="Camera Gone").click()
        await page.get_by_text("Home Assistant has no camera.gone").wait_for()

    run(test)


def test_text_from_the_house_file_is_never_code(run, own_house):
    bad = "<img src=x onerror=document.title='broken'>"
    own_house.write_text(json.dumps({
        "version": 1, "credit": bad,
        "floors": [{"id": "ground", "name": bad, "elevation": 0}],
        "rooms": [{"id": "one", "name": bad, "area": bad, "floor": "ground", "points": [[0, 0], [4, 0], [4, 4]]}],
    }))

    async def test(page):
        await page.locator(".side h2", has_text=bad).wait_for()
        assert await page.locator("home-3d-dashboard-panel img").count() == 0
        assert await page.title() != "broken"

    run(test)


def test_choose_devices(run):
    async def test(page):
        await page.get_by_role("button", name="Choose devices").click()
        await page.get_by_role("checkbox", name="Bed Light").uncheck()
        await page.get_by_role("searchbox").fill("orchard")
        await page.get_by_role("checkbox", name="Orchard").check()
        await page.get_by_role("button", name="Save").click()
        await page.locator(".side .card", has_text="Orchard").wait_for()
        assert await page.get_by_role("switch", name="Bed Light").count() == 0
        await page.reload()
        await page.locator(".side .card", has_text="Orchard").wait_for()
        await page.get_by_role("button", name="Choose devices").click()
        await page.get_by_role("button", name="Back to standard").click()
        await page.get_by_role("switch", name="Bed Light").wait_for()
        assert await page.locator(".side .card", has_text="Orchard").count() == 0

    run(test)


def test_the_house_is_loaded_once(run):
    """It was loaded twice at the start. A tap in between was lost."""

    async def test(page):
        asked = []
        page.on("websocket", lambda ws: ws.on("framesent", lambda data: asked.append(data) if "home_3d_dashboard/house" in str(data) else None))
        await page.reload()
        await page.locator(".side h2").wait_for()
        await page.wait_for_timeout(1000)
        assert len(asked) == 1

    run(test)


def test_import_a_house(run, own_house, tmp_path):
    house = {
        "version": 1,
        "floors": [{"id": "ground", "name": "Ground floor", "elevation": 0}],
        "rooms": [{"id": "one", "name": "Imported room", "floor": "ground", "points": [[0, 0], [4, 0], [4, 4]]}],
    }
    good, bad = tmp_path / "house.zip", tmp_path / "bad.zip"
    with zipfile.ZipFile(good, "w") as archive:
        archive.writestr("home_3d_dashboard/house.json", json.dumps(house))
    with zipfile.ZipFile(bad, "w") as archive:
        archive.writestr("readme.txt", "x")

    async def test(page):
        chooser = page.locator("input[type=file]")
        await chooser.set_input_files(bad)
        await page.get_by_role("alert").get_by_text("The zip has no house.json.").wait_for()
        await chooser.set_input_files(good)
        await page.locator(".side h2", has_text="Imported room").wait_for()
        assert await page.get_by_role("alert").count() == 0
        await page.get_by_text("Import a house").wait_for()

    run(test)


def test_mistake_in_the_house_file_is_shown(run, own_house):
    own_house.write_text("{")

    async def test(page):
        await page.get_by_text("Your house file has a mistake").wait_for()
        own_house.unlink()
        await page.get_by_role("button", name="Try again").click()
        await page.locator(".side h2", has_text="Living room").wait_for()

    run(test)
