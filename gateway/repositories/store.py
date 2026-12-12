import copy
from datetime import datetime
import json
import os
import uuid
from typing import Optional, List, Dict, Any
from core.errors import AppError
from core.time import CAIRO_TZ, now_cairo_iso, today_cairo_str
from database import get_active_schema, get_db_cursor


def _format_cairo_hhmm(start_val: Any) -> str:
    if start_val is None:
        return "--:--"
    if isinstance(start_val, datetime):
        dt = start_val if start_val.tzinfo else start_val.replace(tzinfo=CAIRO_TZ)
        return dt.astimezone(CAIRO_TZ).strftime("%H:%M")
    raw = str(start_val).strip()
    if not raw:
        return "--:--"
    try:
        dt = datetime.fromisoformat(raw.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=CAIRO_TZ)
        return dt.astimezone(CAIRO_TZ).strftime("%H:%M")
    except ValueError:
        return raw[:5] if len(raw) >= 5 else raw


def _format_agenda_item(row: Dict[str, Any], doctor_id: str) -> Dict[str, Any]:
    time_str = row.get("time") or _format_cairo_hhmm(row.get("start_at"))
    reason = (row.get("reason") or row.get("reason_text") or "").strip() or "موعد عيادة"
    return {
        "appointment_id": row["appointment_id"],
        "patient_id": row["patient_id"],
        "patient_name": row.get("patient_name") or row["patient_id"],
        "doctor_id": row.get("doctor_id") or doctor_id,
        "time": time_str,
        "reason": reason,
        "status": row.get("status") or "booked",
    }


def _is_today_cairo(appt: Dict[str, Any], today_str: str) -> bool:
    if appt.get("date"):
        return str(appt["date"])[:10] == today_str
    start_val = appt.get("start_at")
    if not start_val:
        return True
    if isinstance(start_val, datetime):
        dt = start_val if start_val.tzinfo else start_val.replace(tzinfo=CAIRO_TZ)
        return dt.astimezone(CAIRO_TZ).strftime("%Y-%m-%d") == today_str
    try:
        dt = datetime.fromisoformat(str(start_val).replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=CAIRO_TZ)
        return dt.astimezone(CAIRO_TZ).strftime("%Y-%m-%d") == today_str
    except ValueError:
        return str(start_val)[:10] == today_str


def _doctor_patient_ids_mem(doctor_id: str) -> set[str]:
    pids: set[str] = set()
    for a in _MEM_STORE["appointments"]:
        if a.get("doctor_id") == doctor_id and a.get("patient_id"):
            pids.add(a["patient_id"])
    for pat_id, visit_list in _MEM_STORE["visits"].items():
        if any(v.get("doctor_id") == doctor_id for v in visit_list):
            pids.add(pat_id)
    return pids


def _doctor_patient_ids_pg(cur: Any, doctor_id: str, use_mazen: bool) -> List[str]:
    appt_table = "mazen.appointments" if use_mazen else "appointments"
    cur.execute(
        f"""
        SELECT DISTINCT patient_id FROM (
            SELECT patient_id FROM {appt_table} WHERE doctor_id = %s
            UNION
            SELECT patient_id FROM visits WHERE doctor_id = %s
            UNION
            SELECT patient_id FROM alerts WHERE doctor_id = %s
        ) AS doc_pats
        WHERE patient_id IS NOT NULL
        """,
        (doctor_id, doctor_id, doctor_id),
    )
    return [r["patient_id"] for r in cur.fetchall() if r.get("patient_id")]


def _count_pending_drafts_pg(cur: Any, doctor_id: str, extra_patient_ids: Optional[List[str]] = None) -> int:
    use_mazen = False
    if get_active_schema() != "sandbox":
        cur.execute("SELECT to_regclass('mazen.appointments') AS appts")
        reg = cur.fetchone() or {}
        use_mazen = bool(reg.get("appts"))
    pids = set(_doctor_patient_ids_pg(cur, doctor_id, use_mazen))
    if extra_patient_ids:
        pids.update(extra_patient_ids)
    if not pids:
        return 0
    cur.execute(
        "SELECT COUNT(*) AS cnt FROM patient_summaries WHERE approval_status = 'draft' AND patient_id = ANY(%s)",
        (list(pids),),
    )
    return int(cur.fetchone()["cnt"])


