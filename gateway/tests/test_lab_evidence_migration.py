"""Checks for migration 0006 (read-only guard on extracted lab evidence) that need no database.

They protect against the two mistakes that would only show up in production: a broken revision chain, and a
trigger that names a column the table does not have (which would make every UPDATE on the table fail).
"""
import importlib.util
import os
import re
import sys

import pytest

GATEWAY_DIR = os.path.dirname(os.path.dirname(__file__))
sys.path.insert(0, GATEWAY_DIR)

VERSIONS_DIR = os.path.join(GATEWAY_DIR, "migrations", "versions")


def _load_revision():
    path = os.path.join(VERSIONS_DIR, "0008_lab_evidence_immutable.py")
    spec = importlib.util.spec_from_file_location("rev_0008_lab_evidence_immutable", path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _captured_sql(monkeypatch, module, function_name):
    statements = []
    monkeypatch.setattr(module.op, "execute", lambda sql: statements.append(str(sql)))
    getattr(module, function_name)()
    return "\n".join(statements)


def test_revision_chain_has_a_single_head():
    from alembic.config import Config
    from alembic.script import ScriptDirectory

    config = Config(os.path.join(GATEWAY_DIR, "alembic.ini"))
    config.set_main_option("script_location", os.path.join(GATEWAY_DIR, "migrations"))
    script = ScriptDirectory.from_config(config)

    assert len(script.get_heads()) == 1
    assert "0008_lab_evidence_immutable" in {revision.revision for revision in script.walk_revisions()}
    assert script.get_revision("0008_lab_evidence_immutable").down_revision == "0007_daily_briefing_improvements"


def test_every_protected_column_exists_in_the_baseline_table():
    module = _load_revision()
    with open(os.path.join(VERSIONS_DIR, "0001_baseline.py"), encoding="utf-8") as handle:
        baseline = handle.read()
    match = re.search(r"CREATE TABLE IF NOT EXISTS lab_extraction_results \((.*?)\n\s*\);", baseline, re.DOTALL)
    assert match, "lab_extraction_results is no longer created by the baseline migration"
    table_body = match.group(1)

    for column in module.PROTECTED_COLUMNS:
        assert re.search(rf"^\s*{column}\s", table_body, re.MULTILINE), f"{column} is not a column of the table"


def test_review_fields_stay_writable():
    module = _load_revision()
    for column in ("review_status", "model", "prompt_version", "created_at"):
        assert column not in module.PROTECTED_COLUMNS


def test_upgrade_creates_a_before_update_trigger_over_all_evidence(monkeypatch):
    module = _load_revision()
    sql = _captured_sql(monkeypatch, module, "upgrade")

    assert "CREATE OR REPLACE FUNCTION lab_extraction_evidence_is_immutable" in sql
    assert "BEFORE UPDATE ON lab_extraction_results" in sql
    assert "BEFORE DELETE" not in sql  # retry deletes and re-inserts rows
    assert "RAISE EXCEPTION" in sql
    for column in module.PROTECTED_COLUMNS:
        assert f"NEW.{column} IS DISTINCT FROM OLD.{column}" in sql


def test_downgrade_removes_the_trigger_and_function(monkeypatch):
    module = _load_revision()
    sql = _captured_sql(monkeypatch, module, "downgrade")

    assert "DROP TRIGGER IF EXISTS trg_lab_extraction_evidence_immutable" in sql
    assert "DROP FUNCTION IF EXISTS lab_extraction_evidence_is_immutable" in sql


@pytest.mark.parametrize("forbidden", ["%", ":name"])
def test_sql_has_no_characters_that_sqlalchemy_would_treat_as_parameters(monkeypatch, forbidden):
    module = _load_revision()
    sql = _captured_sql(monkeypatch, module, "upgrade")
    assert forbidden not in sql
