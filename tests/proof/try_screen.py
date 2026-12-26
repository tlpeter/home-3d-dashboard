"""Does Home Assistant itself still work for a restricted person, and does taking away access work at once?"""

import asyncio
import json
from pathlib import Path
import shutil
import sys
import tempfile
import time

from playwright.async_api import async_playwright

sys.path.insert(0, str(Path(__file__).parent))
sys.path.insert(0, str(Path(__file__).parent.parent))
from ha_server import Server  # noqa: E402
from try_permissions import EXTRA, MAY_CONTROL, MAY_SEE, POLICY, listen  # noqa: E402


async def main():
    out, folder = Path(sys.argv[1]), Path(tempfile.mkdtemp())
    out.mkdir(exist_ok=True)
    server = Server(folder)
    shutil.copytree(Path(__file__).parent / "custom_components", folder / "custom_components")
    server.extra = EXTRA % ("true", folder / "touched")
    await server.start()
    await server.add_dashboard()
    try:
        async with server.socket("admin") as admin:
            user = next(u for u in await admin.call("config/auth/list") if u["name"] == "Test User")
            await admin.call("proof_groups/set", user=user["id"], policy=POLICY)

            async def toggle():
                await admin.call("call_service", domain="light", service="toggle", service_data={"entity_id": MAY_SEE})

            # An open connection, and then the access is taken away.
            async with server.socket("user") as s:
                await s.call("subscribe_entities")
                await listen(s, 0.5)
                await toggle()
                print("sees changes before:", MAY_SEE in json.dumps(await listen(s)))
                await admin.call("proof_groups/set", user=user["id"], policy={"entities": {}})
                await toggle()
                print("OLD connection still sees changes after taking away:", MAY_SEE in json.dumps(await listen(s)))
                print("OLD connection get_states after:", len(await s.call("get_states")))
                try:
                    await s.call("call_service", domain="light", service="toggle", service_data={"entity_id": MAY_CONTROL})
                    print("OLD connection can still control: YES")
                except Exception as err:
                    print("OLD connection can still control: no,", err.args)
            await admin.call("proof_groups/set", user=user["id"], policy=POLICY)

            errors = set()
            async with server.socket("user") as s:
                await s.call("frontend/set_user_data", key="core", value={"default_panel": "home-3d-dashboard"})
            async with async_playwright() as pw:
                browser = await pw.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
                for name, path in (("start", "/"), ("dashboard", "/home-3d-dashboard"), ("profile", "/profile"), ("settings", "/config"), ("history", "/history")):
                    page = await browser.new_page(viewport={"width": 1100, "height": 700})
                    page.on("pageerror", lambda e, n=name: errors.add(f"{n} {str(e)[:150]}"))
                    tokens = {**server.tokens["user"], "hassUrl": server.url, "clientId": f"{server.url}/", "expires": int(time.time() * 1000) + 1_800_000}
                    await page.add_init_script("addEventListener('unhandledrejection', e => console.log('REJ ' + JSON.stringify(e.reason)))")
                    page.on("console", lambda m, n=name: m.text.startswith("REJ") and errors.add(f"{n} {m.text[:160]}"))
                    await page.add_init_script(f"localStorage.setItem('hassTokens', {json.dumps(json.dumps(tokens))})")
                    await page.goto(server.url + path)
                    await page.wait_for_timeout(5000)
                    print(name, "->", page.url.replace(server.url, ""))
                    await page.screenshot(path=out / f"{name}.png")
                    await page.close()
                await browser.close()
            print("errors:", sorted(errors))
            print("refused while using the screens:", await admin.call("proof_groups/refused"))
    finally:
        server.stop()


asyncio.run(main())
