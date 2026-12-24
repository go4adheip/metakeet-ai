from contextlib import asynccontextmanager
import gc
import hmac
import io
import os
import re
import shutil
import subprocess
import tempfile
import threading
from typing import Optional
import wave

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from faster_whisper import WhisperModel
from starlette.concurrency import run_in_threadpool

MODEL_SIZE = os.getenv("WHISPER_MODEL_SIZE", "base").strip() or "base"
FALLBACK_MODEL_SIZE = os.getenv("WHISPER_FALLBACK_MODEL_SIZE", "tiny").strip() or "tiny"
DEVICE = os.getenv("WHISPER_DEVICE", "cpu").strip() or "cpu"
COMPUTE_TYPE = os.getenv("WHISPER_COMPUTE_TYPE", "int8").strip() or "int8"
CPU_THREADS = max(1, int(os.getenv("WHISPER_CPU_THREADS", "2")))
VAD_THRESHOLD = float(os.getenv("WHISPER_VAD_THRESHOLD", "0.25"))
VAD_MIN_SILENCE_MS = int(os.getenv("WHISPER_VAD_MIN_SILENCE_MS", "500"))
VAD_SPEECH_PAD_MS = int(os.getenv("WHISPER_VAD_SPEECH_PAD_MS", "400"))
NO_SPEECH_THRESHOLD = float(os.getenv("WHISPER_NO_SPEECH_THRESHOLD", "0.70"))
LOG_PROB_THRESHOLD = float(os.getenv("WHISPER_LOG_PROB_THRESHOLD", "-1.20"))
SEGMENT_MAX_NO_SPEECH_PROB = float(os.getenv("WHISPER_MAX_NO_SPEECH_PROB", "0.75"))
SEGMENT_MIN_AVG_LOGPROB = float(os.getenv("WHISPER_MIN_AVG_LOGPROB", "-1.25"))
MAX_GAIN_LINEAR = 15.85  # +24 dB cap so room silence is never over-amplified
ENABLE_OCR = os.getenv("ENABLE_OCR", "false").strip().lower() in {"1", "true", "yes"}
PRELOAD_WHISPER_MODEL = (
    os.getenv("PRELOAD_WHISPER_MODEL", "false").strip().lower() in {"1", "true", "yes"}
)
STT_API_KEY = os.getenv("STT_API_KEY", "").strip()
MAX_UPLOAD_MB = max(1, int(os.getenv("MAX_UPLOAD_MB", "50")))
MAX_UPLOAD_BYTES = MAX_UPLOAD_MB * 1024 * 1024
ALLOWED_ORIGINS = [
    o.strip()
    for o in os.getenv("ALLOWED_ORIGINS", "*").split(",")
    if o.strip()
]

_model = None
_active_model_size = MODEL_SIZE
_model_lock = threading.Lock()
_ocr_engine = None
_ocr_lock = threading.Lock()


def get_model() -> WhisperModel:
    global _model, _active_model_size
    if _model is not None:
        return _model

    with _model_lock:
        if _model is not None:
            return _model
        try:
            _model = WhisperModel(
                MODEL_SIZE,
                device=DEVICE,
                compute_type=COMPUTE_TYPE,
                cpu_threads=CPU_THREADS,
            )
            _active_model_size = MODEL_SIZE
        except Exception:
            if MODEL_SIZE != FALLBACK_MODEL_SIZE:
                _model = WhisperModel(
                    FALLBACK_MODEL_SIZE,
                    device=DEVICE,
                    compute_type=COMPUTE_TYPE,
                    cpu_threads=CPU_THREADS,
                )
                _active_model_size = FALLBACK_MODEL_SIZE
            else:
                raise
        return _model


def get_ocr_engine():
    if not ENABLE_OCR:
        raise HTTPException(
            status_code=503,
            detail="OCR is disabled on this worker (set ENABLE_OCR=true to enable).",
        )
    global _ocr_engine
    if _ocr_engine is not None:
        return _ocr_engine

    with _ocr_lock:
        if _ocr_engine is None:
            from rapidocr_onnxruntime import RapidOCR

            _ocr_engine = RapidOCR()
        return _ocr_engine


