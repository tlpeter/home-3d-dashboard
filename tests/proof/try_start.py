"""Is there a moment during a start when the gate is not there yet?"""

import asyncio
from pathlib import Path
import shutil
import sys
import tempfile
import time

import aiohttp

sys.path.insert(0, str(Path(__file__).parent))
sys.path.insert(0, str(Path(__file__).parent.parent))
from ha_server import Server  # noqa: E402
from try_permissions import EXTRA, POLICY  # noqa: E402


async def main():
    folder = Path(tempfile.mkdtemp())
    server = Server(folder)
    shutil.copytree(Path(__file__).parent / "custom_components", folder / "custom_components")
    server.extra = EXTRA % ("true", folder / "touched")
    await server.start()
    try:
        async with server.socket("admin") as admin:
            user = next(u for u in await admin.call("config/auth/list") if u["name"] == "Test User")
            await admin.call("proof_groups/set", user=user["id"], policy=POLICY)
        await asyncio.sleep(2)
        server.stop()
        server._run()
        begin, seen = time.time(), []
        async with aiohttp.ClientSession(headers=server.header("user")) as http:
            while time.time() - begin < 25:
                for path in ("/api/config", "/api/logbook", "/api/camera_proxy/camera.demo_camera"):
                    try:
                        async with http.get(server.url + path, timeout=aiohttp.ClientTimeout(1)) as answer:
                            seen.append((path, answer.status, time.time() - begin))
                    except (aiohttp.ClientError, TimeoutError):
                        pass
                await asyncio.sleep(0.02)
        for path in dict.fromkeys(p for p, _, _ in seen):
            rows = [(s, t) for p, s, t in seen if p == path]
            line = []
            for status, moment in rows:
                if not line or line[-1][0] != status:
                    line.append([status, round(moment, 2)])
            print(path, "status and the second it began:", line)
            await_ok = any(s in (200, 403) for s, _ in rows)
            print("  works again for this person:", await_ok)
        async with aiohttp.ClientSession(headers=server.header("user")) as http, http.get(server.url + "/api/states") as answer:
            print("allowed lamps after the start:", len(await answer.json()))
        server.stop()
        # And when our code is gone?
        text = (folder / "configuration.yaml").read_text().replace("proof_groups:\n  gate: true\n", "")
        (folder / "configuration.yaml").write_text(text)
        await server.again()
        async with aiohttp.ClientSession(headers=server.header("user")) as http:
            for path in ("/api/states", "/api/logbook"):
                async with http.get(server.url + path) as answer:
                    print("without our code:", path, answer.status)
    finally:
        server.stop()


asyncio.run(main())
