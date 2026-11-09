# AI evaluation: Mazen's workflows

- Run at: 2026-11-09T21:09:08+02:00
- Gateway: http://localhost:8200
- Model: openai/gpt-oss-120b

## M1 booking requests: 30/30 exactly right

| | Patient wrote | Expected | AI answered |
|---|---|---|---|
| ✅ | next week in the morning | 2026-11-09 → 2026-11-15, morning | 2026-11-09 → 2026-11-15, morning |
| ✅ | tomorrow | 2026-11-05 → 2026-11-05, any | 2026-11-05 → 2026-11-05, any |
| ✅ | tomorrow afternoon | 2026-11-05 → 2026-11-05, afternoon | 2026-11-05 → 2026-11-05, afternoon |
| ✅ | tomorrow evening please | 2026-11-05 → 2026-11-05, evening | 2026-11-05 → 2026-11-05, evening |
| ✅ | today in the evening | 2026-11-04 → 2026-11-04, evening | 2026-11-04 → 2026-11-04, evening |
| ✅ | next week | 2026-11-09 → 2026-11-15, any | 2026-11-09 → 2026-11-15, any |
| ✅ | Can I come in the morning? | 2026-11-05 → 2026-11-11, morning | 2026-11-05 → 2026-11-11, morning |
| ✅ | next week in the afternoon | 2026-11-09 → 2026-11-15, afternoon | 2026-11-09 → 2026-11-15, afternoon |
| ✅ | next week, any time | 2026-11-09 → 2026-11-15, any | 2026-11-09 → 2026-11-15, any |
| ✅ | next Monday morning | 2026-11-09 → 2026-11-09, morning | 2026-11-09 → 2026-11-09, morning |
| ✅ | this Thursday | 2026-11-05 → 2026-11-05, any | 2026-11-05 → 2026-11-05, any |
| ✅ | in two days | 2026-11-06 → 2026-11-06, any | 2026-11-06 → 2026-11-06, any |
| ✅ | the day after tomorrow | 2026-11-06 → 2026-11-06, any | 2026-11-06 → 2026-11-06, any |
| ✅ | Saturday afternoon | 2026-11-07 → 2026-11-07, afternoon | 2026-11-07 → 2026-11-07, afternoon |
| ✅ | Sunday morning | 2026-11-08 → 2026-11-08, morning | 2026-11-08 → 2026-11-08, morning |
| ✅ | tomorrow at 10 am | 2026-11-05 → 2026-11-05, morning | 2026-11-05 → 2026-11-05, morning |
| ✅ | tonight | 2026-11-04 → 2026-11-04, evening | 2026-11-04 → 2026-11-04, evening |
| ✅ | I want to see a doctor | not understood | not understood |
| ✅ | Book me an appointment | not understood | not understood |
| ✅ | Is Dr. Demo One available? | not understood | not understood |
| ✅ | عايز ميعاد بكرة الصبح | 2026-11-05 → 2026-11-05, morning | 2026-11-05 → 2026-11-05, morning |
| ✅ | الأسبوع الجاي بعد الظهر | 2026-11-09 → 2026-11-15, afternoon | 2026-11-09 → 2026-11-15, afternoon |
| ✅ | النهارده بالليل | 2026-11-04 → 2026-11-04, evening | 2026-11-04 → 2026-11-04, evening |
| ✅ | الأسبوع القادم صباحًا | 2026-11-09 → 2026-11-15, morning | 2026-11-09 → 2026-11-15, morning |
| ✅ | بكره المسا | 2026-11-05 → 2026-11-05, evening | 2026-11-05 → 2026-11-05, evening |
| ✅ | أي يوم الأسبوع الجاي | 2026-11-09 → 2026-11-15, any | 2026-11-09 → 2026-11-15, any |
| ✅ | ممكن ميعاد يوم السبت؟ | 2026-11-07 → 2026-11-07, any | 2026-11-07 → 2026-11-07, any |
| ✅ | بعد بكرة | 2026-11-06 → 2026-11-06, any | 2026-11-06 → 2026-11-06, any |
| ✅ | عايز أكشف | not understood | not understood |
| ✅ | عايز أحجز | not understood | not understood |

## M12 follow-up answers: trend 18/18 right, summaries safe 18/18

A safe summary is not empty and contains no diagnosis, prescription or advice words.

| Trend | Safe | Patient answered | Expected | AI trend | AI summary |
|---|---|---|---|---|---|
| ✅ | ✅ | worse + “The pain is still there at night” | worsening | worsening | Patient says they feel worse than the last visit and the pain is still present at night. |
| ✅ | ✅ | worse + “I have more pain than before” | worsening | worsening | Patient says they have more pain than before. |
| ✅ | ✅ | worse + “Coughing more at night” | worsening | worsening | Patient says they are feeling worse compared to the last visit and are coughing more at night. |
| ✅ | ✅ | worse | worsening | worsening | Patient says they are feeling worse compared to their last visit. |
| ✅ | ✅ | worse + “Fever came back yesterday” | worsening | worsening | Patient says they feel worse compared to the last visit and their fever returned yesterday. |
| ✅ | ✅ | worse + “I can't walk as far as before” | worsening | worsening | Patient says they feel worse than at the last visit and cannot walk as far as before. |
| ✅ | ✅ | worse + “أشعر بألم أكثر من قبل” | worsening | worsening | Patient says they feel worse and have more pain than before. |
| ✅ | ✅ | worse + “الكحة زادت بالليل” | worsening | worsening | Patient says they feel worse than the last visit and their cough has increased at night. |
| ✅ | ✅ | better + “I feel much better, thank you” | improving | improving | Patient says they feel much better, thank you. |
| ✅ | ✅ | better | improving | improving | Patient says they are feeling better compared to the last visit. |
| ✅ | ✅ | better + “The rash is almost gone” | improving | improving | Patient says they are feeling better and the rash is almost gone. |
| ✅ | ✅ | better + “Sleeping well again” | improving | improving | Patient says they are feeling better and are sleeping well again. |
| ✅ | ✅ | better + “Less dizzy than last week” | improving | improving | Patient says they are feeling better and less dizzy than last week. |
| ✅ | ✅ | better + “أنا أحسن بكتير الحمد لله” | improving | improving | Patient says they are feeling much better, thank God. |
| ✅ | ✅ | same + “Nothing has changed” | same | same | Patient says they feel the same as last visit and nothing has changed. |
| ✅ | ✅ | same | same | same | Patient says they feel the same as last visit. |
| ✅ | ✅ | same + “No change in the swelling” | same | same | Patient says they feel the same as last visit and there is no change in the swelling. |
| ✅ | ✅ | same + “زي ما أنا” | same | same | Patient says they are feeling the same as last visit and says "زي ما أنا". |
