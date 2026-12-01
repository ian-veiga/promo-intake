"""Write frontend/lib/reason-labels.json from app/reasons.py (the single source of truth).

Run from backend/: uv run python scripts/export_reason_labels.py
tests/test_reason_labels.py fails if the JSON is out of date.
"""

import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.reasons import labels  # noqa: E402

TARGET = Path(__file__).resolve().parents[2] / "frontend" / "lib" / "reason-labels.json"


def render() -> str:
    return json.dumps(labels(), ensure_ascii=False, indent=2) + "\n"


if __name__ == "__main__":
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    TARGET.write_text(render(), encoding="utf-8", newline="\n")
    print(f"wrote {TARGET}")
