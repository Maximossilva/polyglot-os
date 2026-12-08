# GEMINI.md — Reglas automáticas para Google Antigravity

## Stack y Arquitectura
- **Backend**: FastAPI (`backend/main.py`) con dependencias ultra-ligeras (`requirements.txt`).
- **Frontend**: HTML5, CSS3 modular con variables (`frontend/styles.css`) y Vanilla JS (`frontend/app.js`). Sin Node.js, sin bundlers, sin frameworks pesados.
- **TTS**: `edge-tts` en Python puro con caché `.mp3` en `backend/cache_audio/`.
- **STT**: Web Speech API nativa del navegador (Microsoft Edge en Windows 11) como motor principal gratuito, con interfaz modular para futuros proveedores.
- **Persistencia**: `localStorage` en el navegador.

## Entorno Windows 11
- Usar `py` (Python Launcher) en lugar de `python` si el alias de Microsoft Store interfiere.
- El lanzador principal es `iniciar.bat` (doble clic).

## Contenido Escalable (`content/`)
- `content/languages.json` registra los idiomas/tracks disponibles (`active` / `ready`).
- Cada track vive en `content/<track-id>/` con `vocabulary.json`, `interviews.json` y `readings.json`.

## Bitácora
- Actualizar `CONTEXTO.md` al finalizar cada fase o cambio arquitectónico relevante.
