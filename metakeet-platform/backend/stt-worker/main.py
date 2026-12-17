from fastapi import FastAPI, File, Form, UploadFile
from faster_whisper import WhisperModel
import io
import numpy as np
import os
import re
import tempfile
from PIL import Image
from rapidocr_onnxruntime import RapidOCR

app = FastAPI(title="METAKEET AI Faster-Whisper STT & PaddleOCR Worker")

MODEL_SIZE = os.getenv("WHISPER_MODEL_SIZE", "small")
FALLBACK_MODEL_SIZE = os.getenv("WHISPER_FALLBACK_MODEL_SIZE", "base")
DEVICE = os.getenv("WHISPER_DEVICE", "cpu")
COMPUTE_TYPE = os.getenv("WHISPER_COMPUTE_TYPE", "int8")
CPU_THREADS = int(os.getenv("WHISPER_CPU_THREADS", "4"))

_model = None
_active_model_size = MODEL_SIZE
_ocr_engine = None


def get_ocr_engine():
    global _ocr_engine
    if _ocr_engine is None:
        _ocr_engine = RapidOCR()
    return _ocr_engine


def get_model():
    global _model, _active_model_size
    if _model is None:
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


def clean_segment_text(text: str) -> str:
    cleaned = re.sub(r"\s+", " ", text or "").strip()
    cleaned = re.sub(r"([?.!,])([A-Za-z0-9])", r"\1 \2", cleaned)
    return cleaned


@app.get("/health")
def health():
    return {
        "status": "ok",
        "model": _active_model_size,
        "configured_model": MODEL_SIZE,
        "device": DEVICE,
        "compute_type": COMPUTE_TYPE,
        "vad_filter": True,
        "ocr_engine": "rapidocr-paddleocr-onnx",
    }


@app.post("/extract")
async def extract_ocr(frame: UploadFile = File(...)):
    raw_bytes = await frame.read()
    img = Image.open(io.BytesIO(raw_bytes)).convert("RGB")
    img_np = np.array(img)
    engine = get_ocr_engine()
    result, elapse = engine(img_np)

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


@app.post("/v1/audio/transcriptions")
async def transcribe(
    file: UploadFile = File(...),
    language: str = Form("en"),
    prompt: str = Form(""),
):
    suffix = os.path.splitext(file.filename or "audio.webm")[1] or ".webm"
    with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
        tmp.write(await file.read())
        tmp_path = tmp.name

    initial_prompt = (
        prompt.strip()
        if prompt and prompt.strip()
        else "Clear, accurately punctuated workplace speech and meeting transcription."
    )

    try:
        model = get_model()
        lang_code = (language or "en").split("-")[0].strip() or "en"
        segments_iter, info = model.transcribe(
            tmp_path,
            language=lang_code,
            beam_size=5,
            best_of=5,
            temperature=0.0,
            condition_on_previous_text=False,
            initial_prompt=initial_prompt,
            vad_filter=True,
            vad_parameters={
                "min_silence_duration_ms": 400,
                "speech_pad_ms": 200,
                "threshold": 0.45,
            },
            repetition_penalty=1.15,
            no_repeat_ngram_size=3,
            no_speech_threshold=0.55,
            log_prob_threshold=-1.0,
            compression_ratio_threshold=2.2,
        )

        segments = []
        full_text = []
        prev_normalized = ""

        for seg in segments_iter:
            if getattr(seg, "no_speech_prob", 0.0) > 0.75:
                continue
            text = clean_segment_text(seg.text)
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
            "text": " ".join(full_text),
            "segments": segments,
        }
    finally:
        if os.path.exists(tmp_path):
            os.remove(tmp_path)
