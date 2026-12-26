"""Makes ha_server.py findable for the tests."""

from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).parent))
