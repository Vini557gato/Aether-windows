@echo off
REM ============================================================
REM Compila o AetherTrade Desktop Shell num .exe --onedir
REM (recomendado pro QtWebEngine, que traz DLLs pesadas junto).
REM
REM Embute as pastas:
REM   site\          -> HTML/CSS/JS do AetherTrade (release atual)
REM   shell_assets\  -> CSS de desktop injetado pelo app
REM
REM Pra atualizar o site: python update_site.py caminho\release.zip
REM e depois rode este .bat de novo.
REM
REM Rodar DENTRO do Windows.
REM ============================================================

echo Instalando dependencias...
set "TEMP=%cd%\.build-tmp"
set "TMP=%TEMP%"
if not exist "%TEMP%" mkdir "%TEMP%"
set "BUILD_PYTHON=%cd%\.build-venv\Scripts\python.exe"
if not exist "%BUILD_PYTHON%" goto :create_venv
"%BUILD_PYTHON%" -m pip --version > nul 2>&1
if errorlevel 1 goto :create_venv
goto :venv_ready

:create_venv
    python -m venv --clear ".build-venv"
    if errorlevel 1 goto :fail

:venv_ready
set "PATH=%cd%\.build-venv\Scripts;%PATH%"
"%BUILD_PYTHON%" -m pip install --quiet --upgrade --force-reinstall pyinstaller PyQt6 PyQt6-WebEngine
if errorlevel 1 goto :fail

echo.
echo Compilando o shell...
"%BUILD_PYTHON%" -m PyInstaller --noconfirm --clean --onedir --noconsole ^
    --contents-directory "." ^
    --name AetherTrade ^
    --icon "icon_shell.ico" ^
    --add-data "site;site" ^
    --add-data "shell_assets;shell_assets" ^
    main.py
if errorlevel 1 goto :fail

echo.
echo ============================================================
echo Pronto! O app fica em dist\AetherTrade\AetherTrade.exe
echo Para instalar de verdade, aponte o app_source\ do
echo AetherTradeInstaller pra essa pasta dist\AetherTrade inteira.
echo ============================================================
pause
exit /b 0

:fail
echo.
echo Falha ao preparar dependencias ou compilar o shell.
pause
exit /b 1
