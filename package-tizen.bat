@echo off
echo ========================================================
echo   MI IPTV Player - Samsung Tizen TV Packaging Utility
echo ========================================================
echo.

cd /d "%~dp0"

echo [1/2] Building Samsung Tizen TV app (v1510 / Tizen 2.4+ ES5 + minified)...
if not exist "webos-build\node_modules" (
    cmd /c npm --prefix webos-build install --no-fund --no-audit
)
node tizen-build/build.mjs
if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] Tizen build failed. Please check error messages above.
    exit /b 1
)

echo.
echo [2/2] SUCCESS! Tizen package created (unsigned):
echo   dist\MIIPTVPlayer.wgt
echo   dist\tizen-usb\userwidget\MIIPTVPlayer.wgt   (staging copy only)
echo.
echo A Samsung TV will not install this as it is: it has to be signed with
echo your own certificate. Sign, install and launch in one step:
echo   sign-tizen.bat ^<profile name^> ^<TV_IP_ADDRESS^>
echo.
echo A .wgt cannot be installed from a USB stick; see docs\SIGNING.md.
echo.

