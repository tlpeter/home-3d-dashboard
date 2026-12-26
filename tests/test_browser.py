"""The panel in a real browser, inside a real Home Assistant."""

import asyncio
import json
import re
import time
import zipfile

import pytest

from ha_server import Server

playwright = pytest.importorskip("playwright.async_api")
ON_SCREEN = """() => {
  const read = n => n.nodeType === 3 ? n.data.trim() : ["STYLE", "SCRIPT"].includes(n.nodeName) ? "" : [...(n.shadowRoot || n).childNodes].map(read).filter(Boolean).join(" | ");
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
    loop.run_until_complete(server.start())
    loop.run_until_complete(server.add_dashboard())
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
