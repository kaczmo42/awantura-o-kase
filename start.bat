@echo off
cd /d "%~dp0"
if not exist node_modules (
  echo Instaluje zaleznosci...
  call npm install
  if errorlevel 1 ( echo Blad npm install & pause & exit /b 1 )
)
echo Uruchamiam gre na http://localhost:3000
echo Inni w sieci: http://IP-laptopa:3000 (sprawdz IP: ipconfig)
npm start
pause