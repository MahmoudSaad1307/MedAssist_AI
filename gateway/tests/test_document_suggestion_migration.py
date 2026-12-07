"""Checks for migration 0007 (stored category suggestion) that need no database."""
import importlib.util
import os
import sys

import pytest

GATEWAY_DIR = os.path.dirname(os.path.dirname(__file__))
sys.path.insert(0, GATEWAY_DIR)
os.environ.setdefault("MEDASSIST_STORAGE_MODE", "memory")
os.environ.setdefault("MEDASSIST_AI_MODE", "local")

from services.medical_records import repository  # noqa: E402
from services.medical_records.classification import CATEGORIES  # noqa: E402

COLUMNS = ("suggested_category", "suggestion_source", "suggestion_confidence")


def _load_revision():
    path = os.path.join(GATEWAY_DIR, "migrations", "versions", "0007_document_category_suggestion.py")
    spec = importlib.util.spec_from_file_location("rev_0007_document_category_suggestion", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _captured_sql(monkeypatch, function_name):
    module = _load_revision()
    statements = []
    monkeypatch.setattr(module.op, "execute", lambda sql: statements.append(str(sql)))
    getattr(module, function_name)()
    return "\n".join(statements)


def test_revision_follows_0006_and_the_chain_has_one_head():
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    module = _load_revision()
    assert module.down_revision == "0006_lab_evidence_immutable"

    config = Config(os.path.join(GATEWAY_DIR, "alembic.ini"))
    config.set_main_option("script_location", os.path.join(GATEWAY_DIR, "migrations"))
    script = ScriptDirectory.from_config(config)
    assert len(script.get_heads()) == 1
    assert "0007_document_category_suggestion" in {revision.revision for revision in script.walk_revisions()}


def test_upgrade_adds_nullable_columns_with_the_allowed_values(monkeypatch):
    sql = _captured_sql(monkeypatch, "upgrade")
    assert "ALTER TABLE medical_documents" in sql
    for column in COLUMNS:
        assert f"ADD COLUMN IF NOT EXISTS {column}" in sql
    for category in CATEGORIES:  # the database accepts exactly the categories the classifier can return
        assert f"'{category}'" in sql
    assert "'rule', 'ai'" in sql
    assert "NOT NULL" not in sql  # a document has no suggestion until it has been processed


def test_downgrade_drops_the_columns(monkeypatch):
    sql = _captured_sql(monkeypatch, "downgrade")
    for column in COLUMNS:
        assert f"DROP COLUMN IF EXISTS {column}" in sql


def test_the_repository_may_write_exactly_these_columns():
    assert set(COLUMNS) <= repository._UPDATABLE_DOCUMENT_COLUMNS


@pytest.mark.parametrize("forbidden", ["%", ":name"])
def test_sql_has_no_characters_that_sqlalchemy_would_treat_as_parameters(monkeypatch, forbidden):
    assert forbidden not in _captured_sql(monkeypatch, "upgrade")
