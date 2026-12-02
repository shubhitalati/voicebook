#!/bin/sh
# Starts the local Whisper speech-to-text server (whisper.cpp, Metal on Apple Silicon).
# Env: WHISPER_BIN (default ~/.local/src/whisper.cpp/build/bin/whisper-server),
#      WHISPER_MODEL (default models/ggml-large-v3-turbo.bin), WHISPER_PORT (default 8178).
cd "$(dirname "$0")/.."
BIN="${WHISPER_BIN:-$HOME/.local/src/whisper.cpp/build/bin/whisper-server}"
MODEL="${WHISPER_MODEL:-models/ggml-large-v3-turbo.bin}"
PORT="${WHISPER_PORT:-8178}"
if [ ! -x "$BIN" ]; then echo "whisper-server not found at $BIN (see README: Local voice setup)"; exit 1; fi
if [ ! -f "$MODEL" ]; then echo "Whisper model not found at $MODEL (see README: Local voice setup)"; exit 1; fi
# -l auto: detect English / Hindi per clip. The browser sends 16 kHz mono WAV, so no ffmpeg is needed.
exec "$BIN" -m "$MODEL" --host 127.0.0.1 --port "$PORT" -l auto -nt -t 6