def _INITIAL_STATE() -> Dict[str, Any]:
    return {
        "patients": {
            "pat_001": {
                "patient_id": "pat_001",
                "full_name": "أحمد محمد التجريبي",
                "date_of_birth": "1980-05-15",
                "gender": "male",
                "phone": "+201001234567",
                "email": "patient1@synthetic.local",
                "language": "ar",
                "address": "القاهرة، مصر",
                "created_at": "2026-11-04T10:00:00+02:00",
                "updated_at": "2026-11-04T10:00:00+02:00",
            },
            "pat_002": {
                "patient_id": "pat_002",
                "full_name": "مريم حسن التجريبية",
                "date_of_birth": "1992-11-22",
                "gender": "female",
                "phone": "+201009876543",
                "email": "patient2@synthetic.local",
                "language": "ar",
                "address": "الجيزة، مصر",
                "created_at": "2026-11-04T10:15:00+02:00",
                "updated_at": "2026-11-04T10:15:00+02:00",
            },
            "pat_003": {
                "patient_id": "pat_003",
                "full_name": "خالد محمود التجريبي",
                "date_of_birth": "1975-03-08",
                "gender": "male",
                "phone": "+201005551234",
                "email": "patient3@synthetic.local",
                "language": "ar",
                "address": "الإسكندرية، مصر",
                "created_at": "2026-11-04T10:30:00+02:00",
                "updated_at": "2026-11-04T10:30:00+02:00",
            },
        },
        "medical_history": {
            "pat_001": [
                {
                    "condition": "السكري من النوع الثاني",
                    "diagnosed_on": "2018-01-01",
                    "status": "managed",
                    "notes": "الحالة مستقرة مع الالتزام بالأدوية الفموية وتعديل نمط الحياة الغذائي.",
                },
                {
                    "condition": "ارتفاع ضغط الدم الأساسي",
                    "diagnosed_on": "2020-06-15",
                    "status": "managed",
                    "notes": "تحت السيطرة العلاجية مع المتابعة الدورية لضغط الدم.",
                },
            ],
            "pat_002": [
                {
                    "condition": "قصور الغدة الدرقية",
                    "diagnosed_on": "2021-03-10",
                    "status": "managed",
                    "notes": "يتطلب متابعة دورية لتحليل وظائف الغدة الدرقية TSH كل ستة أشهر.",
                }
            ],
            "pat_003": [
                {
                    "condition": "الربو الشعبي المزمن",
                    "diagnosed_on": "2015-08-12",
                    "status": "active",
                    "notes": "نوبات موسمية خفيفة تزداد عند التعرض للأتربة أو تغيرات الطقس.",
                }
            ],
        },
        "medications": {
            "pat_001": [
                {
                    "name": "Metformin HCl",
                    "dose": "500 مليجرام",
                    "frequency": "مرتين يومياً",
                    "since": "2018-02-01",
                    "instructions": "يُؤخذ دواء Metformin HCl بجرعة 500 مليجرام مع الوجبات لتقليل اضطرابات المعدة.",
                },
                {
                    "name": "Lisinopril",
                    "dose": "10 مليجرام",
                    "frequency": "مرة واحدة يومياً",
                    "since": "2020-07-01",
                    "instructions": "يُؤخذ دواء Lisinopril بجرعة 10 مليجرام صباحاً كل يوم مع كوب ماء.",
                },
            ],
            "pat_002": [
                {
                    "name": "Levothyroxine Sodium",
                    "dose": "50 ميكروجرام",
                    "frequency": "مرة واحدة يومياً",
                    "since": "2021-04-01",
                    "instructions": "يُؤخذ دواء Levothyroxine Sodium بجرعة 50 ميكروجرام على معدة فارغة قبل الإفطار بـ 30 دقيقة.",
                }
            ],
            "pat_003": [
                {
                    "name": "Salbutamol Inhaler",
                    "dose": "100 ميكروجرام/بخة",
                    "frequency": "عند اللزوم",
                    "since": "2015-09-01",
                    "instructions": "استخدم بخاخ Salbutamol Inhaler بجرعة بخة إلى بختين عند الشعور بضيق حاد في التنفس.",
                }
            ],
        },
        "visits": {
            "pat_001": [
                {
                    "visit_id": "visit_0042",
                    "doctor_id": "doc_003",
                    "visited_at": "2026-11-04T10:00:00+02:00",
                    "reason": "متابعة ربع سنوية للسكري وضغط الدم",
                    "summary_text": "قراءات السكر الصائم مستقرة وضغط الدم 125/80 مم زئبق. يُنصح بالاستمرار على دواء Metformin HCl و Lisinopril بنفس الجرعات.",
                    "approval_status": "approved",
                }
            ],
            "pat_002": [],
            "pat_003": [],
        },
        "summaries": {
            "sum_pat_001_ar": {
                "summary_id": "sum_pat_001_ar",
                "patient_id": "pat_001",
                "language": "ar",
                "summary": "ملخص السجل الطبي المبسط: المريض يعاني من السكري من النوع الثاني وارتفاع ضغط الدم الأساسي، وكلاهما مستقر مع الاستمرار على Metformin HCl و Lisinopril. هذا الملخص للتوضيح فقط ولا يعد تشخيصاً طبياً جديداً.",
                "sections": [
                    {
                        "heading": "الحالات الطبية المسجلة",
                        "text": "السكري من النوع الثاني منذ عام 2018 وارتفاع ضغط الدم الأساسي منذ عام 2020، وكلاهما تحت السيطرة العلاجية.",
                    },
                    {
                        "heading": "الأدوية الحالية",
                        "text": "يُؤخذ دواء Metformin HCl بجرعة 500 مليجرام مرتين يومياً مع الوجبات لتقليل اضطرابات المعدة، ودواء Lisinopril بجرعة 10 مليجرام مرة واحدة صباحاً.",
                    },
                    {
                        "heading": "ملاحظات آخر زيارة",
                        "text": "قراءات السكر الصائم وضغط الدم مستقرة عند 125/80، مع التوصية بالاستمرار على نفس الخطة الدوائية.",
                    },
                ],
                "model": "qwen2.5:7b",
                "prompt_version": "summary_v1",
                "approval_status": "approved",
                "reviewed_by": "doc_003",
                "reviewed_at": "2026-11-04T11:00:00+02:00",
                "created_at": "2026-11-04T10:30:00+02:00",
            },
            "sum_pat_001_en": {
                "summary_id": "sum_pat_001_en",
                "patient_id": "pat_001",
                "language": "en",
                "summary": "ملخص السجل الطبي المبسط: المريض يعاني من السكري من النوع الثاني وارتفاع ضغط الدم الأساسي، مع الاستمرار على Metformin HCl و Lisinopril تحت إشراف الطبيب.",
                "sections": [
                    {
                        "heading": "الحالات الطبية المسجلة",
                        "text": "السكري من النوع الثاني وارتفاع ضغط الدم الأساسي في حالة مستقرة.",
                    },
                    {
                        "heading": "الأدوية الحالية",
                        "text": "دواء Metformin HCl بجرعة 500 مليجرام مرتين يومياً مع الوجبات، ودواء Lisinopril بجرعة 10 مليجرام مرة واحدة صباحاً.",
                    },
                    {
                        "heading": "ملاحظات آخر زيارة",
                        "text": "مستوى السكر الصائم وضغط الدم في نطاق مستقر مع الالتزام بالعلاج.",
                    },
                ],
                "model": "qwen2.5:7b",
                "prompt_version": "summary_v1",
                "approval_status": "approved",
                "reviewed_by": "doc_003",
                "reviewed_at": "2026-11-04T11:00:00+02:00",
                "created_at": "2026-11-04T10:30:00+02:00",
            },
            "sum_pat_002_en": {
                "summary_id": "sum_pat_002_en",
                "patient_id": "pat_002",
                "language": "en",
                "summary": "ملخص السجل الطبي المبسط: المريضة تعاني من قصور الغدة الدرقية وتتناول دواء Levothyroxine Sodium يومياً. هذه المسودة بانتظار مراجعة واعتماد الطبيب.",
                "sections": [
                    {
                        "heading": "الحالات الطبية المسجلة",
                        "text": "قصور الغدة الدرقية منذ مارس 2021 مع متابعة دورية لتحليل TSH.",
                    },
                    {
                        "heading": "الأدوية الحالية",
                        "text": "يُؤخذ دواء Levothyroxine Sodium بجرعة 50 ميكروجرام مرة واحدة يومياً على معدة فارغة قبل الإفطار بـ 30 دقيقة.",
                    },
                ],
                "model": "qwen2.5:7b",
                "prompt_version": "summary_v1",
                "approval_status": "draft",
                "reviewed_by": None,
                "reviewed_at": None,
                "created_at": "2026-11-10T09:15:00+02:00",
            },
            "sum_pat_002_ar": {
                "summary_id": "sum_pat_002_ar",
                "patient_id": "pat_002",
                "language": "ar",
                "summary": "ملخص السجل الطبي المبسط: المريضة تعاني من قصور الغدة الدرقية منذ عام 2021 وتتناول Levothyroxine Sodium يومياً. هذه المسودة بانتظار مراجعة واعتماد الطبيب قبل إتاحتها للمريضة.",
                "sections": [
                    {
                        "heading": "الحالات الطبية المسجلة",
                        "text": "قصور الغدة الدرقية منذ مارس 2021 مع متابعة دورية لتحليل TSH كل 6 أشهر.",
                    },
                    {
                        "heading": "الأدوية الحالية",
                        "text": "يُؤخذ دواء Levothyroxine Sodium بجرعة 50 ميكروجرام مرة واحدة يومياً على معدة فارغة قبل الإفطار بـ 30 دقيقة.",
                    },
                ],
                "model": "qwen2.5:7b",
                "prompt_version": "summary_v1",
                "approval_status": "draft",
                "reviewed_by": None,
                "reviewed_at": None,
                "created_at": "2026-11-10T09:15:00+02:00",
            },
            "sum_pat_003_ar": {
                "summary_id": "sum_pat_003_ar",
                "patient_id": "pat_003",
                "language": "ar",
                "summary": "ملخص السجل الطبي المبسط: المريض يعاني من الربو الشعبي الموسمي ويستخدم Salbutamol Inhaler عند اللزوم. الملخص معتمد من الطبيب المعالج.",
                "sections": [
                    {
                        "heading": "الحالات الطبية المسجلة",
                        "text": "الربو الشعبي المزمن منذ أغسطس 2015 مع نوبات موسمية عند التعرض للغبار.",
                    },
                    {
                        "heading": "الأدوية الحالية",
                        "text": "يُستخدم بخاخ Salbutamol Inhaler بجرعة 100 ميكروجرام، بخة إلى بختين عند الشعور بضيق في التنفس.",
                    },
                ],
                "model": "qwen2.5:7b",
                "prompt_version": "summary_v1",
                "approval_status": "approved",
                "reviewed_by": "doc_003",
                "reviewed_at": "2026-11-05T14:00:00+02:00",
                "created_at": "2026-11-05T13:30:00+02:00",
            },
            "sum_pat_003_en": {
                "summary_id": "sum_pat_003_en",
                "patient_id": "pat_003",
                "language": "en",
                "summary": "ملخص السجل الطبي المبسط: المريض يعاني من الربو الشعبي الموسمي ويستخدم Salbutamol Inhaler عند اللزوم.",
                "sections": [
                    {
                        "heading": "الحالات الطبية المسجلة",
                        "text": "الربو الشعبي المزمن منذ أغسطس 2015 مع نوبات موسمية عند التعرض للغبار.",
                    },
                    {
                        "heading": "الأدوية الحالية",
                        "text": "يُستخدم بخاخ Salbutamol Inhaler بجرعة 100 ميكروجرام، بخة إلى بختين عند الشعور بضيق في التنفس.",
                    },
                ],
                "model": "qwen2.5:7b",
                "prompt_version": "summary_v1",
                "approval_status": "approved",
                "reviewed_by": "doc_003",
                "reviewed_at": "2026-11-05T14:00:00+02:00",
                "created_at": "2026-11-05T13:30:00+02:00",
            },
        },
        "approvals": {},
        "audit_log": [],
        "briefings": {},
        "doctors": {
            "doc_003": {"doctor_id": "doc_003", "full_name": "د. طارق منصور التجريبي", "specialty": "الباطنة العامة"},
            "doc_004": {"doctor_id": "doc_004", "full_name": "د. سارة التجريبية", "specialty": "أمراض القلب"},
            "doc_005": {"doctor_id": "doc_005", "full_name": "د. أحمد حسن التجريبي", "specialty": "الغدد الصماء"},
        },
        "appointments": [
            {
                "appointment_id": "apt_0001",
                "patient_id": "pat_001",
                "patient_name": "أحمد محمد التجريبي",
                "doctor_id": "doc_003",
                "time": "09:00",
                "reason": "متابعة ربع سنوية للسكري وضغط الدم ومراجعة جرعة Metformin HCl",
                "status": "booked",
            },
            {
                "appointment_id": "apt_0002",
                "patient_id": "pat_002",
                "patient_name": "مريم حسن التجريبية",
                "doctor_id": "doc_003",
                "time": "10:30",
                "reason": "مراجعة نتائج تحليل الغدة الدرقية وجرعة Levothyroxine Sodium",
                "status": "booked",
            },
            {
                "appointment_id": "apt_0003",
                "patient_id": "pat_003",
                "patient_name": "خالد محمود التجريبي",
                "doctor_id": "doc_003",
                "time": "13:00",
                "reason": "تقييم حالة الربو الشعبي وجاهزية بخاخ Salbutamol Inhaler",
                "status": "booked",
            },
        ],
    }


