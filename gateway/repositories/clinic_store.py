import copy
import uuid
from typing import Any, Dict, List, Optional
from psycopg2.extras import Json
from core.auth_utils import hash_password
from core.errors import AppError
from core.safety_engine import PRIORITY_ORDER, evaluate_intake_safety, symptom_safety_summary
from core.settings import load_settings
from core.time import now_cairo_iso
from database import get_db_cursor
from repositories import karim_store
from repositories.store import StoreRepository, _use_postgres


def _INITIAL_CLINIC_STATE() -> Dict[str, Any]:
    demo_pw = hash_password("Clinic@2026")
    return {
        "specialties": [
            {
                "specialty_id": "spec_internal",
                "slug": "internal-medicine",
                "name_ar": "الباطنة العامة",
                "name_en": "Internal Medicine",
                "description_ar": "تشخيص ومتابعة الأمراض المزمنة والسكري وارتفاع ضغط الدم والفحص الدوري الشامل.",
                "description_en": "Diagnosis and ongoing care for chronic conditions, diabetes, hypertension, and checkups.",
                "icon_name": "Stethoscope",
                "doctor_count": 1,
            },
            {
                "specialty_id": "spec_cardio",
                "slug": "cardiology",
                "name_ar": "أمراض القلب والأوعية الدموية",
                "name_en": "Cardiology",
                "description_ar": "رعاية صحة القلب، تخطيط القلب، متابعة ضغط الدم واضطرابات النبض.",
                "description_en": "Heart health, ECG assessment, blood pressure management, and arrhythmia follow-up.",
                "icon_name": "HeartPulse",
                "doctor_count": 1,
            },
            {
                "specialty_id": "spec_endo",
                "slug": "endocrinology",
                "name_ar": "الغدد الصماء والسكري",
                "name_en": "Endocrinology & Diabetes",
                "description_ar": "علاج اضطرابات الغدة الدرقية والسكري ومقاومة الإنسولين والتوازن الهرموني.",
                "description_en": "Management of thyroid disorders, diabetes, insulin resistance, and hormonal balance.",
                "icon_name": "Activity",
                "doctor_count": 1,
            },
            {
                "specialty_id": "spec_pulmo",
                "slug": "pulmonology",
                "name_ar": "الأمراض الصدرية والتنفسية",
                "name_en": "Pulmonology",
                "description_ar": "متابعة الربو الشعبي، حساسية الصدر، وأمراض الجهاز التنفسي الحادة والمزمنة.",
                "description_en": "Asthma, respiratory allergies, and acute or chronic pulmonary care.",
                "icon_name": "Wind",
                "doctor_count": 1,
            },
            {
                "specialty_id": "spec_peds",
                "slug": "pediatrics",
                "name_ar": "طب الأطفال وحديثي الولادة",
                "name_en": "Pediatrics",
                "description_ar": "متابعة نمو الطفل، التطعيمات، وعلاج الأمراض الشائعة لدى الأطفال.",
                "description_en": "Child growth tracking, vaccinations, and pediatric primary care.",
                "icon_name": "Baby",
                "doctor_count": 1,
            },
            {
                "specialty_id": "spec_lab",
                "slug": "clinical-pathology",
                "name_ar": "التحاليل الطبية والمختبر",
                "name_en": "Clinical Laboratory",
                "description_ar": "تحاليل الدم الشاملة، السكر التراكمي، وظائف الكلى والكبد والغدة الدرقية.",
                "description_en": "Comprehensive blood panels, HbA1c, kidney, liver, and thyroid testing.",
                "icon_name": "FlaskConical",
                "doctor_count": 0,
            },
        ],
        "branches": [
            {
                "branch_id": "branch_cairo",
                "name_ar": "فرع مدينة نصر — القاهرة",
                "name_en": "Nasr City Branch — Cairo",
                "city_ar": "القاهرة",
                "city_en": "Cairo",
                "address_ar": "١٤ شارع عباس العقاد، مدينة نصر، القاهرة",
                "address_en": "14 Abbas El-Akkad St, Nasr City, Cairo",
                "phone": "+20224001100",
                "working_hours_ar": "السبت – الخميس: ٩:٠٠ صباحاً – ١٠:٠٠ مساءً",
                "working_hours_en": "Sat – Thu: 9:00 AM – 10:00 PM",
            },
            {
                "branch_id": "branch_giza",
                "name_ar": "فرع المهندسين — الجيزة",
                "name_en": "Mohandessin Branch — Giza",
                "city_ar": "الجيزة",
                "city_en": "Giza",
                "address_ar": "٢٨ شارع جامعة الدول العربية، المهندسين، الجيزة",
                "address_en": "28 Gameat El-Dewal St, Mohandessin, Giza",
                "phone": "+20233002200",
                "working_hours_ar": "السبت – الخميس: ١٠:٠٠ صباحاً – ٩:٠٠ مساءً",
                "working_hours_en": "Sat – Thu: 10:00 AM – 9:00 PM",
            },
            {
                "branch_id": "branch_alex",
                "name_ar": "فرع سموحة — الإسكندرية",
                "name_en": "Smouha Branch — Alexandria",
                "city_ar": "الإسكندرية",
                "city_en": "Alexandria",
                "address_ar": "٤٥ شارع فوزي معاذ، سموحة، الإسكندرية",
                "address_en": "45 Fawzy Moaz St, Smouha, Alexandria",
                "phone": "+20342003300",
                "working_hours_ar": "الأحد – الخميس: ١٠:٠٠ صباحاً – ٨:٠٠ مساءً",
                "working_hours_en": "Sun – Thu: 10:00 AM – 8:00 PM",
            },
        ],
        "doctors": {
            "doc_003": {
                "doctor_id": "doc_003",
                "full_name": "د. طارق منصور",
                "full_name_en": "Dr. Tarek Mansour",
                "specialty": "الباطنة العامة",
                "specialty_id": "spec_internal",
                "branch_id": "branch_cairo",
                "title_ar": "استشاري الأمراض الباطنة العامة",
                "title_en": "Consultant of Internal Medicine",
                "bio_ar": "خبرة تزيد عن ١٥ عاماً في متابعة الأمراض المزمنة كالسكري وارتفاع ضغط الدم، مع اعتماد أحدث البروتوكولات العلاجية الموثقة.",
                "bio_en": "Over 15 years of experience managing chronic conditions including diabetes and hypertension.",
                "qualifications_ar": "دكتوراه الباطنة العامة — جامعة القاهرة",
                "experience_years": 15,
                "consultation_fee": 400,
                "languages": ["ar", "en"],
                "rating_avg": 4.9,
                "rating_count": 128,
                "is_accepting_bookings": True,
                "next_available_slot": "اليوم • ٠٤:٠٠ م",
                "working_days_ar": "السبت، الإثنين، الأربعاء",
            },
            "doc_004": {
                "doctor_id": "doc_004",
                "full_name": "د. سارة المصري",
                "full_name_en": "Dr. Sarah El-Masry",
                "specialty": "أمراض القلب والأوعية الدموية",
                "specialty_id": "spec_cardio",
                "branch_id": "branch_cairo",
                "title_ar": "استشاري أمراض القلب والأوعية الدموية",
                "title_en": "Consultant Cardiologist",
                "bio_ar": "متخصصة في تشخيص ومتابعة ارتفاع ضغط الدم، قصور الشرايين التاجية، واضطرابات نظم القلب مع رعاية وقائية شاملة.",
                "bio_en": "Specialist in hypertension, coronary artery care, and preventive cardiology.",
                "qualifications_ar": "ماجستير ودكتوراه أمراض القلب — جامعة عين شمس",
                "experience_years": 12,
                "consultation_fee": 500,
                "languages": ["ar", "en"],
                "rating_avg": 4.95,
                "rating_count": 94,
                "is_accepting_bookings": True,
                "next_available_slot": "غداً • ١٠:٠٠ ص",
                "working_days_ar": "الأحد، الثلاثاء، الخميس",
            },
            "doc_005": {
                "doctor_id": "doc_005",
                "full_name": "د. أحمد حسن",
                "full_name_en": "Dr. Ahmed Hassan",
                "specialty": "الغدد الصماء والسكري",
                "specialty_id": "spec_endo",
                "branch_id": "branch_giza",
                "title_ar": "أخصائي أول الغدد الصماء والسكري",
                "title_en": "Senior Specialist in Endocrinology",
                "bio_ar": "متخصص في ضبط السكر التراكمي وأمراض الغدة الدرقية واضطرابات التمثيل الغذائي ببرامج متابعة دقيقة.",
                "bio_en": "Dedicated to HbA1c optimization, thyroid disorders, and metabolic health.",
                "qualifications_ar": "زمالة الغدد الصماء والسكري — قصر العيني",
                "experience_years": 10,
                "consultation_fee": 450,
                "languages": ["ar", "en"],
                "rating_avg": 4.85,
                "rating_count": 76,
                "is_accepting_bookings": True,
                "next_available_slot": "غداً • ٠٣:٠٠ م",
                "working_days_ar": "السبت، الأحد، الأربعاء",
            },
            "doc_006": {
                "doctor_id": "doc_006",
                "full_name": "د. ندى عبد الرحمن",
                "full_name_en": "Dr. Nada Abdelrahman",
                "specialty": "الأمراض الصدرية والتنفسية",
                "specialty_id": "spec_pulmo",
                "branch_id": "branch_alex",
                "title_ar": "استشاري الأمراض الصدرية وحساسية الصدر",
                "title_en": "Consultant Pulmonologist",
                "bio_ar": "خبرة واسعة في علاج الربو الشعبي، التهابات الشعب الهوائية، واضطرابات التنفس المزمنة.",
                "bio_en": "Extensive experience in asthma, bronchitis, and chronic respiratory care.",
                "qualifications_ar": "دكتوراه الأمراض الصدرية — جامعة الإسكندرية",
                "experience_years": 11,
                "consultation_fee": 400,
                "languages": ["ar", "en"],
                "rating_avg": 4.88,
                "rating_count": 63,
                "is_accepting_bookings": True,
                "next_available_slot": "الأربعاء • ١١:٣٠ ص",
                "working_days_ar": "الأحد، الثلاثاء، الأربعاء",
            },
            "doc_007": {
                "doctor_id": "doc_007",
                "full_name": "د. كريم فاروق",
                "full_name_en": "Dr. Karim Farouk",
                "specialty": "طب الأطفال وحديثي الولادة",
                "specialty_id": "spec_peds",
                "branch_id": "branch_giza",
                "title_ar": "استشاري طب الأطفال وحديثي الولادة",
                "title_en": "Consultant Pediatrician",
                "bio_ar": "متابعة شاملة لنمو الأطفال، التغذية السليمة، حساسية الأطفال، والتطعيمات الدورية.",
                "bio_en": "Comprehensive pediatric growth, nutrition, allergy, and immunization care.",
                "qualifications_ar": "دكتوراه طب الأطفال — جامعة القاهرة",
                "experience_years": 14,
                "consultation_fee": 350,
                "languages": ["ar"],
                "rating_avg": 4.92,
                "rating_count": 112,
                "is_accepting_bookings": True,
                "next_available_slot": "اليوم • ٠٦:٠٠ م",
                "working_days_ar": "السبت، الإثنين، الخميس",
            },
        },
        "reviews": {
            "doc_003": [
                {
                    "review_id": "rev_001",
                    "patient_name": "أحمد م.",
                    "rating": 5,
                    "comment": "دكتور مستمع جيد جداً، يشرح الخطة العلاجية بوضوح وتفصيل.",
                    "created_at": "2026-11-05T14:00:00+02:00",
                },
                {
                    "review_id": "rev_002",
                    "patient_name": "فاطمة ع.",
                    "rating": 5,
                    "comment": "متابعة ممتازة لحالة السكري والضغط والالتزام بالمواعيد.",
                    "created_at": "2026-11-01T11:30:00+02:00",
                },
            ],
            "doc_004": [
                {
                    "review_id": "rev_003",
                    "patient_name": "محمود س.",
                    "rating": 5,
                    "comment": "اهتمام كبير بأدق التفاصيل وشرح مبسط لنتائج الفحوصات.",
                    "created_at": "2026-11-03T16:15:00+02:00",
                }
            ],
        },
        "users": {
            "usr_pat_001": {
                "user_id": "usr_pat_001",
                "email": "patient1@clinic.medassist.local",
                "phone": "+201001234567",
                "password_hash": demo_pw,
                "full_name": "أحمد محمد التجريبي",
                "role": "patient",
                "patient_id": "pat_001",
                "doctor_id": None,
                "preferred_language": "ar",
                "is_active": True,
                "created_at": "2026-11-01T09:00:00+02:00",
            },
            "usr_doc_003": {
                "user_id": "usr_doc_003",
                "email": "dr.tarek@clinic.medassist.local",
                "phone": "+201000000001",
                "password_hash": demo_pw,
                "full_name": "د. طارق منصور",
                "role": "doctor",
                "patient_id": None,
                "doctor_id": "doc_003",
                "preferred_language": "ar",
                "is_active": True,
                "created_at": "2026-11-01T09:00:00+02:00",
            },
            "usr_adm_001": {
                "user_id": "usr_adm_001",
                "email": "admin@clinic.medassist.local",
                "phone": "+201000000099",
                "password_hash": demo_pw,
                "full_name": "إدارة عيادة ميدأسيست",
                "role": "admin",
                "patient_id": None,
                "doctor_id": None,
                "preferred_language": "ar",
                "is_active": True,
                "created_at": "2026-11-01T09:00:00+02:00",
            },
        },
        "rules_config": [
            {
                "rule_id": "rule_spo2_low",
                "rule_name_ar": "انخفاض تشبع الأكسجين (SpO2)",
                "rule_name_en": "Low Oxygen Saturation (SpO2)",
                "parameter": "spo2",
                "operator": "lt",
                "threshold": 92.0,
                "unit": "%",
                "priority": "urgent",
                "is_active": True,
                "reviewed_by": "doc_003",
            },
            {
                "rule_id": "rule_bp_sys_high",
                "rule_name_ar": "ارتفاع ضغط الدم الانقباضي الحاد",
                "rule_name_en": "Severe Systolic Hypertension",
                "parameter": "systolic_bp",
                "operator": "gte",
                "threshold": 180.0,
                "unit": "mmHg",
                "priority": "urgent",
                "is_active": True,
                "reviewed_by": "doc_004",
            },
            {
                "rule_id": "rule_hr_high",
                "rule_name_ar": "تسارع نبضات القلب",
                "rule_name_en": "Elevated Heart Rate",
                "parameter": "heart_rate",
                "operator": "gt",
                "threshold": 115.0,
                "unit": "bpm",
                "priority": "elevated",
                "is_active": True,
                "reviewed_by": "doc_004",
            },
            {
                "rule_id": "rule_temp_high",
                "rule_name_ar": "ارتفاع درجة الحرارة",
                "rule_name_en": "High Fever",
                "parameter": "temperature",
                "operator": "gte",
                "threshold": 38.5,
                "unit": "°C",
                "priority": "elevated",
                "is_active": True,
                "reviewed_by": "doc_003",
            },
        ],
        "alerts": [
            {
                "alert_id": "alt_001",
                "source": "follow-up-automation",
                "patient_id": "pat_003",
                "patient_name": "خالد محمود التجريبي",
                "doctor_id": "doc_003",
                "priority": "urgent",
                "reason_ar": "تنبيه مولد بالذكاء الاصطناعي يتطلب مراجعة الطبيب: ضيق في التنفس مع ألم بالصدر أثناء المتابعة.",
                "reason_en": "AI-generated flag, clinician review required: Shortness of breath with chest discomfort.",
                "status": "open",
                "created_at": "2026-11-16T08:30:00+02:00",
            },
            {
                "alert_id": "alt_002",
                "source": "safety-flag-detection",
                "patient_id": "pat_002",
                "patient_name": "مريم حسن التجريبية",
                "doctor_id": "doc_003",
                "priority": "elevated",
                "reason_ar": "تنبيه مولد بالذكاء الاصطناعي يتطلب مراجعة الطبيب: ارتفاع في تحليل TSH عن النطاق المرجعي.",
                "reason_en": "AI-generated flag, clinician review required: Elevated TSH above reference range.",
                "status": "open",
                "created_at": "2026-11-15T16:15:00+02:00",
            },
        ],
        "symptom_reports": [],
        "clinical_notes": [],
        "observations": {
            "pat_001": [
                {
                    "observation_id": "obs_001",
                    "test_name": "السكر التراكمي HbA1c",
                    "value": 6.8,
                    "unit": "%",
                    "ref_min": 4.0,
                    "ref_max": 5.6,
                    "flag": "high",
                    "source": "validated_lab",
                    "observed_at": "2026-11-04T09:30:00+02:00",
                },
                {
                    "observation_id": "obs_002",
                    "test_name": "ضغط الدم الانقباضي",
                    "value": 125,
                    "unit": "mmHg",
                    "ref_min": 90,
                    "ref_max": 120,
                    "flag": "normal",
                    "source": "visit_vitals",
                    "observed_at": "2026-11-04T10:00:00+02:00",
                },
            ]
        },
        "review_queue": [
            {
                "item_id": "revq_001",
                "entity_type": "patient_summary",
                "entity_id": "sum_pat_002_en",
                "patient_id": "pat_002",
                "patient_name": "مريم حسن التجريبية",
                "title_ar": "ملخص السجل الطبي — مريم حسن",
                "preview_ar": "المريضة تعاني من قصور الغدة الدرقية وتتناول Levothyroxine Sodium بجرعة 50 ميكروجرام يومياً.",
                "source_label_ar": "الذكاء الاصطناعي السريري",
                "review_status": "pending",
                "created_at": "2026-11-10T09:15:00+02:00",
            },
            {
                "item_id": "revq_002",
                "entity_type": "lab_explanation",
                "entity_id": "lab_exp_001",
                "patient_id": "pat_001",
                "patient_name": "أحمد محمد التجريبي",
                "title_ar": "شرح تحليل السكر التراكمي HbA1c (6.8%)",
                "preview_ar": "تشير نتيجة HbA1c البالغة 6.8% إلى متوسط سكر الدم خلال آخر 3 أشهر، وهو قريب من النطاق المستهدف لمرضى السكري.",
                "source_label_ar": "مبني على إرشادات ADA 2025",
                "review_status": "pending",
                "created_at": "2026-11-15T12:00:00+02:00",
            },
            {
                "item_id": "revq_003",
                "entity_type": "clinical_note",
                "entity_id": "note_001",
                "patient_id": "pat_003",
                "patient_name": "خالد محمود التجريبي",
                "title_ar": "مسودة ملاحظة سريرية (SOAP) — متابعة الربو",
                "preview_ar": "الشكوى: ضيق تنفس موسمي خفيف. الخطة المقترحة: الاستمرار على Salbutamol Inhaler عند اللزوم ومراجعة الطبيب.",
                "source_label_ar": "إملاء صوتي منظم",
                "review_status": "pending",
                "created_at": "2026-11-16T09:00:00+02:00",
            },
        ],
        "symptom_confirmations": {},
        "refresh_tokens": {},
        "password_reset_tokens": {},
    }


