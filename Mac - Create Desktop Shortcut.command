#!/bin/bash
# Puts a "Quran Reader" alias on the Desktop.
DIR="$(cd "$(dirname "$0")" && pwd)"
osascript -e "tell application \"Finder\" to set a to make alias file to POSIX file \"$DIR/Mac - Start Quran Reader.command\" at desktop" \
          -e "tell application \"Finder\" to set name of a to \"Quran Reader\"" >/dev/null
echo "Done - 'Quran Reader' is on your Desktop."
