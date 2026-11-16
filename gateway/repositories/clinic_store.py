import copy
import uuid
from typing import Any, Dict, List, Optional
from core.auth_utils import hash_password
from core.errors import AppError
from core.time import now_cairo_iso
from database import get_db_cursor
from repositories.store import _use_postgres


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
    }


_CLINIC_STORE = _INITIAL_CLINIC_STATE()


def reset_clinic_store() -> None:
    global _CLINIC_STORE
    _CLINIC_STORE = _INITIAL_CLINIC_STATE()


_DEMO_USERS_SEEDED = False


def _ensure_demo_users_seeded() -> None:
    global _DEMO_USERS_SEEDED
    if _DEMO_USERS_SEEDED:
        return
    seed_users = _INITIAL_CLINIC_STATE()["users"].values()
    with get_db_cursor() as cur:
        for u in seed_users:
            cur.execute(
                """
                INSERT INTO users
                (user_id, email, phone, password_hash, full_name, role, patient_id, doctor_id, preferred_language, is_active, created_at)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (user_id) DO NOTHING
                """,
                (
                    u["user_id"],
                    u["email"].lower(),
                    u.get("phone"),
                    u["password_hash"],
                    u["full_name"],
                    u["role"],
                    u.get("patient_id"),
                    u.get("doctor_id"),
                    u.get("preferred_language", "ar"),
                    u.get("is_active", True),
                    u.get("created_at", now_cairo_iso()),
                ),
            )
    _DEMO_USERS_SEEDED = True


def _row_to_user(row: Dict[str, Any]) -> Dict[str, Any]:
    u = dict(row)
    if u.get("created_at") is not None and hasattr(u["created_at"], "isoformat"):
        u["created_at"] = u["created_at"].isoformat()
    if u.get("last_login_at") is not None and hasattr(u["last_login_at"], "isoformat"):
        u["last_login_at"] = u["last_login_at"].isoformat()
    return u


class ClinicRepository:
    @staticmethod
    def list_specialties() -> List[Dict[str, Any]]:
        return copy.deepcopy(_CLINIC_STORE["specialties"])

    @staticmethod
    def list_branches() -> List[Dict[str, Any]]:
        return copy.deepcopy(_CLINIC_STORE["branches"])

    @staticmethod
    def list_doctors(
        specialty_id: Optional[str] = None,
        branch_id: Optional[str] = None,
        search: Optional[str] = None,
    ) -> List[Dict[str, Any]]:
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
        _CLINIC_STORE["doctors"][doc_id] = doc
        return copy.deepcopy(doc)

    @staticmethod
    def add_doctor_review(doctor_id: str, patient_name: str, rating: int, comment: str) -> Dict[str, Any]:
        doc = _CLINIC_STORE["doctors"].get(doctor_id)
        if not doc:
            raise AppError(404, "DOCTOR_NOT_FOUND", f"Doctor '{doctor_id}' not found")
        review = {
            "review_id": f"rev_{uuid.uuid4().hex[:6]}",
            "patient_name": patient_name,
            "rating": rating,
            "comment": comment,
            "created_at": now_cairo_iso(),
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
            _ensure_demo_users_seeded()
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
            _ensure_demo_users_seeded()
            with get_db_cursor() as cur:
                cur.execute("SELECT * FROM users WHERE user_id = %s LIMIT 1", (user_id,))
                row = cur.fetchone()
                return _row_to_user(row) if row else None
        u = _CLINIC_STORE["users"].get(user_id)
        return copy.deepcopy(u) if u else None

    @staticmethod
    def list_users() -> List[Dict[str, Any]]:
        if _use_postgres():
            _ensure_demo_users_seeded()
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
            _ensure_demo_users_seeded()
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
        return copy.deepcopy(_CLINIC_STORE["rules_config"])

    @staticmethod
    def update_rule(rule_id: str, threshold: float, is_active: bool, reviewer_id: str) -> Dict[str, Any]:
        for rule in _CLINIC_STORE["rules_config"]:
            if rule["rule_id"] == rule_id:
                rule["threshold"] = threshold
                rule["is_active"] = is_active
                rule["reviewed_by"] = reviewer_id
                return copy.deepcopy(rule)
        raise AppError(404, "NOT_FOUND", f"Rule '{rule_id}' not found")

    @staticmethod
    def list_alerts(status: Optional[str] = None) -> List[Dict[str, Any]]:
        items = _CLINIC_STORE["alerts"]
        if status:
            items = [a for a in items if a["status"] == status]
        return copy.deepcopy(items)

    @staticmethod
    def add_alert(alert: Dict[str, Any]) -> Dict[str, Any]:
        item = {
            "alert_id": f"alt_{uuid.uuid4().hex[:6]}",
            "status": "open",
            "created_at": now_cairo_iso(),
            **alert,
        }
        _CLINIC_STORE["alerts"].insert(0, item)
        return copy.deepcopy(item)

    @staticmethod
    def resolve_alert(alert_id: str, status: str, reviewer_id: str) -> Dict[str, Any]:
        for a in _CLINIC_STORE["alerts"]:
            if a["alert_id"] == alert_id:
                a["status"] = status
                a["reviewer_id"] = reviewer_id
                a["resolved_at"] = now_cairo_iso()
                return copy.deepcopy(a)
        raise AppError(404, "NOT_FOUND", f"Alert '{alert_id}' not found")

    @staticmethod
    def list_review_queue(status: Optional[str] = None) -> List[Dict[str, Any]]:
        items = _CLINIC_STORE["review_queue"]
        if status:
            items = [i for i in items if i["review_status"] == status]
        return copy.deepcopy(items)

    @staticmethod
    def decide_review_item(item_id: str, decision: str, reviewer_id: str, edited_text: Optional[str] = None) -> Dict[str, Any]:
        for item in _CLINIC_STORE["review_queue"]:
            if item["item_id"] == item_id:
                if item["review_status"] != "pending":
                    raise AppError(409, "ALREADY_REVIEWED", "Item already reviewed")
                if edited_text:
                    item["preview_ar"] = edited_text
                item["review_status"] = "approved" if decision in ("approve", "edit") else "rejected"
                item["reviewed_by"] = reviewer_id
                item["reviewed_at"] = now_cairo_iso()
                return copy.deepcopy(item)
        raise AppError(404, "NOT_FOUND", f"Review item '{item_id}' not found")

    @staticmethod
    def add_review_item(item: Dict[str, Any]) -> Dict[str, Any]:
        rec = {
            "item_id": f"revq_{uuid.uuid4().hex[:6]}",
            "review_status": "pending",
            "created_at": now_cairo_iso(),
            **item,
        }
        _CLINIC_STORE["review_queue"].insert(0, rec)
        return copy.deepcopy(rec)

    @staticmethod
    def list_observations(patient_id: str) -> List[Dict[str, Any]]:
        return copy.deepcopy(_CLINIC_STORE["observations"].get(patient_id, []))
