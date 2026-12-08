# CONTEXTO.md — Bitácora Compartida (Gemini, ChatGPT y Claude)

## Visión General
**Polyglot OS** es una plataforma local-first, ultra-ligera y modular para aprendizaje de idiomas y preparación de entrevistas técnicas.

## Decisiones de Arquitectura Confirmadas
- **Backend**: FastAPI (`backend/main.py`) con Python 3.14 (32-bit vía `py.exe` en Windows 11).
- **TTS**: `edge-tts` en Python puro con caché `.mp3` en `backend/cache_audio/`.
- **STT (Voz a Texto)**: Web Speech API nativa del navegador (Microsoft Edge en Windows 11) como motor principal 100% gratuito sin API keys, manteniendo interfaz modular.
- **Frontend**: HTML5 + CSS3 con variables (Diseño Claro / SaaS limpio) + Vanilla JS + `localStorage`.

## Estado de Fases
- [x] **Fase 1**: Estructura base, `.gitignore`, `GEMINI.md`, `requirements.txt`, `iniciar.bat` y backend FastAPI (`/api/health`, `/api/languages`, `/api/content/{track_id}`, `/api/tts`, `/api/extract-url`).
- [x] **Fase 2**: Dashboard claro SaaS (`index.html`, `styles.css`, `app.js`), selector de tracks, temporizador de estudio, algoritmo Anki SM-2 con `localStorage` y reproducción TTS.
- [x] **Fase 3**: Simulador completo de Entrevistas Tech + Speaking/Shadowing con Web Speech API (`en-US`), cálculo de WPM, detección de keywords objetivo y respuestas modelo C1 con TTS.
- [x] **Fase 4**: Temporizador adaptativo (`15m`, `25m`, `30m`, `45m`, `Libre`), respaldo `Exportar/Importar JSON`, lector completo con extractor de URLs (artículos web y YouTube), TTS por párrafo, guardado de palabras a Anki con un clic y ampliación de `en-tech-c1` (30 términos, 10 entrevistas, 5 lecturas).
- [x] **Fase 5**: Endpoint gratuito `GET /api/define` (DictionaryAPI + caché en memoria), Semáforo de Palabras (Amarillo: observación en `localStorage`; Rojo: definición instantánea editable + envío a Anki SRS) y Comprensión Activa + Writing C1 (3 preguntas por lectura con evaluación local de conceptos clave, conectores C1 y respuesta modelo con TTS).
