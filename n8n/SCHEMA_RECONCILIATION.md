# Schema reconciliation — UNTESTED / requires Person 1 confirmation

The assignment (Marwan, PDF pp. 3–4) names shared data concepts/tables `documents` and `observations`, owned by Person 1 (Mahmoud). This package deliberately does **not** create, alter, or write to either relation. The package uses namespaced relations to prevent `CREATE TABLE IF NOT EXISTS` from silently accepting an incompatible table owned by another contributor.

| Marwan package relation | Kind | Logical relationship to shared assignment data | Ownership / action |
|---|---|---|---|
| `medical_documents` | Table | Marwan's document-processing record, conceptually maps to the shared `documents` concept | Marwan-owned proposal; no implicit synchronization with `documents` |
| `medical_document_text` | Table | Immutable extracted source text keyed by Marwan `document_id` | Marwan-owned proposal |
| `lab_extraction_results` | Table | Original extracted lab result/evidence rows before doctor review | Marwan-owned proposal |
| `lab_review_state` | Table | Current review state and verified values | Marwan-owned proposal; approval semantics require Karim confirmation |
| `lab_review_decisions` | Append-only table | Review audit/history rows; deliberately excludes clinical values | Marwan-owned proposal |
| `lab_validated_observations` | View | Validated, dated, unit-bearing observations projected from reviewed lab results; logical feed to shared `observations` | Marwan-owned view; does not create or mutate `observations` |
| `lab_explanation_drafts` | Table | Bilingual explanation drafts and approval metadata | Marwan-owned proposal; Karim approval gate required |

## What Mahmoud must confirm before migration or integration

1. The actual columns, primary keys, patient foreign keys, constraints and ownership of the shared `documents` and `observations` tables.
2. Whether `medical_documents` should remain a separate workflow table or become an adapter/staging table that writes to the shared `documents` table through a reviewed migration.
3. The canonical mapping from `lab_validated_observations` to shared `observations` columns (patient/document/result IDs, test key, value, unit, reference bounds, observation date, status) and whether the shared table expects inserts or a view/adapter.
4. Whether `patient_id` and `document_id` can be referenced by foreign keys, and who owns those migrations.
5. Whether `report_date` is the correct source for `observed_on`, including timezone/date-only rules.

## Safety / migration notes

- Do not rename these relations back to `documents` or `observations` until Mahmoud explicitly approves the mapping and migration plan.
- The `CREATE TABLE IF NOT EXISTS medical_documents` statement now cannot silently accept Person 1's `documents` table with a different schema.
- `lab_validated_observations` is intentionally prefixed to avoid colliding with a shared `validated_observations` view or table. It is the only observations-facing relation created here.
- All SQL in `schema.sql`, `seed.sql`, and per-workflow `.sql` files must be reviewed and executed against a disposable synthetic database before integration. SQL execution has not been run in this environment.