_CLINIC_STORE = _INITIAL_CLINIC_STATE()


def reset_clinic_store() -> None:
    global _CLINIC_STORE
    _CLINIC_STORE = _INITIAL_CLINIC_STATE()


def _iso_or_none(val: Any) -> Any:
    if val is not None and hasattr(val, "isoformat"):
        return val.isoformat()
    return val


def _row_to_user(row: Dict[str, Any]) -> Dict[str, Any]:
    u = dict(row)
    u["created_at"] = _iso_or_none(u.get("created_at"))
    u["last_login_at"] = _iso_or_none(u.get("last_login_at"))
    return u


def _row_to_doctor(row: Dict[str, Any]) -> Dict[str, Any]:
    d = dict(row)
    if d.get("rating_avg") is not None:
        d["rating_avg"] = float(d["rating_avg"])
    if d.get("languages") is not None:
        d["languages"] = list(d["languages"])
    return d


def _row_to_rule(row: Dict[str, Any]) -> Dict[str, Any]:
    r = dict(row)
    if r.get("threshold") is not None:
        r["threshold"] = float(r["threshold"])
    r["reviewed_at"] = _iso_or_none(r.get("reviewed_at"))
    return r


def _row_to_alert(row: Dict[str, Any]) -> Dict[str, Any]:
    a = dict(row)
    a["created_at"] = _iso_or_none(a.get("created_at"))
    a["resolved_at"] = _iso_or_none(a.get("resolved_at"))
    return a


