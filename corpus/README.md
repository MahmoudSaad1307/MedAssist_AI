# Medical Knowledge Evaluation Corpus

This directory defines a small, reproducible evaluation set for `scripts/evaluate_knowledge.py`:

- `manifest.csv`: Verified WHO source metadata (`ISBN 978-92-4-003398-6` and `ISBN 978-92-4-151570-2`). Download the PDFs from the listed official WHO / NCBI Bookshelf pages before running live evaluation.
- `golden_questions.json`: Grounded answerable queries, off-topic refusals (`must_decline`), unsupported medical refusals (`medical_unsupported`), and education generation topics (`education_topics`).

## Running Live Evaluation

Requires a running gateway, ingested WHO documents, and configured `EMBEDDING_API_KEY` + `LLM_API_KEY`:

```bash
python scripts/evaluate_knowledge.py \
  --base-url http://127.0.0.1:8000 \
  --doctor-email <doctor-email> \
  --doctor-password <doctor-password> \
  --include-generate
```