def verify_api_key(
    authorization: Optional[str] = Header(default=None),
    x_api_key: Optional[str] = Header(default=None),
):
    if not STT_API_KEY:
        return

    token = ""
    if authorization and authorization.lower().startswith("bearer "):
        token = authorization[7:].strip()
    elif x_api_key:
        token = x_api_key.strip()

    if not token or not hmac.compare_digest(token, STT_API_KEY):
        raise HTTPException(
            status_code=401,
            detail="Unauthorized: valid STT_API_KEY Bearer token or X-API-Key header required.",
        )


def clean_segment_text(text: str) -> str:
    cleaned = re.sub(r"\s+", " ", text or "").strip()
    cleaned = re.sub(r"([?.!,])([A-Za-z0-9])", r"\1 \2", cleaned)
    return cleaned


def _normalize_audio_with_pyav(src_path: str):
    """Pure-Python fallback using PyAV + NumPy when ffmpeg is unavailable.

    Decodes to 16 kHz mono float32, removes low-frequency rumble (~70 Hz
    linear-phase high-pass), applies bounded linear peak normalization
    (capped at +24 dB, skipping pure silence < -54 dBFS), and writes a
    16-bit PCM WAV temp file so memory stays bounded before Whisper runs.
    """
    import av
    import numpy as np

    container = None
    chunks = []
    try:
        container = av.open(src_path)
        if not container.streams.audio:
            return src_path, False
        resampler = av.AudioResampler(format="flt", layout="mono", rate=16000)
        for frame in container.decode(audio=0):
            for rframe in resampler.resample(frame):
                chunks.append(rframe.to_ndarray().reshape(-1).copy())
        for rframe in resampler.resample(None):
            chunks.append(rframe.to_ndarray().reshape(-1).copy())
    except Exception:
        return src_path, False
    finally:
        if container is not None:
            try:
                container.close()
            except Exception:
                pass

    if not chunks:
        return src_path, False

    sig = np.concatenate(chunks).astype(np.float32, copy=False)
    chunks.clear()
    del chunks

    if sig.size == 0:
        return src_path, False

    # Lightweight linear-phase ~70 Hz high-pass filter (subtract 101-sample moving average at 16 kHz)
    # to remove DC offset, AC hum, and desk rumble without distorting speech formants.
    win = 101
    if sig.size > win:
        kernel = np.full(win, 1.0 / win, dtype=np.float32)
        low = np.convolve(sig, kernel, mode="same")
        sig = sig - low
        del low, kernel

    peak = float(np.max(np.abs(sig)))
    # Skip gain amplification for pure silence/noise floor (< -54 dBFS).
    if peak >= 0.002:
        # Blend robustness against a single isolated click with true peak headroom.
        ref_peak = max(float(np.percentile(np.abs(sig), 99.9)), peak * 0.5)
        gain = min(0.89 / ref_peak, MAX_GAIN_LINEAR) if ref_peak > 1e-6 else 1.0
        if gain > 1.05:
            sig = np.clip(sig * gain, -0.99, 0.99)

    pcm16 = (np.clip(sig, -1.0, 1.0) * 32767.0).astype("<i2")
    del sig

    norm = tempfile.NamedTemporaryFile(delete=False, suffix=".wav")
    norm_path = norm.name
    norm.close()
    try:
        with wave.open(norm_path, "wb") as wf:
            wf.setnchannels(1)
            wf.setsampwidth(2)
            wf.setframerate(16000)
            wf.writeframes(pcm16.tobytes())
        del pcm16
        if os.path.exists(norm_path) and os.path.getsize(norm_path) > 44:
            return norm_path, True
    except Exception:
        pass
    if os.path.exists(norm_path):
        try:
            os.remove(norm_path)
        except OSError:
            pass
    return src_path, False


