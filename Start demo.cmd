@echo off
cd /d "%~dp0"
if not exist app\node_modules call npm run setup
start "" http://127.0.0.1:8740
node app\server.js
