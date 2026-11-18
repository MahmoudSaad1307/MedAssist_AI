# MedAssist AI: Medical Knowledge

The medical knowledge part of MedAssist AI, a healthcare assistant for patients and doctors in Egypt. It turns verified medical reference documents (WHO guidelines, national and society guidelines) into two things:

1. **A searchable knowledge base** that answers questions in Arabic and English and always shows where each answer came from.
2. **Patient education content** that is written only from those sources, then reviewed and approved by a doctor before any patient can see it.

It implements endpoints **N1–N10** of the MedAssist AI API contract (v0.1) and uses the shared services (LLM, embeddings, text-to-speech, approvals and audit log) that the rest of the team's work also relies on.

> **Synthetic data only.** No real patient information belongs in this system.

---

## What it does

**Document ingestion.** A PDF, DOCX or TXT document is uploaded with its title, organization, year, topic and language. In the background the system extracts the text page by page, splits it into overlapping passages, creates a multilingual embedding for each passage and stores everything in PostgreSQL with pgvector. Progress is visible through the document status: `uploaded → extracting → chunking → embedding → stored` (or `failed` with a reason).

**Multilingual search.** A question in Arabic or English is matched against the stored passages by meaning, not by keywords, so an Arabic question can find an English guideline. Every result carries its score, a relevance label (`high`, `medium`, `low`) and its source: document title, organization, year and page. If nothing reliable is found, the system says so instead of guessing.

**Grounded education content.** For a topic such as "hypertension", the system retrieves the relevant passages and asks the language model to write short, plain-language material using **only** those passages. The result includes a title, text, an image caption and alt text, and a transcript for audio, in Arabic and English. Every item stores the exact passages it was written from.

**Doctor review.** New content is `pending` and invisible to patients. A doctor sees the text next to its source passages and can approve, edit or reject it. Only approved content is returned to patients.

---

## Safety rules built into the design

- The AI never answers from its own knowledge. It only writes from retrieved source passages, and refuses when none are found (`NO_SOURCES_FOUND`).
- Every generated item stores its source passages so a doctor can check each claim.
- Patients can never read unapproved content (`CONTENT_NOT_APPROVED`).
- A document cannot be deleted while approved or pending content still cites it.
- AI calls and review decisions are recorded in an audit log.
- No diagnosis and no dosing advice. Patient content ends by telling the reader to ask their doctor.

---

## Pipeline

```
 Document (PDF / DOCX / TXT)
        │  N2  upload + metadata
        ▼
 Extract text by page → split into passages → multilingual embeddings
        │                                             │
        ▼                                             ▼
   knowledge_documents                     knowledge_chunks (pgvector)
                                                      │
              ┌───────────────────────────────────────┤
              ▼                                       ▼
   N1  Search (Arabic / English)           N9  Generate education content
       results + source + score                (only from retrieved passages)
                                                      │
                                                      ▼
                                           N10  Doctor review queue
                                                      │ approve / edit / reject
                                                      ▼
                                           N7 / N8  Patients see approved content
```

## Endpoints

| ID | Purpose |
|---|---|
| N1 | Search the knowledge base |
| N2 | Start processing an uploaded document |
| N3 | List documents and their status |
| N4 | Get one document's status |
| N5 | Delete a document and its vectors |
| N6 | Process a document again |
| N7 | List educational content |
| N8 | Get one educational content item |
| N9 | Generate educational content from sources |
| N10 | List content waiting for doctor review |
| Addition | `knowledge-answer`: a grounded answer with citations for the doctor assistant |

Shared services used: text to speech (S1), language model (S2), embeddings (S3), approvals (S4), audit log (S5), speech to text (S6). Details and everything added to or interpreted from the contract are in [CONTRACT_NOTES.md](CONTRACT_NOTES.md).

## Reference data

Documents are loaded from [`corpus/manifest.csv`](corpus/manifest.csv), which records each source's organization, year, identifier, licence and verification status. Only official publications with a known licence are used. Currently loaded:

| Document | Organization | Year |
|---|---|---|
| Guideline for the pharmacological treatment of hypertension in adults | WHO | 2021 |
| Classification of diabetes mellitus | WHO | 2019 |

The PDFs themselves are not stored in this repository (see the manifest for the source of each). [`REAL_DATA_GUIDE.md`](REAL_DATA_GUIDE.md) explains how a source is verified and how to load it. Retrieval quality is checked with the questions in [`corpus/golden_questions.json`](corpus/golden_questions.json).

## Tech stack

| Piece | Technology |
|---|---|
| API | Python, FastAPI |
| Database | PostgreSQL 16 + pgvector |
| Language model | Groq (`openai/gpt-oss-120b`) |
| Embeddings | Jina AI `jina-embeddings-v3` (1024 dimensions, Arabic and English) |
| Text to speech / speech to text | Groq Orpheus / Whisper |
| Tests | pytest, with fake AI providers (no keys needed) |

## Project structure

```
app/
  api/            routes: contract webhooks, page API, health and upload
  providers/      language model, embeddings, speech
  services/
    knowledge.py  search, documents, grounded answers      (N1–N6)
    ingestion.py  text extraction and chunking
    education.py  generation, review queue, retrieval      (N7–N10)
    gateway.py    shared services S1–S6
    audit.py      audit log
corpus/           source manifest and golden test questions
db/               migrations and demo data
scripts/          migrate, seed, ingest_corpus, verify_nourhan_api, check_setup
sample_data/      synthetic documents for testing
tests/            pytest suite
```

## Running it

Copy `.env.example` to `.env` and fill in the keys, start the database with `docker compose up -d`, then:

```
python scripts/migrate.py
python scripts/seed.py
uvicorn app.main:app --reload      # http://127.0.0.1:8000/docs
python -m pytest
```

To check the live API against the contract, run `python scripts/verify_nourhan_api.py`.
