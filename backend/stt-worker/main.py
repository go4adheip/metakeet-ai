from fastapi import FastAPI, File, Form, UploadFile
from faster_whisper import WhisperModel
import os
import tempfile

app = FastAPI(title="METAKEET AI Faster-Whisper STT Worker")

MODEL_SIZE = os.getenv("WHISPER_MODEL_SIZE", "medium")
DEVICE = os.getenv("WHISPER_DEVICE", "cpu")
COMPUTE_TYPE = os.getenv("WHISPER_COMPUTE_TYPE", "int8")

_model = None


def get_model():
    global _model
    if _model is None:
        _model = WhisperModel(MODEL_SIZE, device=DEVICE, compute_type=COMPUTE_TYPE)
    return _model


@app.get("/health")
def health():
    return {
        "status": "ok",
        "model": MODEL_SIZE,
        "device": DEVICE,
        "compute_type": COMPUTE_TYPE,
    }


@app.post("/v1/audio/transcriptions")
async def transcribe(
    file: UploadFile = File(...),
    language: str = Form("en"),
):
    suffix = os.path.splitext(file.filename or "audio.webm")[1] or ".webm"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(await file.read())
        tmp_path = tmp.name

    try:
        model = get_model()
        segments_iter, info = model.transcribe(tmp_path, language=language, beam_size=5)
        segments = []
        full_text = []
        for seg in segments_iter:
            text = seg.text.strip()
            full_text.append(text)
            segments.append(
                {
                    "start": round(seg.start, 2),
                    "end": round(seg.end, 2),
                    "speaker": "Speaker",
                    "text": text,
                }
            )
        return {
            "language": info.language,
            "duration": info.duration,
            "text": " ".join(full_text),
            "segments": segments,
        }
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
