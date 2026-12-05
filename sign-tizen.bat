@echo off
setlocal EnableDelayedExpansion
cd /d "%~dp0"

rem ============================================================
rem   MI IPTV Player - sign, install and launch on a Samsung TV
rem
rem   Usage:  sign-tizen.bat <certificate profile name> [TV_IP]
rem
rem   Signs the built Tizen app with your own Samsung certificate
rem   (build\TizenPlayer\.buildResult\MIIPTVPlayer.wgt), then, if you
rem   give a TV IP, installs it there and launches it.
rem   See docs\SIGNING.md for the one-time certificate setup.
rem ============================================================

set "PROFILE=%~1"
set "TV_IP=%~2"
set "APP_ID=MIIPTVPlay.MIIPTVPlayer"
set "SRC=%~dp0build\TizenPlayer"
set "RESULT=%SRC%\.buildResult"
set "WGT_NAME=MIIPTVPlayer.wgt"

echo ========================================================
echo   MI IPTV Player - Tizen signing
echo ========================================================
echo.

if "%PROFILE%"=="" (
    echo [ERROR] No certificate profile given.
    echo.
    echo A Samsung TV only installs a wgt signed with your own certificate.
    echo Create the profile once in Tizen Studio: Tools ^> Certificate Manager ^> +
    echo   ^> Samsung ^> TV ^> name it ^> author certificate ^> distributor
    echo   certificate with your TV's DUID.
    echo.
    echo Then run:  sign-tizen.bat ^<profile name^> [TV_IP]
    echo.
    exit /b 1
)

rem ---- find the tools: PATH first, then the standard Tizen Studio install
set "SDB_BIN="
set "TIZEN_BIN="
set "TIZEN_VER="
set "SDB_VER="

rem 1) whatever the PATH already offers
for %%E in (tizen.bat tizen.cmd tizen.exe) do (
    if not defined TIZEN_BIN for /f "delims=" %%i in ('where.exe %%E 2^>nul') do if not defined TIZEN_BIN set "TIZEN_BIN=%%i"
)
for %%E in (sdb.exe sdb.cmd sdb) do (
    if not defined SDB_BIN for /f "delims=" %%i in ('where.exe %%E 2^>nul') do if not defined SDB_BIN set "SDB_BIN=%%i"
)

rem 2) then the usual Tizen Studio locations
if not defined TIZEN_BIN if defined TIZEN_HOME if exist "%TIZEN_HOME%\tools\ide\bin\tizen.bat" set "TIZEN_BIN=%TIZEN_HOME%\tools\ide\bin\tizen.bat"
if not defined TIZEN_BIN if exist "C:\tizen-studio\tools\ide\bin\tizen.bat" set "TIZEN_BIN=C:\tizen-studio\tools\ide\bin\tizen.bat"
if not defined TIZEN_BIN if exist "%USERPROFILE%\tizen-studio\tools\ide\bin\tizen.bat" set "TIZEN_BIN=%USERPROFILE%\tizen-studio\tools\ide\bin\tizen.bat"
if not defined TIZEN_BIN if exist "%LOCALAPPDATA%\Programs\TizenStudio\tools\ide\bin\tizen.bat" set "TIZEN_BIN=%LOCALAPPDATA%\Programs\TizenStudio\tools\ide\bin\tizen.bat"
if not defined TIZEN_BIN if exist "%USERPROFILE%\.tizen-extension-platform\server\sdktools\data\tools\tizen-core\tizen.bat" set "TIZEN_BIN=%USERPROFILE%\.tizen-extension-platform\server\sdktools\data\tools\tizen-core\tizen.bat"

if not defined SDB_BIN if defined TIZEN_HOME if exist "%TIZEN_HOME%\tools\sdb.exe" set "SDB_BIN=%TIZEN_HOME%\tools\sdb.exe"
if not defined SDB_BIN if exist "C:\tizen-studio\tools\sdb.exe" set "SDB_BIN=C:\tizen-studio\tools\sdb.exe"
if not defined SDB_BIN if exist "%USERPROFILE%\tizen-studio\tools\sdb.exe" set "SDB_BIN=%USERPROFILE%\tizen-studio\tools\sdb.exe"
if not defined SDB_BIN if exist "%LOCALAPPDATA%\Programs\TizenStudio\tools\sdb.exe" set "SDB_BIN=%LOCALAPPDATA%\Programs\TizenStudio\tools\sdb.exe"
if not defined SDB_BIN if exist "%USERPROFILE%\.tizen-extension-platform\server\sdktools\data\tools\sdb.exe" set "SDB_BIN=%USERPROFILE%\.tizen-extension-platform\server\sdktools\data\tools\sdb.exe"

if not defined TIZEN_BIN (
    echo [ERROR] Could not find the Tizen CLI.
    echo.
    echo Looked for tizen.bat, tizen.cmd or tizen.exe on PATH, and in:
    echo   %%TIZEN_HOME%%\tools\ide\bin
    echo   C:\tizen-studio\tools\ide\bin
    echo   %%USERPROFILE%%\tizen-studio\tools\ide\bin
    echo   %%LOCALAPPDATA%%\Programs\TizenStudio\tools\ide\bin
    echo.
    echo Install Tizen Studio with the Samsung TV extension - the normal
    echo Tizen Studio installer, not a package-manager build of the CLI - or
    echo put the tizen command on PATH, then run this again.
    exit /b 1
)

