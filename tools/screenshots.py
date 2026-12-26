"""Makes screenshots of the panel in a test Home Assistant, on tablet and phone size.

Usage: python tools/screenshots.py [folder]
"""

import asyncio
import json
from pathlib import Path
import sys
import tempfile
import time

from playwright.async_api import async_playwright

sys.path.insert(0, str(Path(__file__).parent.parent / "tests"))
from ha_server import Server  # noqa: E402

SIZES = {"tablet": (1280, 800), "phone": (390, 844)}


async def main() -> None:
    out = Path(sys.argv[1] if len(sys.argv) > 1 else "screenshots")
    out.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory() as folder:
        server = Server(Path(folder))
        await server.start()
        try:
            await server.add_dashboard()
            async with async_playwright() as pw:
                browser = await pw.chromium.launch(args=["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader"])
                for size, (width, height) in SIZES.items():
                    await one(browser, server, out, size, width, height)
                await browser.close()
        finally:
            server.stop()


async def one(browser, server, out, size, width, height) -> None:
    page = await browser.new_page(viewport={"width": width, "height": height}, has_touch=size == "phone")
    page.on("pageerror", lambda e: print(size, "ERROR", e.name, e.message, e.stack))
    page.on("console", lambda m: m.type in ("error", "warning") and "GPU stall" not in m.text and print(size, m.type, m.text[:300]))
    token = server.tokens["admin"]
    tokens = {**token, "hassUrl": server.url, "clientId": f"{server.url}/", "expires": int(time.time() * 1000) + 1_800_000}
    await page.add_init_script(f"localStorage.setItem('hassTokens', {json.dumps(json.dumps(tokens))})")
    await page.goto(f"{server.url}/home-3d-dashboard")
    await page.locator(".side h2").wait_for(timeout=60000)

    async def shot(name):
        await page.wait_for_timeout(1500)
        await page.screenshot(path=out / f"{size}-{name}.png")

    await page.evaluate("addEventListener('unhandledrejection', e => console.error('rejected', JSON.stringify(e.reason)))")
    await shot("house")
    await page.locator("[data-do=floor][data-id=ground]").click()
    await shot("ground")
    await page.locator("[data-do=toggle]").first.click()
    await shot("ground-toggled")
    await page.locator("[data-do=floor][data-id=first]").click()
    await shot("first")
    await page.locator("[data-do=page][data-id=rooms]").click()
    await shot("rooms")
    await page.close()


asyncio.run(main())
