@echo off
title Arabic RAG - Launcher

echo ==================================
echo       Arabic RAG Project
echo ==================================

echo.
echo Starting Backend...
start "Arabic RAG Backend" cmd /k "python -m uvicorn backend.main:app --host 127.0.0.1 --port 8000"

echo Waiting for the backend to be ready (up to 30 seconds)...
set /a tries=0

:wait_backend
curl.exe -s -o NUL -f --max-time 1 http://127.0.0.1:8000/ >nul 2>&1
if not errorlevel 1 goto backend_ready
set /a tries+=1
if %tries% geq 30 goto backend_timeout
ping -n 2 127.0.0.1 >nul
goto wait_backend

:backend_ready
echo Backend is ready.

:start_frontend
echo.
echo Starting Frontend...
start "Arabic RAG Frontend" cmd /k "python frontend/serve.py"

echo.
echo Project services started!
echo Frontend: http://127.0.0.1:8080
echo Backend:  http://127.0.0.1:8000
echo.
exit

:backend_timeout
echo.
echo WARNING: The backend did not respond within 30 seconds.
echo It may still be loading the model. Check the "Arabic RAG Backend" window.
goto start_frontend
