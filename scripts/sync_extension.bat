@echo off
setlocal
set "SRC=%~dp0..\extension"
set "DEST=%USERPROFILE%\Downloads\MovingOn-Auto-Poster"
if not exist "%DEST%" mkdir "%DEST%"
xcopy "%SRC%\*" "%DEST%\" /E /I /Y >nul
echo Synced extension from "%SRC%" to "%DEST%".
