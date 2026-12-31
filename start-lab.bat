@echo off
chcp 65001 >nul
echo 正在启动 苏州大学物理虚拟实验室 (http://localhost:8765) ...
cd /d "%~dp0"
start "" "http://localhost:8765"
python server.py
pause
