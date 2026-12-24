@echo off
rem Lance le relais et le relance tout seul apres une panne. Fermer la fenetre pour arreter.
cd /d "%~dp0"
:boucle
node relais.mjs
if errorlevel 2 goto fin
echo Le relais s est arrete. Nouveau depart dans 60 secondes...
timeout /t 60 /nobreak >nul
goto boucle
:fin
pause
