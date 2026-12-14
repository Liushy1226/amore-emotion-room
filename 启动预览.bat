@echo off
chcp 65001 >nul
cd /d "%~dp0"
echo.
echo   AMORE - 本地预览
echo   地址： http://localhost:8000
echo   关闭此窗口即停止服务
echo.
start "" http://localhost:8000
python -m http.server 8000
