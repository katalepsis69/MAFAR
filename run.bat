@echo off
rem Single launcher: builds the app, starts MAFAR DMS, and opens a Cloudflare Quick Tunnel
rem with a scannable QR page. Keep this window open while clients or your phone connect.
cd /d "%~dp0app"
start "MAFAR DMS" cmd /k "bun run tunnel"
