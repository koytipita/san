@echo off
cd /d "%~dp0"
echo Sarki pratigi aciliyor... Bu pencereyi kapatma, kapatinca uygulama durur.
start "" http://localhost:8765
python -m http.server 8765
if errorlevel 1 py -m http.server 8765
pause
