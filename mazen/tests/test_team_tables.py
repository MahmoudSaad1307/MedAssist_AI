"""Sharing the team's database: patients and doctors the team knows are copied from its tables (TEAM_SCHEMA)."""

import os

import psycopg
import pytest
from psycopg import sql

from app import db
from app.appointment_automation import offered_specialties
from app.config import settings
from app.doctors import DEMO_DOCTORS, sync_doctors
from app.seed import add_future_slots
from app.team import import_patient
from tests.helpers import tomorrow

TEAM = "team_tables_test"


@pytest.fixture
def team_tables(client, monkeypatch):
    """A team-shaped schema: the clinic's five doctors, one the admin added, one who stopped taking bookings, and a
    patient who signed up on the website. Synthetic data only."""
    database_url = os.environ["DATABASE_URL"]
    with psycopg.connect(database_url, autocommit=True) as conn:
        conn.execute(sql.SQL("DROP SCHEMA IF EXISTS {} CASCADE").format(sql.Identifier(TEAM)))
        conn.execute(sql.SQL("CREATE SCHEMA {}").format(sql.Identifier(TEAM)))
        conn.execute(sql.SQL("SET search_path TO {}").format(sql.Identifier(TEAM)))
        conn.execute(
            """CREATE TABLE specialties (specialty_id TEXT PRIMARY KEY, name_en TEXT NOT NULL);
               CREATE TABLE doctors (doctor_id TEXT PRIMARY KEY, full_name TEXT NOT NULL, full_name_en TEXT,
                                     specialty TEXT NOT NULL, specialty_id TEXT,
                                     is_accepting_bookings BOOLEAN DEFAULT TRUE);
               CREATE TABLE patients (patient_id TEXT PRIMARY KEY, full_name TEXT NOT NULL);
               INSERT INTO specialties VALUES ('spec_internal', 'Internal Medicine'), ('spec_derm', 'Dermatology');
               INSERT INTO patients VALUES ('pat_900', 'Synthetic Signed-up Patient');"""
        )
        rows = [
            (doctor["doctor_id"], doctor["doctor_name_ar"], doctor["doctor_name"], doctor["specialty"], None, True)
            for doctor in DEMO_DOCTORS
        ]
        rows += [
            ("doc_900", "د. منى التجريبية", "Dr. Mona Synthetic", "الجلدية", "spec_derm", True),
            ("doc_901", "د. سامي التجريبي", "Dr. Sami Synthetic", "الباطنة العامة", "spec_internal", False),
        ]
        conn.cursor().executemany("INSERT INTO doctors VALUES (%s, %s, %s, %s, %s, %s)", rows)
    monkeypatch.setattr(settings, "team_schema", TEAM)
    yield
    # Back to this service's own doctors and slots, so the other tests see the clinic as before.
    monkeypatch.setattr(settings, "team_schema", "")
    sync_doctors()
    add_future_slots()
    with psycopg.connect(database_url, autocommit=True) as conn:
        conn.execute(sql.SQL("DROP SCHEMA {} CASCADE").format(sql.Identifier(TEAM)))


def test_a_patient_who_signed_up_on_the_website_is_known(client, team_tables):
    response = client.post("/preferences-get", json={"patient_id": "pat_900"})
    assert response.status_code == 200
    assert db.query_one("SELECT patient_name FROM patients WHERE patient_id = 'pat_900'") == {
        "patient_name": "Synthetic Signed-up Patient"
    }

    unknown = client.post("/preferences-get", json={"patient_id": "pat_999"})
    assert unknown.status_code == 404
    assert unknown.json()["code"] == "PATIENT_NOT_FOUND"