def _normalize_audio_for_whisper(src_path: str):
    ffmpeg_bin = shutil.which("ffmpeg")
    if not ffmpeg_bin:
        return _normalize_audio_with_pyav(src_path)

    norm = tempfile.NamedTemporaryFile(delete=False, suffix=".wav")
    norm_path = norm.name
    norm.close()
    try:
        proc = subprocess.run(
            [
                ffmpeg_bin,
                "-y",
                "-i",
                src_path,
                "-vn",
                "-ac",
                "1",
                "-ar",
                "16000",
                "-af",
                "highpass=f=70,loudnorm=I=-16:TP=-1.5:LRA=11",
                "-f",
                "wav",
                norm_path,
            ],
            capture_output=True,
            timeout=60,
        )
        if proc.returncode == 0 and os.path.exists(norm_path) and os.path.getsize(norm_path) > 44:
            return norm_path, True
    except Exception:
        pass
    if os.path.exists(norm_path):
        try:
            os.remove(norm_path)
        except OSError:
            pass
    return _normalize_audio_with_pyav(src_path)


def _run_whisper_transcription(tmp_path: str, lang_code: str, hotword_terms: str):
    model = get_model()
    audio_path, cleanup_norm = _normalize_audio_for_whisper(tmp_path)
    clean_hotwords = re.sub(r"\s+", " ", hotword_terms or "").strip()[:200] or None
    segments_iter, info = model.transcribe(
        audio_path,
        language=None if lang_code == "auto" else lang_code,
        beam_size=5,
        best_of=5,
        temperature=0.0,
        condition_on_previous_text=False,
        initial_prompt="Business meeting transcript with decisions, budgets, action items, owners, and deadlines.",
        hotwords=clean_hotwords,
        vad_filter=True,
        vad_parameters={
            "min_silence_duration_ms": VAD_MIN_SILENCE_MS,
            "speech_pad_ms": VAD_SPEECH_PAD_MS,
            "threshold": VAD_THRESHOLD,
        },
        hallucination_silence_threshold=2.0,
        repetition_penalty=1.05,
        no_repeat_ngram_size=3,
        no_speech_threshold=NO_SPEECH_THRESHOLD,
        log_prob_threshold=LOG_PROB_THRESHOLD,
        compression_ratio_threshold=2.2,
    )

    segments = []
    full_text = []
    prev_normalized = ""

    try:
        for seg in segments_iter:
            if getattr(seg, "no_speech_prob", 0.0) > SEGMENT_MAX_NO_SPEECH_PROB:
                continue
            if getattr(seg, "avg_logprob", 0.0) < SEGMENT_MIN_AVG_LOGPROB:
                continue
            text = re.sub(r"(\d),\s+(\d{3})\b", r"\1,\2", clean_segment_text(seg.text))
            if not text:
                continue
            normalized = text.lower()
            if normalized == prev_normalized:
                continue
            prev_normalized = normalized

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
            "model": _active_model_size,
            "language": info.language,
            "duration": info.duration,
            "speaker_diarization": False,
            "text": " ".join(full_text),
            "segments": segments,
        }
    finally:
        del segments_iter, info
        if cleanup_norm and os.path.exists(audio_path):
            try:
                os.remove(audio_path)
            except OSError:
                pass
        gc.collect()


def _run_ocr_extraction(raw_bytes: bytes):
    import numpy as np
    from PIL import Image

    engine = get_ocr_engine()
    img = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
    try:
        img_np = np.array(img)
        result, elapse = engine(img_np)
    finally:
        img.close()
        gc.collect()

    lines = []
    blocks = []
    if result:
        for item in result:
            box, text, score = item[0], str(item[1]).strip(), float(item[2])
            if not text:
                continue
            lines.append(text)
            blocks.append(
                {
                    "text": text,
                    "confidence": round(score, 4),
                    "box": [[round(float(pt[0]), 1), round(float(pt[1]), 1)] for pt in box],
                }
            )

    return {
        "engine": "paddleocr-onnx",
        "text": "\n".join(lines),
        "lineCount": len(lines),
        "blocks": blocks,
        "elapsed": elapse,
    }


@asynccontextmanager
async def lifespan(_app: FastAPI):
    if PRELOAD_WHISPER_MODEL:
        await run_in_threadpool(get_model)
    yield


