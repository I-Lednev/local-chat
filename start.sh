#!/usr/bin/env sh
# Запуск на Linux / Android (Termux) / macOS
cd "$(dirname "$0")" || exit 1
exec python3 server.py "$@"