def _row_to_review_item(row: Dict[str, Any]) -> Dict[str, Any]:
    item = dict(row)
    item["created_at"] = _iso_or_none(item.get("created_at"))
    item["reviewed_at"] = _iso_or_none(item.get("reviewed_at"))
    return item


def _row_to_observation(row: Dict[str, Any]) -> Dict[str, Any]:
    obs = dict(row)
    val_num = obs.pop("value_num", None)
    val_text = obs.pop("value_text", None)
    obs["value"] = float(val_num) if val_num is not None else val_text
    if obs.get("ref_min") is not None:
        obs["ref_min"] = float(obs["ref_min"])
    if obs.get("ref_max") is not None:
        obs["ref_max"] = float(obs["ref_max"])
    obs["observed_at"] = _iso_or_none(obs.get("observed_at"))
    return obs


class ClinicRepository:
    @staticmethod
    def list_specialties() -> List[Dict[str, Any]]:
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute(
                    """
                    SELECT s.specialty_id, s.slug, s.name_ar, s.name_en,
                           s.description_ar, s.description_en, s.icon_name,
                           COUNT(d.doctor_id)::int AS doctor_count
                    FROM specialties s
                    LEFT JOIN doctors d ON d.specialty_id = s.specialty_id
                    WHERE s.is_active = TRUE
                    GROUP BY s.specialty_id
                    ORDER BY s.display_order ASC, s.specialty_id ASC
                    """
                )
                return [dict(row) for row in cur.fetchall()]
        return copy.deepcopy(_CLINIC_STORE["specialties"])

    @staticmethod
    def list_branches() -> List[Dict[str, Any]]:
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute(
                    """
                    SELECT branch_id, name_ar, name_en, city_ar, city_en,
                           address_ar, address_en, phone, working_hours_ar, working_hours_en
                    FROM clinic_branches
                    WHERE is_active = TRUE
                    ORDER BY branch_id ASC
                    """
                )
                return [dict(row) for row in cur.fetchall()]
        return copy.deepcopy(_CLINIC_STORE["branches"])

    @staticmethod
    def list_doctors(
        specialty_id: Optional[str] = None,
        branch_id: Optional[str] = None,
        search: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
        if _use_postgres():
            clauses = ["1=1"]
            params: List[Any] = []
            if specialty_id:
                clauses.append("specialty_id = %s")
                params.append(specialty_id)
            if branch_id:
                clauses.append("branch_id = %s")
                params.append(branch_id)
            if search and search.strip():
                like = f"%{search.strip()}%"
                clauses.append(
                    "(full_name ILIKE %s OR COALESCE(full_name_en, '') ILIKE %s OR specialty ILIKE %s OR COALESCE(title_ar, '') ILIKE %s)"
                )
                params.extend([like, like, like, like])
            with get_db_cursor() as cur:
                cur.execute(
                    f"SELECT * FROM doctors WHERE {' AND '.join(clauses)} ORDER BY doctor_id ASC",
                    tuple(params),
                )
                return [_row_to_doctor(row) for row in cur.fetchall()]
        items = list(_CLINIC_STORE["doctors"].values())
        if specialty_id:
            items = [d for d in items if d.get("specialty_id") == specialty_id]
        if branch_id:
            items = [d for d in items if d.get("branch_id") == branch_id]
        if search and search.strip():
            q = search.strip().lower()
            items = [
                d
                for d in items
                if q in d.get("full_name", "").lower()
                or q in d.get("full_name_en", "").lower()
                or q in d.get("specialty", "").lower()
                or q in d.get("title_ar", "").lower()
            ]
        return copy.deepcopy(items)

    @staticmethod
    def get_doctor(doctor_id: str) -> Dict[str, Any]:
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute("SELECT * FROM doctors WHERE doctor_id = %s", (doctor_id,))
                row = cur.fetchone()
                if not row:
                    raise AppError(404, "DOCTOR_NOT_FOUND", f"Doctor '{doctor_id}' not found")
                doc = _row_to_doctor(row)
                cur.execute(
                    """
                    SELECT r.review_id,
                           COALESCE(r.patient_name, p.full_name, 'مريض') AS patient_name,
                           r.rating, r.comment, r.created_at
                    FROM doctor_reviews r
                    LEFT JOIN patients p ON p.patient_id = r.patient_id
                    WHERE r.doctor_id = %s
                    ORDER BY r.created_at DESC
                    """,
                    (doctor_id,),
                )
                doc["reviews"] = [
                    {**dict(rev), "created_at": _iso_or_none(rev.get("created_at"))}
                    for rev in cur.fetchall()
                ]
                return doc
        doc = _CLINIC_STORE["doctors"].get(doctor_id)
        if not doc:
            raise AppError(404, "DOCTOR_NOT_FOUND", f"Doctor '{doctor_id}' not found")
        res = copy.deepcopy(doc)
        res["reviews"] = copy.deepcopy(_CLINIC_STORE["reviews"].get(doctor_id, []))
        return res

    @staticmethod
    def create_doctor(payload: Dict[str, Any]) -> Dict[str, Any]:
        doc_id = f"doc_{uuid.uuid4().hex[:6]}"
        doc = {
            "doctor_id": doc_id,
            "full_name": payload["full_name"],
            "full_name_en": payload.get("full_name_en") or payload["full_name"],
            "specialty": payload["specialty"],
            "specialty_id": payload.get("specialty_id", "spec_internal"),
            "branch_id": payload.get("branch_id", "branch_cairo"),
            "title_ar": payload.get("title_ar", "أخصائي"),
            "title_en": payload.get("title_en", "Specialist"),
            "bio_ar": payload.get("bio_ar", ""),
            "bio_en": payload.get("bio_en", ""),
            "qualifications_ar": payload.get("qualifications_ar", ""),
            "experience_years": payload.get("experience_years", 5),
            "consultation_fee": payload.get("consultation_fee", 350),
            "languages": payload.get("languages", ["ar"]),
            "rating_avg": 5.0,
            "rating_count": 0,
            "is_accepting_bookings": True,
            "next_available_slot": "غداً • ١٠:٠٠ ص",
            "working_days_ar": payload.get("working_days_ar", "السبت – الأربعاء"),
        }
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO doctors
                    (doctor_id, full_name, full_name_en, specialty, specialty_id, branch_id,
                     title_ar, title_en, bio_ar, bio_en, qualifications_ar, experience_years,
                     consultation_fee, languages, rating_avg, rating_count, is_accepting_bookings,
                     next_available_slot, working_days_ar)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    RETURNING *
                    """,
                    (
                        doc["doctor_id"],
                        doc["full_name"],
                        doc["full_name_en"],
                        doc["specialty"],
                        doc["specialty_id"],
                        doc["branch_id"],
                        doc["title_ar"],
                        doc["title_en"],
                        doc["bio_ar"],
                        doc["bio_en"],
                        doc["qualifications_ar"],
                        doc["experience_years"],
                        doc["consultation_fee"],
                        doc["languages"],
                        doc["rating_avg"],
                        doc["rating_count"],
                        doc["is_accepting_bookings"],
                        doc["next_available_slot"],
                        doc["working_days_ar"],
                    ),
                )
                return _row_to_doctor(cur.fetchone())
        _CLINIC_STORE["doctors"][doc_id] = doc
        return copy.deepcopy(doc)

    @staticmethod
    def add_doctor_review(doctor_id: str, patient_name: str, rating: int, comment: str) -> Dict[str, Any]:
        review_id = f"rev_{uuid.uuid4().hex[:6]}"
        created_at = now_cairo_iso()
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute(
                    "SELECT rating_avg, rating_count FROM doctors WHERE doctor_id = %s FOR UPDATE",
                    (doctor_id,),
                )
                doc = cur.fetchone()
                if not doc:
                    raise AppError(404, "DOCTOR_NOT_FOUND", f"Doctor '{doctor_id}' not found")
                cur.execute(
                    """
                    INSERT INTO doctor_reviews (review_id, doctor_id, patient_name, rating, comment, created_at)
                    VALUES (%s, %s, %s, %s, %s, %s)
                    RETURNING review_id, patient_name, rating, comment, created_at
                    """,
                    (review_id, doctor_id, patient_name, rating, comment, created_at),
                )
                review_row = dict(cur.fetchone())
                review_row["created_at"] = _iso_or_none(review_row.get("created_at"))
                old_count = int(doc["rating_count"] or 0)
                old_avg = float(doc["rating_avg"] or 5.0)
                new_count = old_count + 1
                new_avg = round((old_count * old_avg + rating) / new_count, 2)
                cur.execute(
                    "UPDATE doctors SET rating_avg = %s, rating_count = %s WHERE doctor_id = %s",
                    (new_avg, new_count, doctor_id),
                )
                return review_row
        doc = _CLINIC_STORE["doctors"].get(doctor_id)
        if not doc:
            raise AppError(404, "DOCTOR_NOT_FOUND", f"Doctor '{doctor_id}' not found")
        review = {
            "review_id": review_id,
            "patient_name": patient_name,
            "rating": rating,
            "comment": comment,
            "created_at": created_at,
        }
        _CLINIC_STORE["reviews"].setdefault(doctor_id, []).insert(0, review)
        total = doc["rating_count"] * doc["rating_avg"] + rating
        doc["rating_count"] += 1
        doc["rating_avg"] = round(total / doc["rating_count"], 2)
        return copy.deepcopy(review)

    @staticmethod
    def find_user_by_email(email: str) -> Optional[Dict[str, Any]]:
        norm = email.strip().lower()
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute("SELECT * FROM users WHERE LOWER(email) = %s LIMIT 1", (norm,))
                row = cur.fetchone()
                return _row_to_user(row) if row else None
        for u in _CLINIC_STORE["users"].values():
            if u["email"].lower() == norm:
                return copy.deepcopy(u)
        return None

    @staticmethod
    def get_user_by_id(user_id: str) -> Optional[Dict[str, Any]]:
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute("SELECT * FROM users WHERE user_id = %s LIMIT 1", (user_id,))
                row = cur.fetchone()
                return _row_to_user(row) if row else None
        u = _CLINIC_STORE["users"].get(user_id)
        return copy.deepcopy(u) if u else None

    @staticmethod
    def list_users() -> List[Dict[str, Any]]:
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute("SELECT * FROM users ORDER BY created_at DESC")
                rows = cur.fetchall()
                out = []
                for row in rows:
                    safe = _row_to_user(row)
                    safe.pop("password_hash", None)
                    out.append(safe)
                return out
        out = []
        for u in _CLINIC_STORE["users"].values():
            safe = copy.deepcopy(u)
            safe.pop("password_hash", None)
            out.append(safe)
        return out

    @staticmethod
    def create_user(user_data: Dict[str, Any]) -> Dict[str, Any]:
        user_id = f"usr_{uuid.uuid4().hex[:8]}"
        created_at = now_cairo_iso()
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO users
                    (user_id, email, phone, password_hash, full_name, role, patient_id, doctor_id, preferred_language, is_active, created_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    RETURNING *
                    """,
                    (
                        user_id,
                        user_data["email"].strip().lower(),
                        user_data.get("phone"),
                        user_data["password_hash"],
                        user_data["full_name"],
                        user_data["role"],
                        user_data.get("patient_id"),
                        user_data.get("doctor_id"),
                        user_data.get("preferred_language", "ar"),
                        True,
                        created_at,
                    ),
                )
                row = cur.fetchone()
                safe = _row_to_user(row)
                safe.pop("password_hash", None)
                return safe
        record = {**user_data, "user_id": user_id, "is_active": True, "created_at": created_at}
        _CLINIC_STORE["users"][user_id] = record
        safe = copy.deepcopy(record)
        safe.pop("password_hash", None)
        return safe

    @staticmethod
    def update_user_profile(user_id: str, updates: Dict[str, Any]) -> Dict[str, Any]:
        if _use_postgres():
            fields = []
            values: List[Any] = []
            for key in ("full_name", "phone", "preferred_language"):
                if key in updates and updates[key] is not None:
                    fields.append(f"{key} = %s")
                    values.append(updates[key])
            with get_db_cursor() as cur:
                if fields:
                    values.append(user_id)
                    cur.execute(
                        f"UPDATE users SET {', '.join(fields)} WHERE user_id = %s RETURNING *",
                        tuple(values),
                    )
                else:
                    cur.execute("SELECT * FROM users WHERE user_id = %s", (user_id,))
                row = cur.fetchone()
                if not row:
                    raise AppError(404, "NOT_FOUND", "User not found")
                safe = _row_to_user(row)
                safe.pop("password_hash", None)
                return safe
        u = _CLINIC_STORE["users"].get(user_id)
        if not u:
            raise AppError(404, "NOT_FOUND", "User not found")
        for key in ("full_name", "phone", "preferred_language"):
            if key in updates and updates[key] is not None:
                u[key] = updates[key]
        safe = copy.deepcopy(u)
        safe.pop("password_hash", None)
        return safe

    @staticmethod
    def update_user_password(user_id: str, new_password_hash: str) -> None:
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute(
                    "UPDATE users SET password_hash = %s WHERE user_id = %s RETURNING user_id",
                    (new_password_hash, user_id),
                )
                if not cur.fetchone():
                    raise AppError(404, "NOT_FOUND", "User not found")
            return
        u = _CLINIC_STORE["users"].get(user_id)
        if not u:
            raise AppError(404, "NOT_FOUND", "User not found")
        u["password_hash"] = new_password_hash

    @staticmethod
    def list_rules() -> List[Dict[str, Any]]:
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute("SELECT * FROM rules_config ORDER BY rule_id ASC")
                return [_row_to_rule(row) for row in cur.fetchall()]
        return copy.deepcopy(_CLINIC_STORE["rules_config"])

    @staticmethod
    def update_rule(rule_id: str, threshold: float, is_active: bool, reviewer_id: str) -> Dict[str, Any]:
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute(
                    """
                    UPDATE rules_config
                    SET threshold = %s, is_active = %s, reviewed_by = %s, reviewed_at = NOW()
                    WHERE rule_id = %s
                    RETURNING *
                    """,
                    (threshold, is_active, reviewer_id, rule_id),
                )
                row = cur.fetchone()
                if not row:
                    raise AppError(404, "NOT_FOUND", f"Rule '{rule_id}' not found")
                return _row_to_rule(row)
        for rule in _CLINIC_STORE["rules_config"]:
            if rule["rule_id"] == rule_id:
                rule["threshold"] = threshold
                rule["is_active"] = is_active
                rule["reviewed_by"] = reviewer_id
                return copy.deepcopy(rule)
        raise AppError(404, "NOT_FOUND", f"Rule '{rule_id}' not found")

    @staticmethod
    def list_alerts(status: Optional[str] = None) -> List[Dict[str, Any]]:
        if _use_postgres():
            with get_db_cursor() as cur:
                if status:
                    cur.execute(
                        """
                        SELECT a.*, COALESCE(a.patient_name, p.full_name, a.patient_id) AS patient_name
                        FROM alerts a
                        LEFT JOIN patients p ON p.patient_id = a.patient_id
                        WHERE a.status = %s
                        ORDER BY a.created_at DESC
                        """,
                        (status,),
                    )
                else:
                    cur.execute(
                        """
                        SELECT a.*, COALESCE(a.patient_name, p.full_name, a.patient_id) AS patient_name
                        FROM alerts a
                        LEFT JOIN patients p ON p.patient_id = a.patient_id
                        ORDER BY a.created_at DESC
                        """
                    )
                return [_row_to_alert(row) for row in cur.fetchall()]
        items = _CLINIC_STORE["alerts"]
        if status:
            items = [a for a in items if a["status"] == status]
        return copy.deepcopy(items)

    @staticmethod
    def add_alert(alert: Dict[str, Any]) -> Dict[str, Any]:
        alert_id = f"alt_{uuid.uuid4().hex[:6]}"
        created_at = now_cairo_iso()
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO alerts
                    (alert_id, source, patient_id, patient_name, doctor_id, priority, reason_ar, reason_en, status, created_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, 'open', %s)
                    RETURNING *
                    """,
                    (
                        alert_id,
                        alert.get("source", "clinical"),
                        alert["patient_id"],
                        alert.get("patient_name"),
                        alert.get("doctor_id"),
                        alert["priority"],
                        alert["reason_ar"],
                        alert.get("reason_en"),
                        created_at,
                    ),
                )
                return _row_to_alert(cur.fetchone())
        item = {
            "alert_id": alert_id,
            "status": "open",
            "created_at": created_at,
            **alert,
        }
        _CLINIC_STORE["alerts"].insert(0, item)
        return copy.deepcopy(item)

    @staticmethod
    def resolve_alert(alert_id: str, status: str, reviewer_id: str) -> Dict[str, Any]:
        resolved_at = now_cairo_iso()
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute(
                    """
                    UPDATE alerts
                    SET status = %s, reviewer_id = %s, resolved_at = %s
                    WHERE alert_id = %s
                    RETURNING *
                    """,
                    (status, reviewer_id, resolved_at, alert_id),
                )
                row = cur.fetchone()
                if not row:
                    raise AppError(404, "NOT_FOUND", f"Alert '{alert_id}' not found")
                return _row_to_alert(row)
        for a in _CLINIC_STORE["alerts"]:
            if a["alert_id"] == alert_id:
                a["status"] = status
                a["reviewer_id"] = reviewer_id
                a["resolved_at"] = resolved_at
                return copy.deepcopy(a)
        raise AppError(404, "NOT_FOUND", f"Alert '{alert_id}' not found")

    @staticmethod
    def list_review_queue(status: Optional[str] = None) -> List[Dict[str, Any]]:
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute(
                    """
                    SELECT q.*, CASE
                        WHEN q.entity_type IN ('symptom_report', 'clinical_note') THEN EXISTS (
                            SELECT 1 FROM ai_analysis a
                            WHERE a.analysis_id = CASE
                                WHEN q.entity_type = 'symptom_report' AND q.entity_id = 'sym_' || q.patient_id
                                THEN q.item_id ELSE q.entity_id END
                              AND a.kind = q.entity_type AND a.patient_id = q.patient_id
                        )
                        WHEN q.entity_type = 'lab_explanation' THEN EXISTS (
                            SELECT 1 FROM lab_explanation_drafts e
                            WHERE e.explanation_id = q.entity_id AND e.patient_id = q.patient_id
                        )
                        ELSE true
                    END AS draft_available
                    FROM review_queue q
                    WHERE (%s::text IS NULL OR q.review_status = %s)
                    ORDER BY q.created_at DESC
                    """,
                    (status or None, status),
                )
                return [_row_to_review_item(row) for row in cur.fetchall()]
        items = _CLINIC_STORE["review_queue"]
        if status:
            items = [i for i in items if i["review_status"] == status]
        return copy.deepcopy(items)

    @staticmethod
    def decide_review_item(
        item_id: str, decision: str, reviewer_id: str, edited_text: Optional[str] = None,
        *, reason: Optional[str] = None, doctor_id: Optional[str] = None,
        edited_fields: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        new_status = "approved" if decision in ("approve", "edit") else "rejected"
        reviewed_at = now_cairo_iso()
        action = f"review_queue_{decision}"
        if _use_postgres():
            with karim_store.review_transaction() as cur:
                cur.execute("SELECT * FROM review_queue WHERE item_id = %s FOR UPDATE", (item_id,))
                item = cur.fetchone()
                if item is None:
                    raise AppError(404, "NOT_FOUND", f"Review item '{item_id}' not found")
                if item["review_status"] != "pending":
                    raise AppError(409, "ALREADY_REVIEWED", "Item already reviewed")

                entity_type, entity_id = item["entity_type"], item["entity_id"]
                if edited_fields is not None and (entity_type != "clinical_note" or edited_text is not None or decision != "edit"):
                    raise AppError(400, "INVALID_INPUT", "Structured edits are only supported for clinical notes")
                preview = edited_text
                if entity_type in karim_store.REVIEW_TYPES:
                    if not doctor_id:
                        raise AppError(403, "FORBIDDEN", "A doctor profile is required to review clinical drafts")
                    if entity_type == "symptom_report" and entity_id == f"sym_{item['patient_id']}":
                        # Older intake drafts were keyed by the queue item ID.
                        entity_id = item_id
                    if decision == "edit" and entity_type != "clinical_note":
                        text = (edited_text or "").strip()
                        if not text:
                            raise AppError(400, "INVALID_INPUT", "Edited text is required")
                        field = "reviewed_summary" if entity_type == "symptom_report" else "summary"
                        edited_fields = {field: text}
                    review = karim_store.clean_review({
                        "entity_type": entity_type, "entity_id": entity_id, "decision": decision,
                        "edited_fields": edited_fields, "reason": reason,
                    }, doctor_id)
                    karim_store.apply_review(cur, review, patient_id=item["patient_id"])
                    preview = None
                    if decision == "edit":
                        preview = (edited_text or "").strip()
                        if entity_type == "clinical_note":
                            cur.execute("SELECT result FROM ai_analysis WHERE analysis_id = %s", (entity_id,))
                            note = cur.fetchone()["result"]
                            preview = "\n".join(note[field] for field in karim_store.NOTE_FIELDS)
                else:
                    karim_store.write_audit(cur, reviewer_id, action, "human-approval", entity_type, entity_id)

                cur.execute(
                    """
                    UPDATE review_queue
                    SET review_status = %s,
                        reviewed_by = %s,
                        reviewed_at = now(),
                        preview_ar = COALESCE(%s, preview_ar)
                    WHERE item_id = %s
                    RETURNING *
                    """,
                    (new_status, reviewer_id, preview, item_id),
                )
                return _row_to_review_item(cur.fetchone())
        for item in _CLINIC_STORE["review_queue"]:
            if item["item_id"] == item_id:
                if item["review_status"] != "pending":
                    raise AppError(409, "ALREADY_REVIEWED", "Item already reviewed")
                if edited_text:
                    item["preview_ar"] = edited_text
                elif decision == "edit" and item["entity_type"] == "clinical_note" and edited_fields:
                    item["preview_ar"] = "\n".join(str(value) for value in edited_fields.values())
                item["review_status"] = new_status
                item["reviewed_by"] = reviewer_id
                item["reviewed_at"] = reviewed_at
                StoreRepository.write_audit(
                    reviewer_id, action, "human-approval", item["entity_type"], item["entity_id"]
                )
                return copy.deepcopy(item)
        raise AppError(404, "NOT_FOUND", f"Review item '{item_id}' not found")

    @staticmethod
    def _insert_review_item(cur, item_id: str, item: Dict[str, Any]) -> Dict[str, Any]:
        cur.execute(
            """
            INSERT INTO review_queue
            (item_id, entity_type, entity_id, patient_id, patient_name, title_ar, preview_ar, source_label_ar)
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
            RETURNING *
            """,
            (
                item_id, item["entity_type"], item["entity_id"], item["patient_id"],
                item.get("patient_name") or item["patient_id"], item["title_ar"], item["preview_ar"],
                item.get("source_label_ar", "النظام السريري"),
            ),
        )
        return _row_to_review_item(cur.fetchone())

    @staticmethod
    def _add_memory_review_item(item_id: str, item: Dict[str, Any]) -> Dict[str, Any]:
        rec = {"item_id": item_id, "review_status": "pending", "created_at": now_cairo_iso(), **item}
        _CLINIC_STORE["review_queue"].insert(0, rec)
        return copy.deepcopy(rec)

    @staticmethod
    def add_review_item(item: Dict[str, Any]) -> Dict[str, Any]:
        item_id = f"revq_{uuid.uuid4().hex[:6]}"
        if _use_postgres():
            with get_db_cursor() as cur:
                return ClinicRepository._insert_review_item(cur, item_id, item)
        return ClinicRepository._add_memory_review_item(item_id, item)

    @staticmethod
    def confirm_symptom_report(
        item: Dict[str, Any], draft: Dict[str, Any], *, actor: str, submission_id: Optional[uuid.UUID],
    ) -> Dict[str, Any]:
        patient_id = item["patient_id"]
        # Scope a retry key to the patient. Distinct submissions still receive distinct report IDs.
        report_key = (
            uuid.uuid5(uuid.NAMESPACE_URL, f"medassist:symptom-report:{patient_id}:{submission_id}")
            if submission_id else uuid.uuid4()
        )
        item_id = f"revq_{report_key.hex}"
        item = {**item, "entity_type": "symptom_report", "entity_id": item_id}

        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO ai_analysis
                    (analysis_id, patient_id, visit_id, doctor_id, kind, language, raw_text, result, prompt_version)
                    VALUES (%s, %s, %s, %s, 'symptom_report', %s, %s, %s, 'symptoms_extract_v1')
                    ON CONFLICT (analysis_id) DO NOTHING
                    RETURNING analysis_id
                    """,
                    (item_id, patient_id, draft["visit_id"], draft["doctor_id"], draft["language"],
                     item["preview_ar"], Json(draft["result"])),
                )
                if cur.fetchone() is None:
                    cur.execute(
                        "SELECT result->'safety' AS safety FROM ai_analysis WHERE analysis_id = %s AND patient_id = %s",
                        (item_id, patient_id),
                    )
                    saved = cur.fetchone()
                    if saved is None or saved["safety"] is None:
                        raise AppError(409, "CONFLICT", "The symptom report could not be replayed")
                    return {"status": "draft_saved", "safety": saved["safety"], "review_item_id": item_id}

                check = karim_store.run_safety_check(cur, "symptom_report", item_id, actor=actor)
                alerts = check["alerts"]
                priority = max((alert["priority"] for alert in alerts), key=PRIORITY_ORDER.get, default="routine")
                safety = symptom_safety_summary(priority, [alert["reason_ar"] for alert in alerts])
                cur.execute(
                    "UPDATE ai_analysis SET result = result || %s, flagged = %s WHERE analysis_id = %s",
                    (Json({"safety": safety}), check["flagged"], item_id),
                )
                ClinicRepository._insert_review_item(cur, item_id, item)
                karim_store.write_audit(
                    cur, actor, "symptom_report_confirmed", "symptom-intake", "symptom_report", item_id, patient_id,
                )
                return {"status": "draft_saved", "safety": safety, "review_item_id": item_id}

        confirmations = _CLINIC_STORE["symptom_confirmations"]
        if item_id in confirmations:
            return copy.deepcopy(confirmations[item_id])
        safety = evaluate_intake_safety(ClinicRepository.list_rules(), item["preview_ar"], draft["result"]["vitals"])
        if safety["requires_clinician_review"]:
            ClinicRepository.add_alert({
                "source": "symptom-intake", "patient_id": patient_id, "patient_name": item["patient_name"],
                "doctor_id": draft["doctor_id"], "priority": safety["priority"],
                "reason_ar": f"{safety['label_ar']}: {item['preview_ar'][:100]}",
                "reason_en": "Clinician review required",
            })
        ClinicRepository._add_memory_review_item(item_id, item)
        StoreRepository.write_audit(actor, "symptom_report_confirmed", "symptom-intake", "symptom_report", item_id)

        response = {"status": "draft_saved", "safety": safety, "review_item_id": item_id}
        if submission_id:
            confirmations[item_id] = copy.deepcopy(response)
        return response

    @staticmethod
    def list_observations(patient_id: str) -> List[Dict[str, Any]]:
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute(
                    "SELECT * FROM observations WHERE patient_id = %s ORDER BY observed_at DESC",
                    (patient_id,),
                )
                return [_row_to_observation(row) for row in cur.fetchall()]
        return copy.deepcopy(_CLINIC_STORE["observations"].get(patient_id, []))

    @staticmethod
    def register_patient_and_user(patient_data: Dict[str, Any], user_data: Dict[str, Any]) -> Dict[str, Any]:
        """Atomically create a patient record and linked user account."""
        from repositories.store import _MEM_STORE, _use_postgres

        now_str = now_cairo_iso()
        user_id = f"usr_{uuid.uuid4().hex[:8]}"
        if _use_postgres():
            patient_id = f"pat_{uuid.uuid4().hex[:8]}"
            with get_db_cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO patients
                    (patient_id, full_name, date_of_birth, gender, phone, email, language, address, created_at, updated_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    """,
                    (
                        patient_id,
                        patient_data["full_name"],
                        patient_data["date_of_birth"],
                        patient_data["gender"],
                        patient_data.get("phone"),
                        patient_data.get("email"),
                        patient_data["language"],
                        patient_data.get("address"),
                        now_str,
                        now_str,
                    ),
                )
                cur.execute(
                    """
                    INSERT INTO users
                    (user_id, email, phone, password_hash, full_name, role, patient_id, doctor_id, preferred_language, is_active, created_at)
                    VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                    RETURNING *
                    """,
                    (
                        user_id,
                        user_data["email"].strip().lower(),
                        user_data.get("phone"),
                        user_data["password_hash"],
                        user_data["full_name"],
                        "patient",
                        patient_id,
                        None,
                        user_data.get("preferred_language", "ar"),
                        True,
                        now_str,
                    ),
                )
                row = cur.fetchone()
                safe = _row_to_user(row)
                safe.pop("password_hash", None)
                return safe

        seq = len(_MEM_STORE["patients"]) + 1
        patient_id = (
            f"pat_{seq:03d}" if f"pat_{seq:03d}" not in _MEM_STORE["patients"] else f"pat_{uuid.uuid4().hex[:6]}"
        )
        pat_rec = {
            "patient_id": patient_id,
            "full_name": patient_data["full_name"],
            "date_of_birth": patient_data["date_of_birth"],
            "gender": patient_data["gender"],
            "phone": patient_data.get("phone"),
            "email": patient_data.get("email"),
            "language": patient_data["language"],
            "address": patient_data.get("address"),
            "created_at": now_str,
            "updated_at": now_str,
        }
        usr_rec = {
            **user_data,
            "user_id": user_id,
            "role": "patient",
            "patient_id": patient_id,
            "doctor_id": None,
            "is_active": True,
            "created_at": now_str,
        }
        _MEM_STORE["patients"][patient_id] = copy.deepcopy(pat_rec)
        _MEM_STORE["medical_history"][patient_id] = []
        _MEM_STORE["medications"][patient_id] = []
        _MEM_STORE["visits"][patient_id] = []
        _CLINIC_STORE["users"][user_id] = usr_rec
        safe = copy.deepcopy(usr_rec)
        safe.pop("password_hash", None)
        return safe

    @staticmethod
    def store_refresh_token(user_id: str, token_hash: str, expires_at_ts: float) -> str:
        from datetime import datetime, timezone
        from repositories.store import _use_postgres

        token_id = f"rt_{uuid.uuid4().hex[:10]}"
        exp_iso = datetime.fromtimestamp(expires_at_ts, tz=timezone.utc).isoformat()
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO refresh_tokens (token_id, user_id, token_hash, expires_at)
                    VALUES (%s, %s, %s, %s)
                    """,
                    (token_id, user_id, token_hash, exp_iso),
                )
            return token_id
        _CLINIC_STORE["refresh_tokens"][token_hash] = {
            "token_id": token_id,
            "user_id": user_id,
            "token_hash": token_hash,
            "expires_at_ts": float(expires_at_ts),
            "revoked": False,
        }
        return token_id

    @staticmethod
    def consume_refresh_token(token_hash: str, now_ts: float) -> Optional[str]:
        """Validate & rotate a refresh token.

        If a previously revoked token is presented (reuse / theft), revoke all
        refresh tokens for that user and return None.
        """
        from datetime import datetime, timezone
        from repositories.store import _use_postgres

        if _use_postgres():
            now_dt = datetime.fromtimestamp(now_ts, tz=timezone.utc)
            with get_db_cursor() as cur:
                cur.execute(
                    """
                    SELECT token_id, user_id, expires_at, revoked_at
                    FROM refresh_tokens
                    WHERE token_hash = %s
                    FOR UPDATE
                    """,
                    (token_hash,),
                )
                row = cur.fetchone()
                if not row:
                    return None
                if row["revoked_at"] is not None:
                    cur.execute(
                        "UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = %s AND revoked_at IS NULL",
                        (row["user_id"],),
                    )
                    return None
                if row["expires_at"] <= now_dt:
                    return None
                cur.execute(
                    "UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_id = %s",
                    (row["token_id"],),
                )
                return row["user_id"]

        rec = _CLINIC_STORE["refresh_tokens"].get(token_hash)
        if not rec:
            return None
        if rec["revoked"]:
            for entry in _CLINIC_STORE["refresh_tokens"].values():
                if entry["user_id"] == rec["user_id"]:
                    entry["revoked"] = True
            return None
        if rec["expires_at_ts"] <= now_ts:
            return None
        rec["revoked"] = True
        return rec["user_id"]

    @staticmethod
    def revoke_refresh_token(token_hash: str) -> None:
        from repositories.store import _use_postgres

        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute(
                    "UPDATE refresh_tokens SET revoked_at = NOW() WHERE token_hash = %s AND revoked_at IS NULL",
                    (token_hash,),
                )
            return
        rec = _CLINIC_STORE["refresh_tokens"].get(token_hash)
        if rec:
            rec["revoked"] = True

    @staticmethod
    def revoke_all_refresh_tokens(user_id: str) -> None:
        from repositories.store import _use_postgres

        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute(
                    "UPDATE refresh_tokens SET revoked_at = NOW() WHERE user_id = %s AND revoked_at IS NULL",
                    (user_id,),
                )
            return
        for entry in _CLINIC_STORE["refresh_tokens"].values():
            if entry["user_id"] == user_id:
                entry["revoked"] = True

    @staticmethod
    def create_password_reset_token(user_id: str, token_hash: str, expires_at_ts: float) -> str:
        from datetime import datetime, timezone
        from repositories.store import _use_postgres

        reset_id = f"prt_{uuid.uuid4().hex[:10]}"
        exp_iso = datetime.fromtimestamp(expires_at_ts, tz=timezone.utc).isoformat()
        if _use_postgres():
            with get_db_cursor() as cur:
                cur.execute(
                    "INSERT INTO password_reset_tokens (reset_id, user_id, token_hash, expires_at) VALUES (%s, %s, %s, %s)",
                    (reset_id, user_id, token_hash, exp_iso),
                )
            return reset_id
        _CLINIC_STORE["password_reset_tokens"][token_hash] = {
            "reset_id": reset_id,
            "user_id": user_id,
            "token_hash": token_hash,
            "expires_at_ts": float(expires_at_ts),
            "used": False,
        }
        return reset_id

    @staticmethod
    def consume_password_reset_token(token_hash: str, now_ts: float) -> Optional[str]:
        from datetime import datetime, timezone
        from repositories.store import _use_postgres

        if _use_postgres():
            now_dt = datetime.fromtimestamp(now_ts, tz=timezone.utc)
            with get_db_cursor() as cur:
                cur.execute(
                    """
                    SELECT reset_id, user_id, expires_at, used_at
                    FROM password_reset_tokens
                    WHERE token_hash = %s
                    FOR UPDATE
                    """,
                    (token_hash,),
                )
                row = cur.fetchone()
                if not row or row["used_at"] is not None or row["expires_at"] <= now_dt:
                    return None
                cur.execute("UPDATE password_reset_tokens SET used_at = NOW() WHERE reset_id = %s", (row["reset_id"],))
                return row["user_id"]

        rec = _CLINIC_STORE["password_reset_tokens"].get(token_hash)
        if not rec or rec["used"] or rec["expires_at_ts"] <= now_ts:
            return None
        rec["used"] = True
        return rec["user_id"]
