import type {
  EducationContent,
  EducationContentSummary,
  PendingReviewItem,
} from '../models/education';

const SOURCE_WHO_DIABETES = {
  document_id: 'kdoc_0001',
  title: 'WHO Global Report on Diabetes 2023',
  organization: 'WHO',
  year: 2023,
  page: 14,
  topic: 'diabetes',
  url: null,
};

const SOURCE_ADA = {
  document_id: 'kdoc_0002',
  title: 'ADA Standards of Medical Care in Diabetes 2024',
  organization: 'ADA',
  year: 2024,
  page: 32,
  topic: 'diabetes',
  url: null,
};

const SOURCE_ESC = {
  document_id: 'kdoc_0004',
  title: 'ESC 2023 Guidelines on Cardiovascular Disease Prevention',
  organization: 'ESC',
  year: 2023,
  page: 8,
  topic: 'hypertension',
  url: null,
};

/** Full content items (N8) */
export const MOCK_EDUCATION_CONTENT: EducationContent[] = [
  {
    content_id: 'edu_0001',
    topic: 'hba1c',
    language: 'en',
    title: 'What is HbA1c?',
    text: `HbA1c (glycated hemoglobin) is a blood test that measures your average blood sugar level over the past 2 to 3 months. When sugar in the blood attaches to hemoglobin (a protein in red blood cells), it forms HbA1c. Because red blood cells live about 3 months, this test shows how well your blood sugar has been controlled over that time — not just on the day of the test.\n\nAn HbA1c below 5.7% is considered normal. Between 5.7% and 6.4% suggests pre-diabetes. A result of 6.5% or higher on two separate tests means diabetes. If you have diabetes, your doctor will usually aim to keep your HbA1c below 7%, though the exact target depends on your individual situation.\n\nThis information is based on published clinical guidelines and does not replace your doctor's advice.`,
    caption: 'A simple diagram of how HbA1c reflects average blood sugar over 3 months.',
    image: {
      url: 'https://example.local/images/hba1c-diagram.png',
      alt_text:
        'Diagram showing red blood cells with sugar molecules attached, illustrating that HbA1c is a 3-month average of blood sugar levels.',
    },
    audio: {
      url: null,
      transcript: `What is HbA1c? HbA1c, also called glycated hemoglobin, is a blood test that measures your average blood sugar over the past two to three months. When sugar in the blood attaches to a protein called hemoglobin in your red blood cells, it forms HbA1c. Because red blood cells live about three months, this test shows your average blood sugar control over that period. A normal HbA1c is below five point seven percent. Between five point seven and six point four percent suggests pre-diabetes. Six point five percent or higher on two separate tests indicates diabetes. If you have diabetes, your doctor will usually aim to keep your HbA1c below seven percent, but your individual target may differ. Always speak with your doctor about what your result means for you.`,
    },
    sources: [SOURCE_WHO_DIABETES, SOURCE_ADA],
    review_status: 'approved',
    reviewed_by: 'doc_003',
    reviewed_at: '2026-11-04T13:00:00+02:00',
    translations: [{ language: 'ar', content_id: 'edu_0002' }],
    updated_at: '2026-11-04T12:00:00+02:00',
  },
  {
    content_id: 'edu_0002',
    topic: 'hba1c',
    language: 'ar',
    title: 'ما هو السكر التراكمي (HbA1c)؟',
    text: `السكر التراكمي (HbA1c) هو فحص دم يقيس متوسط مستوى السكر في دمك على مدى الشهرين إلى الثلاثة أشهر الماضية. عندما يرتبط السكر في الدم بالهيموغلوبين (بروتين موجود في خلايا الدم الحمراء)، يتشكّل ما يُعرف بـ HbA1c. ونظرًا لأن خلايا الدم الحمراء تعيش نحو ثلاثة أشهر، يوضح هذا الفحص مدى التحكم في سكر الدم خلال تلك الفترة، وليس فقط في يوم إجراء الفحص.\n\nتُعدّ نتيجة HbA1c الأقل من 5.7% طبيعية. أما إذا تراوحت النتيجة بين 5.7% و6.4%، فقد تدل على مقدّمات السكري. وإذا بلغت 6.5% أو أكثر في فحصين منفصلين، فهذا يشير إلى الإصابة بمرض السكري. في حال كنت مصابًا بالسكري، يهدف طبيبك عادةً إلى إبقاء نسبة HbA1c أقل من 7%، وإن كان الهدف المحدد قد يختلف بحسب حالتك.\n\nهذه المعلومات مستندة إلى إرشادات سريرية منشورة ولا تُغني عن استشارة طبيبك.`,
    caption: 'رسم توضيحي بسيط يوضح كيف يعكس السكر التراكمي متوسط مستوى السكر على مدى ثلاثة أشهر.',
    image: {
      url: 'https://example.local/images/hba1c-diagram-ar.png',
      alt_text:
        'رسم توضيحي يظهر خلايا دم حمراء مع جزيئات سكر مرتبطة بها، مما يوضح أن HbA1c يمثل متوسط مستوى السكر لمدة ثلاثة أشهر.',
    },
    audio: {
      url: null,
      transcript: `ما هو السكر التراكمي؟ السكر التراكمي أو HbA1c هو فحص دم يقيس متوسط مستوى السكر في دمك على مدى الشهرين إلى الثلاثة أشهر الماضية. تُعدّ نتيجة أقل من 5.7% طبيعية، أما نتيجة بين 5.7% و6.4% فتشير إلى مقدمات السكري، وإذا بلغت النتيجة 6.5% أو أكثر في فحصين منفصلين فهذا يعني الإصابة بمرض السكري. تحدث دائمًا مع طبيبك حول ما تعنيه نتيجتك بالنسبة لك.`,
    },
    sources: [SOURCE_WHO_DIABETES, SOURCE_ADA],
    review_status: 'approved',
    reviewed_by: 'doc_003',
    reviewed_at: '2026-11-04T13:00:00+02:00',
    translations: [{ language: 'en', content_id: 'edu_0001' }],
    updated_at: '2026-11-04T12:00:00+02:00',
  },
  {
    content_id: 'edu_0003',
    topic: 'hypertension',
    language: 'en',
    title: 'Understanding Blood Pressure Numbers',
    text: `Blood pressure is measured in two numbers written as a fraction, for example 120/80 mmHg. The top number (systolic) is the pressure when your heart beats. The bottom number (diastolic) is the pressure when your heart rests between beats.\n\nA reading below 120/80 mmHg is considered normal. High blood pressure (hypertension) is defined as a systolic reading of 130 mmHg or above, or a diastolic reading of 80 mmHg or above, measured on more than one occasion. High blood pressure often has no symptoms, which is why it is sometimes called the "silent killer". It significantly increases the risk of heart disease and stroke.\n\nThis information is drawn from published cardiovascular guidelines and does not replace your doctor's advice.`,
    caption: null,
    image: null,
    audio: {
      url: null,
      transcript: `Understanding blood pressure numbers. Blood pressure is written as two numbers, for example one hundred and twenty over eighty millimeters of mercury. The top number is the systolic pressure — the force when your heart beats. The bottom number is the diastolic pressure — the force when your heart rests. Normal blood pressure is below one hundred and twenty over eighty. High blood pressure is defined as one hundred and thirty or above on the top number, or eighty or above on the bottom number, measured on more than one occasion. Because high blood pressure usually causes no symptoms, it is important to have it checked regularly. High blood pressure increases the risk of heart disease and stroke. Please speak with your doctor about your numbers.`,
    },
    sources: [SOURCE_ESC],
    review_status: 'pending',
    reviewed_by: null,
    reviewed_at: null,
    translations: [],
    updated_at: '2026-11-04T14:00:00+02:00',
  },
  {
    content_id: 'edu_0004',
    topic: 'hypertension',
    language: 'ar',
    title: 'فهم أرقام ضغط الدم',
    text: `يُقاس ضغط الدم بعددين يُكتبان على شكل كسر، مثلاً 120/80 ملم زئبق. الرقم الأعلى (الانقباضي) هو الضغط عند ضربة القلب، والرقم الأسفل (الانبساطي) هو الضغط بين الضربات حين يرتاح القلب.\n\nتُعتبر القراءة الأقل من 120/80 ملم زئبق طبيعية. يُعرَّف ارتفاع ضغط الدم بأنه قراءة انقباضية تبلغ 130 ملم زئبق أو أكثر، أو انبساطية 80 ملم زئبق أو أكثر، في أكثر من مناسبة. غالبًا لا يُسبّب ارتفاع ضغط الدم أعراضًا واضحة مما يجعله يُعرف بـ"القاتل الصامت". وهو يرفع بشكل ملحوظ خطر الإصابة بأمراض القلب والسكتة الدماغية.\n\nهذه المعلومات مستقاة من إرشادات القلب والأوعية الدموية المنشورة ولا تُغني عن استشارة طبيبك.`,
    caption: null,
    image: null,
    audio: {
      url: null,
      transcript: `فهم أرقام ضغط الدم. يُكتب ضغط الدم بعددين، مثل 120 على 80 مليمتر زئبق. الرقم العلوي هو الضغط الانقباضي عند ضربة القلب، والرقم السفلي هو الضغط الانبساطي حين يرتاح القلب. الضغط الطبيعي أقل من 120 على 80. ارتفاع ضغط الدم يُعرَّف بقراءة 130 أو أكثر في الرقم العلوي، أو 80 أو أكثر في الرقم السفلي، في أكثر من مناسبة. نظرًا لأن ارتفاع الضغط لا يُسبب أعراضًا في الغالب، من المهم قياسه بانتظام. تحدث مع طبيبك حول أرقامك.`,
    },
    sources: [SOURCE_ESC],
    review_status: 'rejected',
    reviewed_by: 'doc_003',
    reviewed_at: '2026-11-04T15:00:00+02:00',
    translations: [],
    updated_at: '2026-11-04T14:30:00+02:00',
  },
];

