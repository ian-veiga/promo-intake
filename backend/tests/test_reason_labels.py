from app.reasons import CATALOGUE
from scripts.export_reason_labels import TARGET, render


def test_every_reason_has_a_label() -> None:
    assert all(d.label for d in CATALOGUE.values())


def test_frontend_labels_are_in_sync() -> None:
    assert TARGET.read_text(encoding="utf-8") == render(), "run: uv run python scripts/export_reason_labels.py"
