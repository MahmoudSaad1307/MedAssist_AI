"""Lets scripts in this folder import the `app` package when run as
`python scripts/<name>.py` from the project root (no install step needed)."""
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
