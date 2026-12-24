@echo off
rem Lance le relais et le relance tout seul apres une panne. Fermer la fenetre pour arreter.
title Relais assistante CRM (verification et discussion)
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo Node.js n est pas installe. Voir README.md, etape 1. Puis redemarre l ordinateur.
  goto fin
)
if not exist "node_modules\" (
  echo Programme pas encore installe. Dans PowerShell, dans ce dossier : npm.cmd ci
  goto fin
)
:boucle
node relais.mjs
if errorlevel 2 goto fin
echo Le relais s est arrete. Nouveau depart dans 60 secondes...
timeout /t 60 /nobreak >nul
goto boucle
:fin
pause
