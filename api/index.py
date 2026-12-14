"""Vercel entry point. The real logic is in server.py."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from server import Handler  # noqa: E402


class handler(Handler):
    pass
