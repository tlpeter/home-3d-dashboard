"""Starts a real, empty Home Assistant with demo devices, for the tests only."""

from __future__ import annotations

import asyncio
import json
from pathlib import Path
import shutil
import socket
import subprocess
import sys

import aiohttp

ROOT = Path(__file__).parent.parent
AREAS = {
    "living_room": ["light.bed_light", "light.ceiling_lights", "light.kitchen_lights", "cover.living_room_window", "climate.heatpump", "sensor.outside_temperature", "sensor.outside_humidity"],
    "bedroom": ["light.office_rgbw_lights", "climate.hvac", "cover.hall_window"],
    "kitchen": ["switch.decorative_lights", "switch.ac"],
    "garage": ["cover.garage_door"],
    "garden": ["valve.back_garden"],
    "study": ["fan.living_room_fan", "light.entrance_color_white_lights"],
}


class Server:
    """One Home Assistant, with an admin and a normal user."""

    def __init__(self, folder: Path) -> None:
        self.folder = folder
        self.tokens: dict[str, dict] = {}
        self.extra = ""  # more lines for configuration.yaml
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            self.port = sock.getsockname()[1]
        self.url = f"http://127.0.0.1:{self.port}"

    async def start(self) -> None:
        (self.folder / "configuration.yaml").write_text(
            f"http:\n  server_host: 127.0.0.1\n  server_port: {self.port}\ndemo:\nfrontend:\nconfig:\nsearch:\n{self.extra}"
        )
        shutil.copytree(ROOT / "custom_components", self.folder / "custom_components", dirs_exist_ok=True)
        self._run()
        try:
            await self._prepare()
        except BaseException:
            self.stop()
            print((self.folder / "output.txt").read_text()[:20000])  # the first error is what matters
            raise

    def _run(self) -> None:
        self.log = open(self.folder / "output.txt", "a")  # noqa: ASYNC230, SIM115
        self.process = subprocess.Popen(  # noqa: ASYNC220
            [sys.executable, "-m", "homeassistant", "--config", str(self.folder)], stdout=self.log, stderr=self.log, cwd=self.folder
        )

    async def again(self) -> None:
        """Start once more with the same folder, and log in again."""
        self._run()
        async with aiohttp.ClientSession() as http:
            for _ in range(120):
                try:
                    async with http.get(f"{self.url}/api/config", headers=self.header("admin")) as answer:
                        if answer.status == 200 and (await answer.json())["state"] == "RUNNING":
                            return
                except aiohttp.ClientError:
                    pass
                await asyncio.sleep(1)
        raise RuntimeError("Home Assistant does not start again")

    def stop(self) -> None:
        self.process.terminate()
        try:
            self.process.wait(30)
        except subprocess.TimeoutExpired:
            self.process.kill()
        self.log.close()

    async def _prepare(self) -> None:
        async with aiohttp.ClientSession() as http:
            for _ in range(300):
                if self.process.poll() is not None:
                    raise RuntimeError("Home Assistant stopped")
                try:
                    async with http.get(f"{self.url}/api/onboarding") as answer:
                        if answer.status == 200:
                            break
                except aiohttp.ClientError:
                    pass
                await asyncio.sleep(1)
            client = f"{self.url}/"
            user = {"client_id": client, "name": "Test Admin", "username": "admin", "password": "example-admin", "language": "en"}
            async with http.post(f"{self.url}/api/onboarding/users", json=user) as answer:
                code = (await answer.json())["auth_code"]
            self.tokens["admin"] = await self._token(http, code)
            for step, data in (("core_config", {}), ("analytics", {}), ("integration", {"client_id": client, "redirect_uri": client})):
                async with http.post(f"{self.url}/api/onboarding/{step}", json=data, headers=self.header("admin")) as answer:
                    await answer.read()
            async with self.socket("admin") as ws:
                try:  # keep the test port
                    await ws.call("http/config/promote")
                except CommandError:
                    pass  # not needed on this version
                made = await ws.call("config/auth/create", name="Test User", group_ids=["system-users"], local_only=False)
                await ws.call("config/auth_provider/homeassistant/create", user_id=made["user"]["id"], username="user", password="example-user")
                wanted = {entity for entities in AREAS.values() for entity in entities}
                for _ in range(120):  # the demo devices are added while it starts
                    known = {e["entity_id"]: e["device_id"] for e in await ws.call("config/entity_registry/list")}
                    if wanted <= known.keys():
                        break
                    await asyncio.sleep(1)
                # A new Home Assistant already has a few areas.
                areas = {a["area_id"] for a in await ws.call("config/area_registry/list")}
                for area_id, entities in AREAS.items():
                    if area_id not in areas:
                        await ws.call("config/area_registry/create", name=area_id.replace("_", " ").capitalize())
                    for entity in entities:
                        assert entity in known, f"{entity} is not a demo device any more"
                        if device := known[entity]:
                            await ws.call("config/device_registry/update", device_id=device, area_id=area_id)
                        else:
                            await ws.call("config/entity_registry/update", entity_id=entity, area_id=area_id)
            # The very first start installs packages. Until that is done Home Assistant shows no page.
            for _ in range(300):
                async with http.get(f"{self.url}/api/config", headers=self.header("admin")) as answer:
                    if (await answer.json())["state"] == "RUNNING":
                        break
                await asyncio.sleep(1)
            else:
                raise RuntimeError("Home Assistant does not finish starting")
        await self.login()

    async def login(self) -> None:
        """Log in as the normal user."""
        client = f"{self.url}/"
        async with aiohttp.ClientSession() as http:
            async with http.post(f"{self.url}/auth/login_flow", json={"client_id": client, "handler": ["homeassistant", None], "redirect_uri": client}) as answer:
                flow = (await answer.json())["flow_id"]
            async with http.post(f"{self.url}/auth/login_flow/{flow}", json={"client_id": client, "username": "user", "password": "example-user"}) as answer:
                self.tokens["user"] = await self._token(http, (await answer.json())["result"])

    async def _token(self, http: aiohttp.ClientSession, code: str) -> dict:
        data = {"grant_type": "authorization_code", "code": code, "client_id": f"{self.url}/"}
        async with http.post(f"{self.url}/auth/token", data=data) as answer:
            return await answer.json()

    def header(self, who: str) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.tokens[who]['access_token']}"}

    def socket(self, who: str) -> Socket:
        return Socket(self, who)

    async def add_dashboard(self) -> str:
        """Add the integration the way the screen does. Returns the entry id."""
        async with aiohttp.ClientSession(headers=self.header("admin")) as http:
            url = f"{self.url}/api/config/config_entries/flow"
            async with http.post(url, json={"handler": "home_3d_dashboard"}) as answer:
                flow = await answer.json()
            async with http.post(f"{url}/{flow['flow_id']}", json={}) as answer:
                result = await answer.json()
        assert result["type"] == "create_entry", json.dumps(result)
        return result["result"]["entry_id"]


class CommandError(Exception):
    """Home Assistant refused a command."""


class Socket:
    """A WebSocket connection of one person."""

    def __init__(self, server: Server, who: str) -> None:
        self.server, self.who, self.number = server, who, 0

    async def __aenter__(self) -> Socket:
        self.http = aiohttp.ClientSession()
        self.ws = await self.http.ws_connect(f"{self.server.url.replace('http', 'ws')}/api/websocket", max_msg_size=0)
        await self.ws.receive_json()
        await self.ws.send_json({"type": "auth", "access_token": self.server.tokens[self.who]["access_token"]})
        assert (await self.ws.receive_json())["type"] == "auth_ok"
        return self

    async def __aexit__(self, *_: object) -> None:
        await self.ws.close()
        await self.http.close()

    async def call(self, command: str, **data: object):
        self.number += 1
        await self.ws.send_json({"id": self.number, "type": command, **data})
        while (answer := await self.ws.receive_json())["id"] != self.number:
            pass
        if not answer["success"]:
            raise CommandError(answer["error"]["code"], answer["error"]["message"])
        return answer["result"]
