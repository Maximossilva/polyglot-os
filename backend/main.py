import hashlib
import json
import re
from pathlib import Path

import edge_tts
import httpx
from bs4 import BeautifulSoup
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, HttpUrl

BASE_DIR = Path(__file__).resolve().parent.parent
CONTENT_DIR = BASE_DIR / "content"
FRONTEND_DIR = BASE_DIR / "frontend"
CACHE_AUDIO_DIR = Path(__file__).resolve().parent / "cache_audio"
CACHE_AUDIO_DIR.mkdir(parents=True, exist_ok=True)

app = FastAPI(title="Polyglot OS API", version="0.2.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class TTSRequest(BaseModel):
    text: str
    voice: str = "en-US-AndrewNeural"
    rate: str = "+0%"


class ExtractURLRequest(BaseModel):
    url: HttpUrl


def _load_json(path: Path) -> dict | list:
    if not path.exists():
        raise HTTPException(status_code=404, detail=f"Archivo no encontrado: {path.name}")
    with path.open("r", encoding="utf-8") as f:
        return json.load(f)


@app.get("/api/health")
async def health_check():
    return {
        "status": "ok",
        "tts_engine": "edge-tts",
        "stt_engine": "web-speech-api (client)",
        "cache_dir": str(CACHE_AUDIO_DIR),
    }


@app.get("/api/languages")
async def get_languages():
    return _load_json(CONTENT_DIR / "languages.json")


@app.get("/api/content/{track_id}")
async def get_track_content(track_id: str):
    if not re.fullmatch(r"[a-z0-9-]+", track_id):
        raise HTTPException(status_code=400, detail="Identificador de track inválido.")

    track_dir = CONTENT_DIR / track_id
    if not track_dir.exists() or not track_dir.is_dir():
        raise HTTPException(status_code=404, detail=f"Track '{track_id}' no encontrado.")

    return {
        "track_id": track_id,
        "vocabulary": _load_json(track_dir / "vocabulary.json"),
        "interviews": _load_json(track_dir / "interviews.json"),
        "readings": _load_json(track_dir / "readings.json"),
    }


@app.post("/api/tts")
async def generate_tts(req: TTSRequest):
    text = req.text.strip()
    if not text:
        raise HTTPException(status_code=400, detail="El texto para TTS no puede estar vacío.")

    cache_key = hashlib.sha256(f"{req.voice}|{req.rate}|{text}".encode("utf-8")).hexdigest()
    audio_path = CACHE_AUDIO_DIR / f"{cache_key}.mp3"

    if not audio_path.exists():
        try:
            communicate = edge_tts.Communicate(text=text, voice=req.voice, rate=req.rate)
            await communicate.save(str(audio_path))
        except Exception as exc:
            raise HTTPException(status_code=502, detail=f"Error generando audio TTS: {exc}") from exc

    return FileResponse(path=audio_path, media_type="audio/mpeg", filename=f"{cache_key}.mp3")


@app.post("/api/extract-url")
async def extract_url(req: ExtractURLRequest):
    try:
        async with httpx.AsyncClient(follow_redirects=True, timeout=15.0) as client:
            resp = await client.get(
                str(req.url),
                headers={"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) PolyglotOS/0.2"},
            )
            resp.raise_for_status()
    except Exception as exc:
        raise HTTPException(status_code=502, detail=f"No se pudo descargar la URL: {exc}") from exc

    soup = BeautifulSoup(resp.text, "html.parser")
    url_str = str(req.url)
    is_youtube = "youtube.com" in url_str or "youtu.be" in url_str

    if is_youtube:
        og_title = soup.find("meta", property="og:title")
        og_desc = soup.find("meta", property="og:description")
        title = og_title["content"].strip() if og_title and og_title.get("content") else "YouTube Video"
        desc = og_desc["content"].strip() if og_desc and og_desc.get("content") else ""
        paragraphs = [p.strip() for p in desc.split("\n") if len(p.strip().split()) >= 3]
        if not paragraphs:
            paragraphs = [f"Video de YouTube detectado: {title}. Puedes pegar aquí notas o transcripción para practicar lectura."]
        word_count = sum(len(p.split()) for p in paragraphs)
        return {
            "title": f"[YouTube] {title}",
            "url": url_str,
            "word_count": word_count,
            "reading_time_min": max(1, round(word_count / 200)),
            "paragraphs": paragraphs[:60],
        }

    for tag in soup(["script", "style", "nav", "footer", "aside", "noscript", "svg"]):
        tag.decompose()

    title = soup.title.string.strip() if soup.title and soup.title.string else url_str
    raw_paragraphs = [p.get_text(" ", strip=True) for p in soup.find_all(["p", "h1", "h2", "h3"])]
    paragraphs = [p for p in raw_paragraphs if len(p.split()) >= 5]
    word_count = sum(len(p.split()) for p in paragraphs)

    return {
        "title": title,
        "url": url_str,
        "word_count": word_count,
        "reading_time_min": max(1, round(word_count / 200)),
        "paragraphs": paragraphs[:60],
    }


if FRONTEND_DIR.exists():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")
