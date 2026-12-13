@echo off
title StockRoom Launcher
echo Starting StockRoom Flask Backend and React Frontend...

start "StockRoom Flask API (5000)" cmd /k "cd /d "%~dp0" && .\.venv\Scripts\python.exe run.py"
start "StockRoom React Frontend (5173)" cmd /k "cd /d "%~dp0frontend" && npm run dev"

echo Both servers launched in separate windows.
echo Open http://localhost:5173 in your browser.