_MEM_STORE: Dict[str, Any] = _INITIAL_STATE()


def reset_memory_store() -> None:
    global _MEM_STORE
    _MEM_STORE = _INITIAL_STATE()
    from repositories.clinic_store import reset_clinic_store
    from core.ratelimit import reset_rate_limits
    from routes.internal import reset_internal_flags_store

    reset_clinic_store()
    reset_rate_limits()
    reset_internal_flags_store()


def _use_postgres() -> bool:
    mode = os.getenv("MEDASSIST_STORAGE_MODE", "auto")
    if mode == "memory":
        return False
    if mode == "postgres":
        return True
    return bool(os.getenv("DATABASE_URL"))


class StoreRepository:
    """Unified repository with strict error semantics and zero silent failures."""

    @staticmethod
    def write_audit(
        actor: str,
        action: str,
        workflow_id: str,
        entity_type: Optional[str] = None,
        entity_id: Optional[str] = None,
        model: Optional[str] = None,
        prompt_version: Optional[str] = None,
    ) -> str:
        audit_id = f"aud_{uuid.uuid4().hex[:8]}"
        logged_at = now_cairo_iso()

        if _use_postgres():
            try:
                with get_db_cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO audit_log
                        (audit_id, actor, action, workflow_id, entity_type, entity_id, model, prompt_version, logged_at)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
                        """,
                        (
                            audit_id,
                            actor,
                            action,
                            workflow_id,
                            entity_type,
                            entity_id,
                            model,
                            prompt_version,
                            logged_at,
                        ),
                    )
            except Exception as exc:
                raise AppError(503, "INTERNAL_ERROR", "Database service unavailable for audit logging") from exc
        else:
            _MEM_STORE["audit_log"].append(
                {
                    "audit_id": audit_id,
                    "actor": actor,
                    "action": action,
                    "workflow_id": workflow_id,
                    "entity_type": entity_type,
                    "entity_id": entity_id,
                    "model": model,
                    "prompt_version": prompt_version,
                    "logged_at": logged_at,
                }
            )
        return audit_id

    @staticmethod
    def list_audit_logs(limit: int = 200) -> List[Dict[str, Any]]:
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute(
                    """
                    SELECT audit_id, actor, action, workflow_id, entity_type, entity_id,
                           model, prompt_version, details, logged_at
                    FROM audit_log
                    ORDER BY logged_at DESC
                    LIMIT %s
                    """,
                    (limit,),
                )
                rows = []
                for r in cur.fetchall():
                    item = dict(r)
                    if item.get("logged_at") is not None and hasattr(item["logged_at"], "isoformat"):
                        item["logged_at"] = item["logged_at"].isoformat()
                    rows.append(item)
                return rows
        return list(reversed(_MEM_STORE["audit_log"]))[:limit]

    @staticmethod
    def create_patient(data: Dict[str, Any]) -> Dict[str, Any]:
        now_str = now_cairo_iso()
        if _use_postgres():
            patient_id = f"pat_{uuid.uuid4().hex[:8]}"
        else:
            seq = len(_MEM_STORE["patients"]) + 1
            patient_id = f"pat_{seq:03d}" if f"pat_{seq:03d}" not in _MEM_STORE["patients"] else f"pat_{uuid.uuid4().hex[:6]}"

        record = {
            "patient_id": patient_id,
            "full_name": data["full_name"],
            "date_of_birth": data["date_of_birth"],
            "gender": data["gender"],
            "phone": data.get("phone"),
            "email": data.get("email"),
            "language": data["language"],
            "address": data.get("address"),
            "created_at": now_str,
            "updated_at": now_str,
        }

        if _use_postgres():
            try:
                with get_db_cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO patients
                        (patient_id, full_name, date_of_birth, gender, phone, email, language, address, created_at, updated_at)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                        """,
                        (
                            record["patient_id"],
                            record["full_name"],
                            record["date_of_birth"],
                            record["gender"],
                            record["phone"],
                            record["email"],
                            record["language"],
                            record["address"],
                            record["created_at"],
                            record["updated_at"],
                        ),
                    )
            except Exception as exc:
                print(f"[store] DB error: {exc!r}")
                raise AppError(503, "INTERNAL_ERROR", "Database service unavailable") from exc
        else:
            _MEM_STORE["patients"][patient_id] = copy.deepcopy(record)
            _MEM_STORE["medical_history"][patient_id] = []
            _MEM_STORE["medications"][patient_id] = []
            _MEM_STORE["visits"][patient_id] = []

        return record

    @staticmethod
    def list_patients(search: Optional[str] = None, limit: int = 50) -> Dict[str, Any]:
        if _use_postgres():
            try:
                with get_db_cursor() as cur:
                    if search:
                        cur.execute(
                            """
                            SELECT patient_id, full_name, TO_CHAR(date_of_birth, 'YYYY-MM-DD') AS date_of_birth,
                                   gender, phone, email, language, address, created_at, updated_at
                            FROM patients WHERE full_name ILIKE %s OR patient_id ILIKE %s
                            ORDER BY created_at DESC LIMIT %s
                            """,
                            (f"%{search}%", f"%{search}%", limit),
                        )
                    else:
                        cur.execute(
                            """
                            SELECT patient_id, full_name, TO_CHAR(date_of_birth, 'YYYY-MM-DD') AS date_of_birth,
                                   gender, phone, email, language, address, created_at, updated_at
                            FROM patients ORDER BY created_at DESC LIMIT %s
                            """,
                            (limit,),
                        )
                    rows = [dict(r) for r in cur.fetchall()]
                    return {"items": rows, "total": len(rows)}
            except Exception as exc:
                print(f"[store] DB error: {exc!r}")
                raise AppError(503, "INTERNAL_ERROR", "Database service unavailable") from exc

        items = list(_MEM_STORE["patients"].values())
        if search:
            q = search.strip().lower()
            items = [
                p
                for p in items
                if q in p["full_name"].lower() or q in p["patient_id"].lower()
            ]
        items.sort(key=lambda x: x["created_at"], reverse=True)
        sliced = [copy.deepcopy(p) for p in items[:limit]]
        return {"items": sliced, "total": len(sliced)}

    @staticmethod
    def get_patient(patient_id: str) -> Dict[str, Any]:
        if _use_postgres():
            try:
                with get_db_cursor() as cur:
                    cur.execute(
                        """
                        SELECT patient_id, full_name, TO_CHAR(date_of_birth, 'YYYY-MM-DD') AS date_of_birth,
                               gender, phone, email, language, address, created_at, updated_at
                        FROM patients WHERE patient_id = %s
                        """,
                        (patient_id,),
                    )
                    pat = cur.fetchone()
                    if not pat:
                        raise AppError(404, "PATIENT_NOT_FOUND", f"Patient '{patient_id}' not found")
                    res = dict(pat)
                    cur.execute(
                        "SELECT id, condition, TO_CHAR(diagnosed_on, 'YYYY-MM-DD') AS diagnosed_on, status, notes FROM medical_history WHERE patient_id = %s ORDER BY id DESC",
                        (patient_id,),
                    )
                    res["medical_history"] = [dict(r) for r in cur.fetchall()]
                    cur.execute(
                        "SELECT id, name, dose, frequency, TO_CHAR(since, 'YYYY-MM-DD') AS since, instructions FROM medications WHERE patient_id = %s ORDER BY id DESC",
                        (patient_id,),
                    )
                    res["medications"] = [dict(r) for r in cur.fetchall()]
                    cur.execute(
                        "SELECT visit_id, doctor_id, visited_at, reason, summary_text, approval_status FROM visits WHERE patient_id = %s ORDER BY visited_at DESC",
                        (patient_id,),
                    )
                    visits_out = []
                    for vr in cur.fetchall():
                        v = dict(vr)
                        if hasattr(v.get("visited_at"), "isoformat"):
                            v["visited_at"] = v["visited_at"].isoformat()
                        visits_out.append(v)
                    res["visits"] = visits_out
                    return res
            except AppError:
                raise
            except Exception as exc:
                print(f"[store] DB error: {exc!r}")
                raise AppError(503, "INTERNAL_ERROR", "Database service unavailable") from exc

        pat = _MEM_STORE["patients"].get(patient_id)
        if not pat:
            raise AppError(404, "PATIENT_NOT_FOUND", f"Patient '{patient_id}' not found")

        result = copy.deepcopy(pat)
        hist_list = copy.deepcopy(_MEM_STORE["medical_history"].get(patient_id, []))
        for idx, item in enumerate(hist_list, start=1):
            item.setdefault("id", idx)
        med_list = copy.deepcopy(_MEM_STORE["medications"].get(patient_id, []))
        for idx, item in enumerate(med_list, start=1):
            item.setdefault("id", idx)
        result["medical_history"] = hist_list
        result["medications"] = med_list
        result["visits"] = copy.deepcopy(_MEM_STORE["visits"].get(patient_id, []))
        return result

    @staticmethod
    def _ensure_mem_ids(items: List[Dict[str, Any]]) -> int:
        next_id = 1
        for idx, item in enumerate(items, start=1):
            item.setdefault("id", idx)
            next_id = max(next_id, int(item["id"]) + 1)
        return next_id

    @staticmethod
    def add_medical_history(patient_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
        record: Dict[str, Any] = {
            "condition": data["condition"],
            "diagnosed_on": data.get("diagnosed_on") or None,
            "status": data.get("status") or "active",
            "notes": data.get("notes") or None,
        }
        if _use_postgres():
            try:
                with get_db_cursor() as cur:
                    cur.execute("SELECT 1 FROM patients WHERE patient_id = %s", (patient_id,))
                    if not cur.fetchone():
                        raise AppError(404, "PATIENT_NOT_FOUND", f"Patient '{patient_id}' not found")
                    cur.execute(
                        """
                        INSERT INTO medical_history (patient_id, condition, diagnosed_on, status, notes)
                        VALUES (%s, %s, %s, %s, %s)
                        RETURNING id
                        """,
                        (patient_id, record["condition"], record["diagnosed_on"], record["status"], record["notes"]),
                    )
                    record["id"] = cur.fetchone()["id"]
                return record
            except AppError:
                raise
            except Exception as exc:
                raise AppError(503, "INTERNAL_ERROR", "Database service unavailable") from exc

        if patient_id not in _MEM_STORE["patients"]:
            raise AppError(404, "PATIENT_NOT_FOUND", f"Patient '{patient_id}' not found")
        items = _MEM_STORE["medical_history"].setdefault(patient_id, [])
        record["id"] = StoreRepository._ensure_mem_ids(items)
        items.insert(0, copy.deepcopy(record))
        return record

    @staticmethod
    def update_medical_history(patient_id: str, history_id: int, data: Dict[str, Any]) -> Dict[str, Any]:
        record: Dict[str, Any] = {
            "id": history_id,
            "condition": data["condition"],
            "diagnosed_on": data.get("diagnosed_on") or None,
            "status": data.get("status") or "active",
            "notes": data.get("notes") or None,
        }
        if _use_postgres():
            try:
                with get_db_cursor() as cur:
                    cur.execute(
                        """
                        UPDATE medical_history
                           SET condition = %s, diagnosed_on = %s, status = %s, notes = %s
                         WHERE id = %s AND patient_id = %s
                        RETURNING id, condition, TO_CHAR(diagnosed_on, 'YYYY-MM-DD') AS diagnosed_on, status, notes
                        """,
                        (record["condition"], record["diagnosed_on"], record["status"], record["notes"], history_id, patient_id),
                    )
                    row = cur.fetchone()
                    if not row:
                        raise AppError(404, "ENTITY_NOT_FOUND", f"Medical history entry '{history_id}' not found")
                    return dict(row)
            except AppError:
                raise
            except Exception as exc:
                raise AppError(503, "INTERNAL_ERROR", "Database service unavailable") from exc

        if patient_id not in _MEM_STORE["patients"]:
            raise AppError(404, "PATIENT_NOT_FOUND", f"Patient '{patient_id}' not found")
        items = _MEM_STORE["medical_history"].setdefault(patient_id, [])
        StoreRepository._ensure_mem_ids(items)
        for idx, item in enumerate(items):
            if item.get("id") == history_id:
                items[idx] = copy.deepcopy(record)
                return record
        raise AppError(404, "ENTITY_NOT_FOUND", f"Medical history entry '{history_id}' not found")

    @staticmethod
    def delete_medical_history(patient_id: str, history_id: int) -> None:
        if _use_postgres():
            try:
                with get_db_cursor() as cur:
                    cur.execute(
                        "DELETE FROM medical_history WHERE id = %s AND patient_id = %s",
                        (history_id, patient_id),
                    )
                    if cur.rowcount == 0:
                        raise AppError(404, "ENTITY_NOT_FOUND", f"Medical history entry '{history_id}' not found")
                return
            except AppError:
                raise
            except Exception as exc:
                raise AppError(503, "INTERNAL_ERROR", "Database service unavailable") from exc

        if patient_id not in _MEM_STORE["patients"]:
            raise AppError(404, "PATIENT_NOT_FOUND", f"Patient '{patient_id}' not found")
        items = _MEM_STORE["medical_history"].setdefault(patient_id, [])
        StoreRepository._ensure_mem_ids(items)
        before = len(items)
        _MEM_STORE["medical_history"][patient_id] = [i for i in items if i.get("id") != history_id]
        if len(_MEM_STORE["medical_history"][patient_id]) == before:
            raise AppError(404, "ENTITY_NOT_FOUND", f"Medical history entry '{history_id}' not found")

    @staticmethod
    def add_medication(patient_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
        record: Dict[str, Any] = {
            "name": data["name"],
            "dose": data["dose"],
            "frequency": data["frequency"],
            "since": data.get("since") or None,
            "instructions": data.get("instructions") or None,
        }
        if _use_postgres():
            try:
                with get_db_cursor() as cur:
                    cur.execute("SELECT 1 FROM patients WHERE patient_id = %s", (patient_id,))
                    if not cur.fetchone():
                        raise AppError(404, "PATIENT_NOT_FOUND", f"Patient '{patient_id}' not found")
                    cur.execute(
                        """
                        INSERT INTO medications (patient_id, name, dose, frequency, since, instructions)
                        VALUES (%s, %s, %s, %s, %s, %s)
                        RETURNING id
                        """,
                        (
                            patient_id,
                            record["name"],
                            record["dose"],
                            record["frequency"],
                            record["since"],
                            record["instructions"],
                        ),
                    )
                    record["id"] = cur.fetchone()["id"]
                return record
            except AppError:
                raise
            except Exception as exc:
                raise AppError(503, "INTERNAL_ERROR", "Database service unavailable") from exc

        if patient_id not in _MEM_STORE["patients"]:
            raise AppError(404, "PATIENT_NOT_FOUND", f"Patient '{patient_id}' not found")
        items = _MEM_STORE["medications"].setdefault(patient_id, [])
        record["id"] = StoreRepository._ensure_mem_ids(items)
        items.insert(0, copy.deepcopy(record))
        return record

    @staticmethod
    def update_medication(patient_id: str, medication_id: int, data: Dict[str, Any]) -> Dict[str, Any]:
        record: Dict[str, Any] = {
            "id": medication_id,
            "name": data["name"],
            "dose": data["dose"],
            "frequency": data["frequency"],
            "since": data.get("since") or None,
            "instructions": data.get("instructions") or None,
        }
        if _use_postgres():
            try:
                with get_db_cursor() as cur:
                    cur.execute(
                        """
                        UPDATE medications
                           SET name = %s, dose = %s, frequency = %s, since = %s, instructions = %s
                         WHERE id = %s AND patient_id = %s
                        RETURNING id, name, dose, frequency, TO_CHAR(since, 'YYYY-MM-DD') AS since, instructions
                        """,
                        (
                            record["name"],
                            record["dose"],
                            record["frequency"],
                            record["since"],
                            record["instructions"],
                            medication_id,
                            patient_id,
                        ),
                    )
                    row = cur.fetchone()
                    if not row:
                        raise AppError(404, "ENTITY_NOT_FOUND", f"Medication '{medication_id}' not found")
                    return dict(row)
            except AppError:
                raise
            except Exception as exc:
                raise AppError(503, "INTERNAL_ERROR", "Database service unavailable") from exc

        if patient_id not in _MEM_STORE["patients"]:
            raise AppError(404, "PATIENT_NOT_FOUND", f"Patient '{patient_id}' not found")
        items = _MEM_STORE["medications"].setdefault(patient_id, [])
        StoreRepository._ensure_mem_ids(items)
        for idx, item in enumerate(items):
            if item.get("id") == medication_id:
                items[idx] = copy.deepcopy(record)
                return record
        raise AppError(404, "ENTITY_NOT_FOUND", f"Medication '{medication_id}' not found")

    @staticmethod
    def delete_medication(patient_id: str, medication_id: int) -> None:
        if _use_postgres():
            try:
                with get_db_cursor() as cur:
                    cur.execute(
                        "DELETE FROM medications WHERE id = %s AND patient_id = %s",
                        (medication_id, patient_id),
                    )
                    if cur.rowcount == 0:
                        raise AppError(404, "ENTITY_NOT_FOUND", f"Medication '{medication_id}' not found")
                return
            except AppError:
                raise
            except Exception as exc:
                raise AppError(503, "INTERNAL_ERROR", "Database service unavailable") from exc

        if patient_id not in _MEM_STORE["patients"]:
            raise AppError(404, "PATIENT_NOT_FOUND", f"Patient '{patient_id}' not found")
        items = _MEM_STORE["medications"].setdefault(patient_id, [])
        StoreRepository._ensure_mem_ids(items)
        before = len(items)
        _MEM_STORE["medications"][patient_id] = [i for i in items if i.get("id") != medication_id]
        if len(_MEM_STORE["medications"][patient_id]) == before:
            raise AppError(404, "ENTITY_NOT_FOUND", f"Medication '{medication_id}' not found")

    @staticmethod
    def add_visit(patient_id: str, doctor_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
        now_str = now_cairo_iso()
        visit_id = f"vis_{uuid.uuid4().hex[:8]}"
        record = {
            "visit_id": visit_id,
            "doctor_id": doctor_id,
            "visited_at": now_str,
            "reason": data["reason"],
            "summary_text": data.get("summary_text") or None,
            "approval_status": "approved",
        }
        if _use_postgres():
            try:
                with get_db_cursor() as cur:
                    cur.execute("SELECT 1 FROM patients WHERE patient_id = %s", (patient_id,))
                    if not cur.fetchone():
                        raise AppError(404, "PATIENT_NOT_FOUND", f"Patient '{patient_id}' not found")
                    cur.execute("SELECT 1 FROM doctors WHERE doctor_id = %s", (doctor_id,))
                    if not cur.fetchone():
                        raise AppError(404, "DOCTOR_NOT_FOUND", f"Doctor '{doctor_id}' not found")
                    cur.execute(
                        """
                        INSERT INTO visits
                        (visit_id, patient_id, doctor_id, visited_at, reason, summary_text, approval_status, approved_by, approved_at)
                        VALUES (%s, %s, %s, %s, %s, %s, 'approved', %s, %s)
                        """,
                        (
                            visit_id,
                            patient_id,
                            doctor_id,
                            now_str,
                            record["reason"],
                            record["summary_text"],
                            doctor_id,
                            now_str,
                        ),
                    )
                return record
            except AppError:
                raise
            except Exception as exc:
                raise AppError(503, "INTERNAL_ERROR", "Database service unavailable") from exc

        if patient_id not in _MEM_STORE["patients"]:
            raise AppError(404, "PATIENT_NOT_FOUND", f"Patient '{patient_id}' not found")
        if doctor_id not in _MEM_STORE["doctors"]:
            raise AppError(404, "DOCTOR_NOT_FOUND", f"Doctor '{doctor_id}' not found")
        _MEM_STORE["visits"].setdefault(patient_id, []).insert(0, copy.deepcopy(record))
        return record

    @staticmethod
    def update_visit(patient_id: str, visit_id: str, data: Dict[str, Any]) -> Dict[str, Any]:
        reason = data["reason"]
        summary_text = data.get("summary_text") or None
        if _use_postgres():
            try:
                with get_db_cursor() as cur:
                    cur.execute(
                        """
                        UPDATE visits
                           SET reason = %s, summary_text = %s
                         WHERE visit_id = %s AND patient_id = %s
                        RETURNING visit_id, doctor_id, visited_at, reason, summary_text, approval_status
                        """,
                        (reason, summary_text, visit_id, patient_id),
                    )
                    row = cur.fetchone()
                    if not row:
                        raise AppError(404, "ENTITY_NOT_FOUND", f"Visit '{visit_id}' not found")
                    out = dict(row)
                    if hasattr(out.get("visited_at"), "isoformat"):
                        out["visited_at"] = out["visited_at"].isoformat()
                    return out
            except AppError:
                raise
            except Exception as exc:
                raise AppError(503, "INTERNAL_ERROR", "Database service unavailable") from exc

        if patient_id not in _MEM_STORE["patients"]:
            raise AppError(404, "PATIENT_NOT_FOUND", f"Patient '{patient_id}' not found")
        for item in _MEM_STORE["visits"].setdefault(patient_id, []):
            if item.get("visit_id") == visit_id:
                item["reason"] = reason
                item["summary_text"] = summary_text
                return copy.deepcopy(item)
        raise AppError(404, "ENTITY_NOT_FOUND", f"Visit '{visit_id}' not found")

    @staticmethod
    def delete_visit(patient_id: str, visit_id: str) -> None:
        if _use_postgres():
            try:
                with get_db_cursor() as cur:
                    cur.execute(
                        "DELETE FROM visits WHERE visit_id = %s AND patient_id = %s",
                        (visit_id, patient_id),
                    )
                    if cur.rowcount == 0:
                        raise AppError(404, "ENTITY_NOT_FOUND", f"Visit '{visit_id}' not found")
                return
            except AppError:
                raise
            except Exception as exc:
                raise AppError(503, "INTERNAL_ERROR", "Database service unavailable") from exc

        if patient_id not in _MEM_STORE["patients"]:
            raise AppError(404, "PATIENT_NOT_FOUND", f"Patient '{patient_id}' not found")
        visits = _MEM_STORE["visits"].setdefault(patient_id, [])
        before = len(visits)
        _MEM_STORE["visits"][patient_id] = [v for v in visits if v.get("visit_id") != visit_id]
        if len(_MEM_STORE["visits"][patient_id]) == before:
            raise AppError(404, "ENTITY_NOT_FOUND", f"Visit '{visit_id}' not found")

    @staticmethod
    def get_clinical_context(patient_id: str) -> Dict[str, List[Dict[str, Any]]]:
        """Fetch de-identified validated labs and symptom reports for P3 summarization."""
        observations: List[Dict[str, Any]] = []
        symptoms: List[Dict[str, Any]] = []
        try:
            from repositories.clinic_store import ClinicRepository

            observations = ClinicRepository.list_observations(patient_id)
        except Exception:
            observations = []

        if _use_postgres():
            try:
                with get_db_cursor() as cur:
                    cur.execute(
                        """
                        SELECT analysis_id, raw_text, result, review_status, created_at
                        FROM ai_analysis
                        WHERE patient_id = %s
                          AND kind = 'symptom_report'
                          AND review_status <> 'rejected'
                        ORDER BY created_at DESC
                        LIMIT 5
                        """,
                        (patient_id,),
                    )
                    for row in cur.fetchall():
                        item = dict(row)
                        if hasattr(item.get("created_at"), "isoformat"):
                            item["created_at"] = item["created_at"].isoformat()
                        symptoms.append(item)
            except Exception:
                symptoms = []

        return {"observations": observations, "symptoms": symptoms}

    @staticmethod
    def save_patient_summary(
        patient_id: str,
        language: str,
        summary_text: str,
        sections: List[Dict[str, str]],
        model: str,
        prompt_version: str,
    ) -> Dict[str, Any]:
        summary_id = f"sum_{patient_id}_{language}_{uuid.uuid4().hex[:6]}"
        now_str = now_cairo_iso()
        record = {
            "summary_id": summary_id,
            "patient_id": patient_id,
            "language": language,
            "summary": summary_text,
            "sections": sections,
            "model": model,
            "prompt_version": prompt_version,
            "approval_status": "draft",
            "reviewed_by": None,
            "reviewed_at": None,
            "created_at": now_str,
        }

        if _use_postgres():
            try:
                with get_db_cursor() as cur:
                    cur.execute(
                        """
                        INSERT INTO patient_summaries
                        (summary_id, patient_id, language, summary, sections, model, prompt_version, approval_status, created_at)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, 'draft', %s)
                        """,
                        (
                            summary_id,
                            patient_id,
                            language,
                            summary_text,
                            json.dumps(sections),
                            model,
                            prompt_version,
                            now_str,
                        ),
                    )
            except Exception as exc:
                print(f"[store] DB error: {exc!r}")
                raise AppError(503, "INTERNAL_ERROR", "Database service unavailable") from exc
        else:
            _MEM_STORE["summaries"][summary_id] = copy.deepcopy(record)

        return record

    @staticmethod
    def get_latest_summary(patient_id: str, language: str) -> Optional[Dict[str, Any]]:
        if _use_postgres():
            try:
                with get_db_cursor() as cur:
                    cur.execute(
                        """
                        SELECT summary_id, patient_id, language, summary, sections, model, prompt_version,
                               approval_status, reviewed_by, reviewed_at, created_at
                        FROM patient_summaries
                        WHERE patient_id = %s AND language = %s
                        ORDER BY created_at DESC LIMIT 1
                        """,
                        (patient_id, language),
                    )
                    row = cur.fetchone()
                    return dict(row) if row else None
            except Exception as exc:
                print(f"[store] DB error: {exc!r}")
                raise AppError(503, "INTERNAL_ERROR", "Database service unavailable") from exc

        candidates = [
            s
            for s in _MEM_STORE["summaries"].values()
            if s["patient_id"] == patient_id and s["language"] == language
        ]
        if not candidates:
            return None
        candidates.sort(key=lambda x: x["created_at"], reverse=True)
        return copy.deepcopy(candidates[0])

    @staticmethod
    def get_review_status(entity_type: str, entity_id: str) -> Optional[str]:
        """This item's recorded decision ('approved' or 'rejected'), or None when it has none."""
        if _use_postgres():
            try:
                with get_db_cursor() as cur:
                    cur.execute(
                        "SELECT review_status FROM approvals WHERE entity_type = %s AND entity_id = %s",
                        (entity_type, entity_id),
                    )
                    row = cur.fetchone()
                    return row["review_status"] if row else None
            except Exception as exc:
                raise AppError(503, "INTERNAL_ERROR", "Database service unavailable") from exc
        record = _MEM_STORE["approvals"].get(f"{entity_type}:{entity_id}")
        return record["review_status"] if record else None

    @staticmethod
    def remove_approval(entity_type: str, entity_id: str) -> None:
        """Remove this item's recorded decision (the audit log keeps every decision)."""
        if _use_postgres():
            try:
                with get_db_cursor() as cur:
                    cur.execute(
                        "DELETE FROM approvals WHERE entity_type = %s AND entity_id = %s",
                        (entity_type, entity_id),
                    )
                return
            except Exception as exc:
                raise AppError(503, "INTERNAL_ERROR", "Database service unavailable") from exc
        _MEM_STORE["approvals"].pop(f"{entity_type}:{entity_id}", None)

    @staticmethod
    def record_approval(
        entity_type: str,
        entity_id: str,
        decision: str,
        reviewer_id: str,
        edited_fields: Optional[Dict[str, Any]] = None,
        reason: Optional[str] = None,
    ) -> Dict[str, Any]:
        review_status = "approved" if decision in ("approve", "edit") else "rejected"
        now_str = now_cairo_iso()
        key = f"{entity_type}:{entity_id}"

        if _use_postgres():
            try:
                with get_db_cursor() as cur:
                    cur.execute(
                        "SELECT approval_id FROM approvals WHERE entity_type = %s AND entity_id = %s",
                        (entity_type, entity_id),
                    )
                    if cur.fetchone():
                        raise AppError(409, "ALREADY_REVIEWED", f"{entity_type} '{entity_id}' has already been reviewed")

                    cur.execute(
                        """
                        INSERT INTO approvals
                        (approval_id, entity_type, entity_id, review_status, reviewer_id, reason, edited_fields, reviewed_at)
                        VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                        """,
                        (
                            f"app_{uuid.uuid4().hex[:8]}",
                            entity_type,
                            entity_id,
                            review_status,
                            reviewer_id,
                            reason,
                            json.dumps(edited_fields) if edited_fields else None,
                            now_str,
                        ),
                    )
                    if entity_type == "education_content":
                        cur.execute(
                            "SELECT review_status FROM education_content WHERE content_id = %s FOR UPDATE",
                            (entity_id,),
                        )
                        edu_row = cur.fetchone()
                        if not edu_row:
                            raise AppError(404, "ENTITY_NOT_FOUND", f"education_content '{entity_id}' not found")
                        if edu_row["review_status"] != "pending":
                            raise AppError(409, "ALREADY_REVIEWED", f"education_content '{entity_id}' has already been reviewed")
                        if review_status == "approved":
                            cur.execute(
                                "SELECT 1 FROM education_sources WHERE content_id = %s LIMIT 1",
                                (entity_id,),
                            )
                            if not cur.fetchone():
                                raise AppError(400, "INVALID_INPUT", "Educational content must cite at least one source before approval")
                        ef = edited_fields or {}
                        cur.execute(
                            """
                            UPDATE education_content
                               SET title = COALESCE(%s, title),
                                   text = COALESCE(%s, text),
                                   caption = COALESCE(%s, caption),
                                   image_alt_text = COALESCE(%s, image_alt_text),
                                   audio_transcript = COALESCE(%s, audio_transcript),
                                   review_status = %s,
                                   reviewed_by = %s,
                                   reviewed_at = %s,
                                   review_reason = %s
                             WHERE content_id = %s
                            """,
                            (
                                ef.get("title"),
                                ef.get("text"),
                                ef.get("caption"),
                                ef.get("alt_text"),
                                ef.get("audio_transcript"),
                                review_status,
                                reviewer_id,
                                now_str,
                                reason if review_status == "rejected" else None,
                                entity_id,
                            ),
                        )
                    elif entity_type == "patient_summary":
                        cur.execute(
                            "SELECT approval_status FROM patient_summaries WHERE summary_id = %s FOR UPDATE",
                            (entity_id,),
                        )
                        sum_row = cur.fetchone()
                        if not sum_row:
                            raise AppError(404, "ENTITY_NOT_FOUND", f"Summary '{entity_id}' not found")
                        if sum_row["approval_status"] != "draft":
                            raise AppError(409, "ALREADY_REVIEWED", f"Summary '{entity_id}' has already been reviewed")
                        ef = edited_fields or {}
                        new_summary = ef.get("summary") if isinstance(ef.get("summary"), str) else None
                        new_sections = (
                            json.dumps(ef["sections"], ensure_ascii=False)
                            if isinstance(ef.get("sections"), list)
                            else None
                        )
                        cur.execute(
                            """
                            UPDATE patient_summaries
                               SET summary = COALESCE(%s, summary),
                                   sections = COALESCE(%s::jsonb, sections),
                                   approval_status = %s,
                                   reviewed_by = %s,
                                   reviewed_at = %s,
                                   reject_reason = %s
                             WHERE summary_id = %s
                            """,
                            (
                                new_summary,
                                new_sections,
                                review_status,
                                reviewer_id,
                                now_str,
                                reason if review_status == "rejected" else None,
                                entity_id,
                            ),
                        )
            except AppError:
                raise
            except Exception as exc:
                pgcode = getattr(exc, "pgcode", None)
                if pgcode == "23503":
                    raise AppError(404, "ENTITY_NOT_FOUND", str(exc).splitlines()[0]) from exc
                if pgcode == "23505":
                    raise AppError(409, "ALREADY_REVIEWED", f"{entity_type} '{entity_id}' has already been reviewed") from exc
                if pgcode == "23514":
                    raise AppError(400, "INVALID_INPUT", str(exc).splitlines()[0]) from exc
                raise AppError(503, "INTERNAL_ERROR", "Database service unavailable") from exc
        else:
            if key in _MEM_STORE["approvals"]:
                raise AppError(409, "ALREADY_REVIEWED", f"{entity_type} '{entity_id}' has already been reviewed")

            if entity_type == "education_content":
                from services import knowledge_service as ks

                with ks._MEM_LOCK:
                    edu_map = ks._KNOWLEDGE_MEM_STORE.get("education", {})
                    target = edu_map.get(entity_id)
                    if not target:
                        raise AppError(404, "ENTITY_NOT_FOUND", f"education_content '{entity_id}' not found")
                    if target["review_status"] != "pending":
                        raise AppError(409, "ALREADY_REVIEWED", f"education_content '{entity_id}' has already been reviewed")
                    if review_status == "approved":
                        has_src = any(s.get("content_id") == entity_id for s in ks._KNOWLEDGE_MEM_STORE.get("education_sources", []))
                        if not has_src:
                            raise AppError(400, "INVALID_INPUT", "Educational content must cite at least one source before approval")
                    if edited_fields:
                        if "title" in edited_fields:
                            target["title"] = edited_fields["title"]
                        if "text" in edited_fields:
                            target["text"] = edited_fields["text"]
                        if "caption" in edited_fields:
                            target["caption"] = edited_fields["caption"]
                        if "alt_text" in edited_fields:
                            target["image_alt_text"] = edited_fields["alt_text"]
                        if "audio_transcript" in edited_fields:
                            target["audio_transcript"] = edited_fields["audio_transcript"]
                    target["review_status"] = review_status
                    target["reviewed_by"] = reviewer_id
                    target["reviewed_at"] = now_str
                    target["review_reason"] = reason if review_status == "rejected" else None
                    target["updated_at"] = now_str
            elif entity_type == "patient_summary":
                target = _MEM_STORE["summaries"].get(entity_id)
                if not target:
                    raise AppError(404, "ENTITY_NOT_FOUND", f"Summary '{entity_id}' not found")
                if target["approval_status"] != "draft":
                    raise AppError(409, "ALREADY_REVIEWED", f"Summary '{entity_id}' has already been reviewed")
                if edited_fields:
                    if "summary" in edited_fields and isinstance(edited_fields["summary"], str):
                        target["summary"] = edited_fields["summary"]
                    if "sections" in edited_fields and isinstance(edited_fields["sections"], list):
                        target["sections"] = edited_fields["sections"]
                target["approval_status"] = review_status
                target["reviewed_by"] = reviewer_id
                target["reviewed_at"] = now_str

            _MEM_STORE["approvals"][key] = {
                "entity_type": entity_type,
                "entity_id": entity_id,
                "review_status": review_status,
                "reviewed_by": reviewer_id,
                "reviewed_at": now_str,
            }

        return {
            "entity_type": entity_type,
            "entity_id": entity_id,
            "review_status": review_status,
            "reviewed_by": reviewer_id,
            "reviewed_at": now_str,
        }

    @staticmethod
    def get_doctor_briefing_facts(doctor_id: str) -> Dict[str, Any]:
        today_str = today_cairo_str()
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute("SELECT * FROM doctors WHERE doctor_id = %s", (doctor_id,))
                doc_row = cur.fetchone()
                if not doc_row:
                    raise AppError(404, "DOCTOR_NOT_FOUND", f"Doctor '{doctor_id}' not found")
                doctor = dict(doc_row)
                if doctor.get("rating_avg") is not None:
                    doctor["rating_avg"] = float(doctor["rating_avg"])

                use_mazen = False
                if get_active_schema() != "sandbox":
                    cur.execute(
                        "SELECT to_regclass('mazen.appointments') AS appts, to_regclass('mazen.doctor_slots') AS slots"
                    )
                    reg = cur.fetchone() or {}
                    use_mazen = bool(reg.get("appts") and reg.get("slots"))

                if use_mazen:
                    cur.execute(
                        """
                        SELECT a.appointment_id, a.patient_id, a.doctor_id, a.slot_id,
                               s.start_at, s.end_at, a.status, a.reason_text,
                               p.full_name AS patient_name
                        FROM mazen.appointments a
                        JOIN mazen.doctor_slots s ON s.slot_id = a.slot_id
                        LEFT JOIN public.patients p ON p.patient_id = a.patient_id
                        WHERE a.doctor_id = %s
                          AND a.status = 'booked'
                          AND (s.start_at AT TIME ZONE 'Africa/Cairo')::date = (NOW() AT TIME ZONE 'Africa/Cairo')::date
                        ORDER BY s.start_at ASC
                        """,
                        (doctor_id,),
                    )
                else:
                    cur.execute(
                        """
                        SELECT a.appointment_id, a.patient_id, a.doctor_id, a.slot_id,
                               a.start_at, a.end_at, a.status, a.reason_text,
                               p.full_name AS patient_name
                        FROM appointments a
                        LEFT JOIN patients p ON p.patient_id = a.patient_id
                        WHERE a.doctor_id = %s
                          AND a.status = 'booked'
                          AND (a.start_at AT TIME ZONE 'Africa/Cairo')::date = (NOW() AT TIME ZONE 'Africa/Cairo')::date
                        ORDER BY a.start_at ASC
                        """,
                        (doctor_id,),
                    )

                apts: List[Dict[str, Any]] = []
                today_patient_ids: List[str] = []
                for row in cur.fetchall():
                    item = _format_agenda_item(dict(row), doctor_id)
                    apts.append(item)
                    if item.get("patient_id"):
                        today_patient_ids.append(item["patient_id"])

                pending_count = _count_pending_drafts_pg(cur, doctor_id, today_patient_ids)
                meds: List[str] = []
                med_patient_ids = today_patient_ids or _doctor_patient_ids_pg(cur, doctor_id, use_mazen)
                if med_patient_ids:
                    cur.execute(
                        "SELECT DISTINCT name FROM medications WHERE patient_id = ANY(%s) ORDER BY name ASC LIMIT 5",
                        (list(set(med_patient_ids)),),
                    )
                    meds = [r["name"] for r in cur.fetchall() if r.get("name")]
                return {
                    "doctor": doctor,
                    "appointments": apts,
                    "pending_approvals_count": pending_count,
                    "medication_names": meds,
                }

        doctor = _MEM_STORE["doctors"].get(doctor_id)
        if not doctor:
            raise AppError(404, "DOCTOR_NOT_FOUND", f"Doctor '{doctor_id}' not found")

        apts = [
            _format_agenda_item(a, doctor_id)
            for a in _MEM_STORE["appointments"]
            if a["doctor_id"] == doctor_id
            and a["status"] == "booked"
            and _is_today_cairo(a, today_str)
        ]
        doc_pids = _doctor_patient_ids_mem(doctor_id)
        pending_drafts = [
            s["summary_id"]
            for s in _MEM_STORE["summaries"].values()
            if s["approval_status"] == "draft" and (not doc_pids or s["patient_id"] in doc_pids)
        ]
        meds_seen: List[str] = []
        for a in apts:
            for m in _MEM_STORE["medications"].get(a["patient_id"], []):
                if m.get("name") and m["name"] not in meds_seen:
                    meds_seen.append(m["name"])
        return {
            "doctor": copy.deepcopy(doctor),
            "appointments": apts,
            "pending_approvals_count": len(pending_drafts),
            "medication_names": meds_seen[:5],
        }

    @staticmethod
    def save_briefing(briefing: Dict[str, Any]) -> Dict[str, Any]:
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO daily_briefings
                    (briefing_id, doctor_id, briefing_date, language, summary_text, audio_url,
                     audio_duration_seconds, audio_transcript, pending_approvals_count, agenda_items, urgent_alerts)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s::jsonb, %s::jsonb)
                    ON CONFLICT (doctor_id, briefing_date, language) DO UPDATE SET
                        briefing_id = EXCLUDED.briefing_id,
                        summary_text = EXCLUDED.summary_text,
                        audio_url = EXCLUDED.audio_url,
                        audio_duration_seconds = EXCLUDED.audio_duration_seconds,
                        audio_transcript = EXCLUDED.audio_transcript,
                        pending_approvals_count = EXCLUDED.pending_approvals_count,
                        agenda_items = EXCLUDED.agenda_items,
                        urgent_alerts = EXCLUDED.urgent_alerts
                    """,
                    (
                        briefing["briefing_id"],
                        briefing["doctor_id"],
                        briefing["date"],
                        briefing.get("language", "ar"),
                        briefing["summary"],
                        briefing.get("audio_url"),
                        float(briefing.get("audio_duration_seconds") or 0.0),
                        briefing.get("audio_transcript"),
                        int(briefing.get("pending_approvals_count") or 0),
                        json.dumps(briefing.get("agenda_items", []), ensure_ascii=False),
                        json.dumps(briefing.get("urgent_alerts", []), ensure_ascii=False),
                    ),
                )
            return briefing
        key = f"{briefing['doctor_id']}:{briefing['date']}:{briefing.get('language', 'ar')}"
        _MEM_STORE["briefings"][key] = copy.deepcopy(briefing)
        return briefing

    @staticmethod
    def get_cached_briefing(doctor_id: str, date_str: str, language: str = "ar") -> Optional[Dict[str, Any]]:
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute(
                    """
                    SELECT db.*, d.full_name AS doctor_name, d.specialty
                    FROM daily_briefings db
                    JOIN doctors d ON d.doctor_id = db.doctor_id
                    WHERE db.doctor_id = %s
                      AND db.briefing_date = %s
                      AND db.language = %s
                    LIMIT 1
                    """,
                    (doctor_id, date_str, language),
                )
                row = cur.fetchone()
                if not row:
                    return None
                agenda_items = row.get("agenda_items") or []
                agenda_pids = [a["patient_id"] for a in agenda_items if isinstance(a, dict) and a.get("patient_id")]
                live_pending = _count_pending_drafts_pg(cur, doctor_id, agenda_pids)
                return {
                    "briefing_id": row["briefing_id"],
                    "doctor_id": row["doctor_id"],
                    "doctor_name": row["doctor_name"],
                    "specialty": row["specialty"],
                    "date": str(row["briefing_date"]),
                    "language": row.get("language") or language,
                    "summary": row["summary_text"],
                    "audio_url": row.get("audio_url"),
                    "audio_duration_seconds": float(row.get("audio_duration_seconds") or 0.0),
                    "audio_transcript": row.get("audio_transcript") or "",
                    "appointments_count": len(agenda_items),
                    "pending_approvals_count": live_pending,
                    "agenda_items": agenda_items,
                    "urgent_alerts": row.get("urgent_alerts") or [],
                    "generated_at": row["created_at"].isoformat() if hasattr(row.get("created_at"), "isoformat") else str(row.get("created_at") or ""),
                }
        key = f"{doctor_id}:{date_str}:{language}"
        found = _MEM_STORE["briefings"].get(key)
        if not found:
            return None
        cached_copy = copy.deepcopy(found)
        doc_pids = _doctor_patient_ids_mem(doctor_id)
        cached_copy["pending_approvals_count"] = len([
            s["summary_id"]
            for s in _MEM_STORE["summaries"].values()
            if s["approval_status"] == "draft" and (not doc_pids or s["patient_id"] in doc_pids)
        ])
        return cached_copy