app = FastAPI(
    title="METAKEET AI Faster-Whisper STT Worker",
    version="2.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=ALLOWED_ORIGINS or ["*"],
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


@app.get("/")
def root():
    return {
        "status": "ok",
        "service": "metakeet-stt-worker",
        "health": "/health",
        "transcription_endpoint": "/v1/audio/transcriptions",
        "model": _active_model_size,
        "ocr_enabled": ENABLE_OCR,
    }


@app.get("/health")
def health():
    return {
        "status": "ok",
        "service": "metakeet-stt-worker",
        "model": _active_model_size,
        "configured_model": MODEL_SIZE,
        "model_loaded": _model is not None,
        "device": DEVICE,
        "compute_type": COMPUTE_TYPE,
        "cpu_threads": CPU_THREADS,
        "vad_filter": True,
        "speaker_diarization": False,
        "ocr_enabled": ENABLE_OCR,
        "ocr_engine": "rapidocr-paddleocr-onnx" if ENABLE_OCR else "disabled",
        "auth_required": bool(STT_API_KEY),
        "max_upload_mb": MAX_UPLOAD_MB,
    }


STREAM_CHUNK_BYTES = 1024 * 1024  # 1 MiB chunks to bound peak RAM on 512 MB Render worker


async def _stream_upload_to_tempfile(upload: UploadFile, suffix: str) -> str:
    tmp = tempfile.NamedTemporaryFile(delete=False, suffix=suffix)
    tmp_path = tmp.name
    total_bytes = 0
    try:
        while True:
            chunk = await upload.read(STREAM_CHUNK_BYTES)
            if not chunk:
                break
            total_bytes += len(chunk)
            if total_bytes > MAX_UPLOAD_BYTES:
                raise HTTPException(
                    status_code=413,
                    detail=f"Audio file exceeds MAX_UPLOAD_MB ({MAX_UPLOAD_MB} MB).",
                )
            tmp.write(chunk)
        tmp.flush()
    except Exception:
        tmp.close()
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
        raise
    else:
        tmp.close()

    if total_bytes == 0:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
        raise HTTPException(status_code=400, detail="Uploaded audio file is empty.")

    return tmp_path


@app.post("/extract", dependencies=[Depends(verify_api_key)])
async def extract_ocr(frame: UploadFile = File(...)):
    if not ENABLE_OCR:
        await frame.close()
        raise HTTPException(
            status_code=503,
            detail="OCR is disabled on this worker (set ENABLE_OCR=true to enable).",
        )

    try:
        raw_bytes = await frame.read(MAX_UPLOAD_BYTES + 1)
        if not raw_bytes:
            raise HTTPException(status_code=400, detail="Uploaded image frame is empty.")
        if len(raw_bytes) > MAX_UPLOAD_BYTES:
            raise HTTPException(
                status_code=413,
                detail=f"Image exceeds MAX_UPLOAD_MB ({MAX_UPLOAD_MB} MB).",
            )
        return await run_in_threadpool(_run_ocr_extraction, raw_bytes)
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(status_code=422, detail=f"OCR processing failed: {exc}") from exc
    finally:
        await frame.close()
        gc.collect()


@app.post("/v1/audio/transcriptions", dependencies=[Depends(verify_api_key)])
async def transcribe(
    file: UploadFile = File(...),
    language: str = Form("en"),
    prompt: str = Form(""),
):
    suffix = os.path.splitext(file.filename or "audio.webm")[1] or ".webm"
    tmp_path = None
    try:
        tmp_path = await _stream_upload_to_tempfile(file, suffix)
    finally:
        await file.close()

    hotword_terms = prompt.strip() if prompt and prompt.strip() else ""
    lang_code = (language or "en").split("-")[0].strip() or "en"

    try:
        return await run_in_threadpool(
            _run_whisper_transcription, tmp_path, lang_code, hotword_terms
        )
    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=422, detail=f"Audio transcription failed: {exc}"
        ) from exc
    finally:
        if tmp_path and os.path.exists(tmp_path):
            try:
                os.remove(tmp_path)
            except OSError:
                pass
        gc.collect()


if __name__ == "__main__":
    import uvicorn

    port = int(os.getenv("PORT", "8000"))
    uvicorn.run(app, host="0.0.0.0", port=port)
