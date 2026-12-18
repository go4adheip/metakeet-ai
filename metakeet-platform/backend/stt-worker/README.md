# METAKEET AI — Faster-Whisper STT Worker

Standalone FastAPI Speech-to-Text microservice consumed by `metakeet-platform-api` via `STT_API_URL` and `STT_API_KEY`.

## Key Features
- **CPU INT8 Faster-Whisper:** Defaults to `WHISPER_MODEL_SIZE=tiny` (`compute_type=int8`) for low memory consumption; upgradeable to `base` or `small` via environment variables.
- **Anti-Hallucination & VAD:** Uses Silero VAD (`vad_filter=True`), `condition_on_previous_text=False`, `repetition_penalty=1.15`, and workplace `initial_prompt` vocabulary hints.
- **Non-Blocking Health Checks:** Runs transcription on FastAPI's threadpool so `/health` and `/` remain responsive during audio processing.
- **API Key Security:** Enforces `Authorization: Bearer <STT_API_KEY>` (or `X-API-Key`) on `/v1/audio/transcriptions` and `/extract` whenever `STT_API_KEY` is set.
- **Optional OCR (`ENABLE_OCR=false` by default):** Keeps RapidOCR unloaded to preserve RAM unless `ENABLE_OCR=true` is explicitly configured.
- **Honest Speaker Labeling:** Faster-Whisper does not perform speaker diarization; segments use `"Speaker"` (`speaker_diarization: false`) with no fabricated speaker labels.

## Endpoints
- `GET /` — Service metadata (public)
- `GET /health` — Health & active model status (public)
- `POST /v1/audio/transcriptions` — Multipart `file`, `language`, optional `prompt` (protected by `STT_API_KEY` when set)
- `POST /extract` — Multipart `frame` OCR when `ENABLE_OCR=true` (protected by `STT_API_KEY` when set)

## Local Testing
```powershell
cd metakeet-platform/backend/stt-worker
.\.venv\Scripts\Activate.ps1
$env:WHISPER_MODEL_SIZE="tiny"
$env:ENABLE_OCR="false"
$env:STT_API_KEY="local-test-secret"
python main.py
```

## Render Docker Deployment
Create a new **Web Service** on Render pointing to `https://github.com/go4adheip/metakeet-ai`:
- **Root Directory:** `metakeet-platform/backend/stt-worker`
- **Runtime:** `Docker`
- **Health Check Path:** `/health`
- **Environment Variables:**
  - `WHISPER_MODEL_SIZE=tiny` *(or `base` / `small` on higher-RAM instances)*
  - `WHISPER_DEVICE=cpu`
  - `WHISPER_COMPUTE_TYPE=int8`
  - `WHISPER_CPU_THREADS=2`
  - `ENABLE_OCR=false`
  - `PRELOAD_WHISPER_MODEL=true`
  - `STT_API_KEY=<generate strong random secret and match it in metakeet-platform-api>`
  - `MAX_UPLOAD_MB=50`
