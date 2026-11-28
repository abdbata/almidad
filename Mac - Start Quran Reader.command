#!/bin/bash
# Starts a local server for Quran Reader and opens it in its own window.
cd "$(dirname "$0")" || exit 1
PORT=8765
URL="http://localhost:$PORT/"
if ! curl -s -o /dev/null "$URL"; then
  if /usr/bin/python3 -c "" 2>/dev/null; then
    nohup /usr/bin/python3 -m http.server "$PORT" --bind 127.0.0.1 >/dev/null 2>&1 &
    sleep 1
  else
    open index.html   # no Python: open the file directly (needs internet)
    exit 0
  fi
fi
if [ -d "/Applications/Google Chrome.app" ]; then
  open -na "Google Chrome" --args --app="$URL"
else
  open "$URL"
fi