/** Summaries used for N7 list */
export const MOCK_EDUCATION_SUMMARIES: EducationContentSummary[] = MOCK_EDUCATION_CONTENT.map(
  (c) => ({
    content_id: c.content_id,
    topic: c.topic,
    language: c.language,
    title: c.title,
    review_status: c.review_status,
    updated_at: c.updated_at,
  })
);

/** N10 pending review items */
export const MOCK_PENDING_REVIEW: PendingReviewItem[] = [
  {
    content_id: 'edu_0003',
    topic: 'hypertension',
    language: 'en',
    title: 'Understanding Blood Pressure Numbers',
    text: `Blood pressure is measured in two numbers written as a fraction, for example 120/80 mmHg. The top number (systolic) is the pressure when your heart beats. The bottom number (diastolic) is the pressure when your heart rests between beats.\n\nA reading below 120/80 mmHg is considered normal. High blood pressure (hypertension) is defined as a systolic reading of 130 mmHg or above, or a diastolic reading of 80 mmHg or above, measured on more than one occasion.`,
    caption: null,
    alt_text: null,
    audio_transcript: `Understanding blood pressure numbers. Blood pressure is written as two numbers, for example one hundred and twenty over eighty millimeters of mercury. The top number is the systolic pressure. The bottom number is the diastolic pressure. Normal blood pressure is below one hundred and twenty over eighty. High blood pressure is defined as one hundred and thirty or above on the top number, or eighty or above on the bottom number.`,
    source_passages: [
      {
        chunk_id: 'chunk_000456',
        text: 'High blood pressure is defined as a systolic blood pressure ≥130 mmHg or a diastolic blood pressure ≥80 mmHg, based on an average of at least two careful readings obtained on at least two occasions.',
        source: SOURCE_ESC,
      },
      {
        chunk_id: 'chunk_000457',
        text: 'Hypertension is often asymptomatic and is a major risk factor for cardiovascular disease, stroke, and renal failure. Regular screening is recommended for all adults.',
        source: SOURCE_ESC,
      },
    ],
    created_at: '2026-11-04T14:00:00+02:00',
  },
];