def test_a_doctor_the_admin_added_can_be_booked(client, team_tables):
    sync_doctors()
    add_future_slots()

    added = db.query_one("SELECT * FROM doctors WHERE doctor_id = 'doc_900'")
    assert (added["doctor_name"], added["doctor_name_ar"], added["specialty"], added["accepting_bookings"]) == (
        "Dr. Mona Synthetic", "د. منى التجريبية", "Dermatology", True,
    )
    assert db.query_one("SELECT accepting_bookings FROM doctors WHERE doctor_id = 'doc_901'")["accepting_bookings"] is False
    slots = client.post("/appointments-slots", json={"date_from": tomorrow(), "date_to": tomorrow(), "doctor_id": "doc_900"})
    assert slots.status_code == 200
    assert slots.json()["items"]
    # The clinic's own doctors are still bookable.
    assert db.query_one("SELECT count(*) AS n FROM doctors WHERE accepting_bookings")["n"] == len(DEMO_DOCTORS) + 1


def test_a_doctor_the_admin_adds_while_the_service_runs_can_be_booked_at_once(client, team_tables):
    # Added after the last sync: the slots request for this doctor is the first the service hears of them.
    with psycopg.connect(os.environ["DATABASE_URL"], autocommit=True) as conn:
        conn.execute(
            sql.SQL("INSERT INTO {}.doctors VALUES ('doc_902', 'د. ليلى التجريبية', 'Dr. Laila Synthetic', "
                    "'الجلدية', 'spec_derm', true)").format(sql.Identifier(TEAM))
        )
    assert db.query_one("SELECT 1 FROM doctors WHERE doctor_id = 'doc_902'") is None
    slots = client.post("/appointments-slots", json={"date_from": tomorrow(), "date_to": tomorrow(), "doctor_id": "doc_902"})
    assert slots.status_code == 200
    assert slots.json()["items"]


def test_without_team_schema_nothing_is_read_from_the_team(client, team_tables, monkeypatch):
    monkeypatch.setattr(settings, "team_schema", "")
    assert import_patient("pat_900") is False


def test_the_booking_ai_also_hears_of_specialties_only_team_doctors_have():
    doctors = [{"specialty": "Dermatology"}, {"specialty": "Cardiology"}, {"specialty": "Internal Medicine"}]
    assert offered_specialties(doctors) == ["Internal Medicine", "Cardiology", "Dermatology"]


def test_team_sql_error_raises_503_instead_of_masking_as_patient_not_found(monkeypatch):
    from app import team
    from app.errors import AppError

    monkeypatch.setattr(settings, "team_schema", "public")
    monkeypatch.setattr(db, "query_one", lambda *_a, **_kw: (_ for _ in ()).throw(psycopg.OperationalError("boom")))
    with pytest.raises(AppError) as exc:
        import_patient("pat_900")
    assert exc.value.status == 503
    assert exc.value.code == "INTERNAL_ERROR"


def test_gateway_fallback_imports_patient_without_team_schema(monkeypatch):
    import httpx
    from app import gateway, team
    from app.errors import AppError

    saved: list[tuple[str, str]] = []
    monkeypatch.setattr(settings, "team_schema", "")
    monkeypatch.setattr(settings, "gateway_url", "http://gateway")
    monkeypatch.setattr(team, "_upsert_local_patient", lambda pid, name: saved.append((pid, name)))

    def handler(request: httpx.Request) -> httpx.Response:
        if request.url.path == "/internal-svc/patients/pat_new":
            return httpx.Response(200, json={"patient_id": "pat_new", "full_name": "Mazen"})
        if request.url.path == "/internal-svc/patients/pat_missing":
            return httpx.Response(404, json={"code": "PATIENT_NOT_FOUND", "error": "Patient not found"})
        return httpx.Response(500, json={"code": "INTERNAL_ERROR", "error": "boom"})

    monkeypatch.setattr(gateway, "http", httpx.Client(transport=httpx.MockTransport(handler), base_url="http://gateway"))

    assert import_patient("pat_new") is True
    assert saved == [("pat_new", "Mazen")]
    assert import_patient("pat_missing") is False

    with pytest.raises(AppError) as exc:
        import_patient("pat_err")
    assert exc.value.status == 503

    def down(_request: httpx.Request) -> httpx.Response:
        raise httpx.ConnectError("unreachable")

    monkeypatch.setattr(gateway, "http", httpx.Client(transport=httpx.MockTransport(down), base_url="http://gateway"))
    with pytest.raises(AppError) as exc2:
        import_patient("pat_new")
    assert exc2.value.status == 503