if not defined SDB_BIN (
    echo [ERROR] Found the Tizen CLI at:
    echo   %TIZEN_BIN%
    echo but not sdb.
    echo.
    echo Looked for sdb.exe on PATH and in the same Tizen Studio folders.
    echo sdb ships with Tizen Studio in its tools folder; add that folder to
    echo PATH, or install Tizen Studio properly, then run this again.
    exit /b 1
)

for /f "delims=" %%v in ('call "%TIZEN_BIN%" version 2^>nul') do if not defined TIZEN_VER set "TIZEN_VER=%%v"
for /f "delims=" %%v in ('call "%SDB_BIN%" version 2^>nul') do if not defined SDB_VER set "SDB_VER=%%v"

echo Profile  : %PROFILE%
echo Tizen CLI: %TIZEN_BIN%
if defined TIZEN_VER echo            %TIZEN_VER%
echo sdb      : %SDB_BIN%
if defined SDB_VER echo            %SDB_VER%
echo.

rem ---- does that certificate profile exist?
set "PROFILES=%TEMP%\mi-iptv-profiles.txt"
call "%TIZEN_BIN%" security-profiles list > "%PROFILES%" 2>&1
findstr /I /C:"%PROFILE%" "%PROFILES%" >nul
if errorlevel 1 (
    echo [ERROR] No certificate profile named "%PROFILE%".
    echo.
    echo Profiles this machine knows about:
    type "%PROFILES%"
    echo.
    echo Create one in Tizen Studio: Tools ^> Certificate Manager ^> + ^>
    echo Samsung ^> TV, then run this script again with that name.
    exit /b 1
)

rem ---- build the app if it is not built yet
if not exist "%SRC%\config.xml" (
    echo [1/4] No Tizen build found, building it now...
    call node tizen-build\build.mjs
    if errorlevel 1 (
        echo.
        echo [ERROR] The Tizen build failed. Fix the output above and run again.
        exit /b 1
    )
) else (
    echo [1/4] Using the existing Tizen build in build\TizenPlayer
)

echo.
echo [2/4] Preparing the web build...
call "%TIZEN_BIN%" build-web -- "%SRC%"
if errorlevel 1 (
    echo [WARN] tizen build-web failed, packaging the folder as it is.
    set "RESULT=%SRC%"
)

echo.
echo [3/4] Signing with profile "%PROFILE%"...
call "%TIZEN_BIN%" package -t wgt -s "%PROFILE%" -- "%RESULT%"
if errorlevel 1 (
    echo.
    echo [ERROR] Signing failed. The usual reasons:
    echo   1. The profile has no distributor certificate, or that certificate has
    echo      no device ID ^(DUID^). Add it in Certificate Manager, or connect the
    echo      TV in Device Manager and pick "Permit to install applications".
    echo   2. The author certificate password prompt was cancelled.
    exit /b 1
)

if not exist "%RESULT%\%WGT_NAME%" (
    echo.
    echo [ERROR] Signing reported success but %WGT_NAME% is not in %RESULT%.
    exit /b 1
)

echo.
echo [4/4] Signed package: %RESULT%\%WGT_NAME%
for %%F in ("%RESULT%\%WGT_NAME%") do echo       Size: %%~zF bytes

if "%TV_IP%"=="" (
    echo.
    echo No TV IP given, so nothing was installed. To install and launch:
    echo   sign-tizen.bat %PROFILE% ^<TV_IP^>
    echo or by hand:
    echo   sdb connect ^<TV_IP^>:26101
    echo   tizen install -s ^<TV_IP^>:26101 -n %WGT_NAME% -- "%RESULT%"
    echo   tizen run -s ^<TV_IP^>:26101 -p %APP_ID%
    exit /b 0
)

echo.
echo Connecting to the TV at %TV_IP%:26101...
call "%SDB_BIN%" connect %TV_IP%:26101
call "%SDB_BIN%" devices | findstr /C:"%TV_IP%:26101" >nul
if errorlevel 1 (
    echo.
    echo [ERROR] No TV answered at %TV_IP%:26101.
    echo Check that:
    echo   1. The TV is on and on the same network as this PC.
    echo   2. Developer mode is on: Apps ^> App Settings ^> 12345 ^> Developer mode On,
    echo      with Host PC IP set to this PC's address, then restart the TV.
    echo   3. The IP is the TV's, not the PC's.
    echo.
    exit /b 1
)

echo.
echo Installing on the TV...
call "%TIZEN_BIN%" install -s %TV_IP%:26101 -n %WGT_NAME% -- "%RESULT%"
if errorlevel 1 (
    echo.
    echo [ERROR] The TV refused the install. What the message means:
    echo   "CLSE" / "Expected OKAY"     - the push was cut off: run
    echo                                 sdb kill-server, then try again.
    echo   "Invalid certificate chain"  - the distributor certificate does not
    echo                                 list this TV: Device Manager ^>
    echo                                 right-click the TV ^> Permit to install
    echo                                 applications, then re-sign.
    exit /b 1
)

echo.
echo Launching %APP_ID%...
call "%TIZEN_BIN%" run -s %TV_IP%:26101 -p %APP_ID%

echo.
echo ========================================================
echo   Done. MI IPTV Player is signed and installed.
echo ========================================================
exit /b 0
