# ClarifAI — Full-stack starter implementation

A runnable full-stack MVP based on the supplied ClarifAI specification.

## Stack
- React + Vite + Tailwind CSS
- FastAPI + SQLAlchemy + SQLite
- JWT authentication with Argon2 password hashing
- Optional OpenAI-compatible LLM integration
- Sentence Transformers embeddings (optional dependency)
- PyMuPDF document extraction
- Flower FedAvg starter plus pairwise-mask secure-aggregation / Gaussian-DP prototype
- Redis pub/sub for multi-worker WebSocket fan-out (optional)
- SMTP email verification and password-reset delivery (configurable)
- Multilingual sentence embeddings and LLM-based translation / grounded RAG answers (optional AI services)

## Requirements
- Python 3.10+
- Node.js 18+

## Run backend
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
uvicorn app.main:app --reload
```
API docs: http://127.0.0.1:8000/docs

## Run frontend
```bash
cd frontend
npm install
npm run dev
```
Open the URL printed by Vite (normally http://localhost:5173).

## Open the built prototype with one server
Build the frontend once, then start only FastAPI from the backend directory:
```powershell
cd frontend
npm run build
cd ..\backend
..\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8000
```
Open http://127.0.0.1:8000. FastAPI serves the built frontend and API together; keep that single server process running while using the prototype. The Vite development workflow above remains available for frontend development.

## Optional AI configuration
Set `LLM_API_KEY`, `LLM_BASE_URL`, and `LLM_MODEL` in `backend/.env`.
The app remains usable without an LLM key; it uses a transparent rule-based fallback.
Do not put secrets in frontend environment variables.

### Meaning Radar provider configuration

Meaning Radar uses the authenticated `POST /api/meaning-radar/analyze` endpoint. Configure either:

- **Ollama:** set `AMBIGUITY_PROVIDER=ollama`, `OLLAMA_BASE_URL=http://127.0.0.1:11434`, and `OLLAMA_MODEL` to an installed model name.
- **OpenAI-compatible:** set `AMBIGUITY_PROVIDER=openai-compatible`, `LLM_BASE_URL`, `LLM_MODEL`, and (when required by the endpoint) `LLM_API_KEY`.
- **Automatic selection:** `AMBIGUITY_PROVIDER=auto` prefers a configured local Ollama model. A remote OpenAI-compatible provider is used only when the user explicitly enables the external-provider option for that analysis or rewrite. With no permitted provider, the API reports `analysis_status=fallback`.

The local fallback uses a small set of transparent high-precision linguistic patterns. It is not equivalent to LLM reasoning and can miss ambiguous sentences. The API validates model output and falls back safely for provider/network/format failures; confidence values are estimates, not calibrated probabilities. Input is limited to 10,000 characters, provider timeouts are configurable, and Meaning Radar does not log or persist submitted text by default.

### Context-aware chat review and rewriting

Normal Chats and Private Chats analyze drafts as users type, can optionally include recent conversation context, and can request a suggested rewrite for a selected interpretation. Conversation context can be disabled per draft. A remote provider receives the draft and only the permitted recent context after the user enables external processing. Rewrites are suggestions: the user must explicitly use or edit the suggestion, then separately confirm before the message is sent. No message is sent directly through the former REST or WebSocket send paths.

Interpretation corrections are stored only after the user checks the explicit consent option and confirms anonymization. Email addresses, URLs, and phone numbers are redacted; corrections are available as JSONL at `/api/meaning-radar/corrections/export` for human review, not automatic retraining.

### Local simulated ambiguity training

The separate PyTorch FedAvg training implementation is in `backend/federated/training.py`. Install `backend/requirements-fl.txt`, then from `backend/federated` run:

```powershell
python train_ambiguity.py --data ambiguity_training.csv --clients 3 --rounds 5
```

This creates `federated_ambiguity.pt` in the current directory. The bundled CSV is a small illustrative development fixture, not a representative benchmark; see `backend/federated/README.md` for validation, export, and simulation limitations. This training path is separate from real-time LLM inference and does not claim coverage of all sentences.

## Important implementation notes
This is an integrated hackathon prototype, not a production-certified system. It includes working authentication, persisted chats, ambiguity analysis, intent passports, semantic checks, study exercises/progress, PDF text extraction, user preferences, and a simulated FL round. Real-time WebSockets, end-to-end encryption, production email verification/password reset delivery, secure aggregation, differential privacy, and validated multilingual model quality require additional infrastructure and testing. Federated learning is explicitly marked as a simulation.

### Study dashboard and practice

The Overview dashboard summarizes the signed-in user's study history with a seven-day accuracy graph, category accuracy, recent sessions, and feedback acceptance. Study Mode can create randomized quizzes from the built-in question bank and save scores to the existing study history. AI flashcards are generated from a topic or notes using the configured ambiguity provider; remote-provider use requires the user's explicit consent in the UI, while a configured local Ollama provider can be used without sending the study material externally.

The study APIs are `POST /api/study/quiz`, `POST /api/study/flashcards`, and `GET /api/study/progress`. Flashcard generation requires an available provider configured through the existing `AMBIGUITY_PROVIDER`/Ollama or OpenAI-compatible settings. No new database tables or migrations are required.

