@echo off
setlocal enabledelayedexpansion
title Polyglot OS - Launcher
cd /d "%~dp0"

echo ==========================================
echo   Polyglot OS - Iniciando entorno...
echo ==========================================

:: Detectar comando Python (preferir py.exe en Windows 11)
where py >nul 2>nul
if %errorlevel%==0 (
    set "PY_CMD=py"
) else (
    where python >nul 2>nul
    if %errorlevel%==0 (
        set "PY_CMD=python"
    ) else (
        echo [ERROR] No se encontro Python. Instala Python 3.11+ desde python.org.
        pause
        exit /b 1
    )
)

:: Crear entorno virtual si no existe
if not exist ".venv\Scripts\python.exe" (
    echo [1/3] Creando entorno virtual .venv con %PY_CMD%...
    %PY_CMD% -m venv .venv
    if !errorlevel! neq 0 (
        echo [ERROR] No se pudo crear el entorno virtual.
        pause
        exit /b 1
    )
)

:: Instalar/actualizar dependencias si falta uvicorn
if not exist ".venv\Scripts\uvicorn.exe" (
    echo [2/3] Instalando dependencias ultra-ligeras...
    ".venv\Scripts\python.exe" -m pip install --upgrade pip
    ".venv\Scripts\pip.exe" install -r requirements.txt
    if !errorlevel! neq 0 (
        echo [ERROR] Fallo la instalacion de dependencias.
        pause
        exit /b 1
    )
) else (
    echo [2/3] Dependencias listas.
)

:: Asegurar carpeta de cache de audio
if not exist "backend\cache_audio" mkdir "backend\cache_audio"

echo [3/3] Abriendo Polyglot OS en http://127.0.0.1:8000 ...
start "" "http://127.0.0.1:8000"

".venv\Scripts\python.exe" -m uvicorn backend.main:app --host 127.0.0.1 --port 8000 --reload
pause
