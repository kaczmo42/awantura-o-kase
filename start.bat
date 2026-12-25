@echo off
cd /d "%~dp0"
if not exist node_modules (
  echo Instaluje zaleznosci...
  call npm install
  if errorlevel 1 ( echo Blad npm install & pause & exit /b 1 )
)
set PORT=80
echo Uruchamiam gre na http://localhost (port 80, dla TV)
echo Inni w sieci: http://IP-laptopa (sprawdz IP: ipconfig)
npm start
pause