Before deployment:
- Set a strong unique `SECRET_KEY`.
- Use PostgreSQL and HTTPS.
- Configure CORS for your real frontend domain.
- Add rate limiting, email delivery, backups, malware scanning and observability.
- Review privacy/legal requirements and obtain explicit FL consent.


## Advanced additions in this edition

- **Real-time messaging:** WebSocket endpoint `/ws/chats/{chat_id}` distributes updates; client-originated sends use REST review and confirmation routes, and the WebSocket rejects direct sends. The in-memory room hub is single-process only; multi-worker deployment needs Redis pub/sub.
- **Sentence embeddings:** install `backend/requirements-ai.txt`; `/api/semantic/embed` creates Sentence Transformer embeddings and `/api/semantic/steer` computes `v + alpha*(target-v)`. Vector interpolation does not create readable text.
- **Chunked PDF retrieval:** after upload, call `POST /api/documents/{id}/index`, then `POST /api/documents/{id}/rag` with `{"content":"question"}`. Results include page/chunk references. The MVP returns evidence passages, not fabricated generated answers.
- **Federated training:** `backend/federated/` contains Flower FedAvg server and PyTorch clients using local CSV files. This is actual parameter aggregation, separate from the in-app simulation. Secure aggregation, differential privacy, TLS and client authentication are not implemented.
- **Evaluation:** `/api/evaluation/summary` reports actual user study activity and feedback, not benchmark model accuracy.

Production hardening still required: short-lived WebSocket tickets (the browser currently passes JWT in query string), Redis for multi-worker messaging, TLS, rate limits, secure aggregation, differential privacy/privacy accounting, client authentication, document malware scanning, email verification/reset delivery, backups and independent security review.

## New advanced features in this hackathon edition

### 1. Pairwise-mask secure aggregation + differential privacy demo
- `POST /api/federated/secure-dp-demo` (requires login and explicit FL opt-in) runs a three-client demonstration using pairwise masks. Masks cancel when the server sums masked updates, so the aggregator receives the sum rather than each clear update.
- Each client update is L2-clipped before masking; a Gaussian noise mechanism is applied to the aggregate.
- The response reports the illustrative single-release Gaussian bound and important limitations.
- **Security boundary:** this is an educational prototype, not an audited SecAgg+ implementation. Pairwise keys are pre-shared in the demo; there is no authenticated key exchange, dropout recovery, malicious-client defence, secure enclave, or formal privacy accountant. Do not claim production security or a complete end-to-end epsilon guarantee.

### 2. Redis-backed multi-server WebSockets
- Set `REDIS_URL=redis://localhost:6379/0` and install `redis` (included in `requirements.txt`).
- All app workers publish messages to `clarifai:chat:<chat_id>`; each worker relays events to its local WebSocket connections. Without Redis, the app transparently falls back to single-process in-memory delivery.
- Run Redis locally with Docker: `docker run --rm -p 6379:6379 redis:7-alpine`.

### 3. Grounded LLM answers for document RAG
- `/api/documents/{id}/rag` now retrieves chunks and asks the configured OpenAI-compatible chat-completions endpoint to answer strictly from those passages, with page citations.
- Set `LLM_API_KEY`, `LLM_BASE_URL`, and `LLM_MODEL`. If the LLM is unavailable or not configured, the API returns the retrieved evidence as an extractive fallback and identifies the fallback method.
- Never treat an LLM citation as proof by itself; verify it against the retrieved page text.

### 4. Email verification and password reset
- Configure SMTP variables in `.env`: `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD`, `SMTP_FROM`, `SMTP_USE_TLS`, and `PUBLIC_BACKEND_URL`.
- Registration sends a verification email when SMTP is configured. Resend: `POST /api/auth/resend-verification`; link handler: `GET /api/auth/verify-email?token=...`.
- Password reset: `POST /api/auth/forgot-password` with `{ "email": "..." }`, then frontend `/reset-password?token=...` posts to `/api/auth/reset-password`.
- Set `REQUIRE_EMAIL_VERIFICATION=true` to block login until verified. Tokens are random, stored as SHA-256 hashes, single-use and time-limited. Configure a real SMTP provider before enabling this setting.

### 5. Multilingual AI and semantic validation
- User language preference is used as the target language for RAG answers. `POST /api/ai/translate` translates arbitrary text using the configured LLM.
- RAG and semantic embedding endpoints use `sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2` for cross-lingual similarity; `POST /api/ai/semantic-validate` compares original/candidate text using `intfloat/multilingual-e5-small` and checks possible negation and number/date changes.
- Install `backend/requirements-ai.txt` to enable multilingual embeddings. This is a screening tool, not a guarantee of semantic equivalence; human review is required.

### Environment setup
Copy `.env.example` to `.env`, then set a long random `SECRET_KEY`. For local development, SMTP and Redis can remain disabled; the app will use documented fallbacks. Configure LLM and SMTP credentials only on the backend. Do not commit `.env` or secrets.

### Hackathon demo checklist
1. Start Redis, backend and frontend.
2. Configure LLM credentials and SMTP test account.
3. Register and verify a test user; test password reset.
4. Open two browser sessions on separate backend workers and verify chat fan-out.
5. Upload a PDF and ask a question; confirm page citations against the PDF.
6. Opt in to FL and run secure/DP demo; explain the stated prototype limitations honestly.
7. Test English/Kannada/Hindi answer language and compare semantic validation warnings.
