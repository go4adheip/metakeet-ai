# METAKEET AI — Faster-Whisper STT Worker

Optional local Speech-to-Text microservice consumed by `backend/src/modules/voiceToText/voiceToText.service.js`.

## Setup

```powershell
cd backend/stt-worker
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --host 127.0.0.1 --port 8000
```

Set `FASTER_WHISPER_URL=http://localhost:8000` in `backend/.env`. When this worker is offline, the Node backend transparently uses the labeled `demo-fallback` mode.
