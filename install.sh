#!/usr/bin/env bash
# Sets the office up for the person running it. No sudo, nothing outside your home folder,
# nothing in T3 Code itself is changed.
#
#   ./install.sh               set up and start
#   ./install.sh --dry-run     only say what would be done
#   ./install.sh --no-service  set up, but do not start it in the background
#   ./install.sh --uninstall   stop it and remove the background service (your settings stay)
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")"
HERE="$PWD"
DRY=0; SERVICE=1; REMOVE=0
for arg in "$@"; do
  case "$arg" in
    --dry-run) DRY=1 ;;
    --no-service) SERVICE=0 ;;
    --uninstall) REMOVE=1 ;;
    -h|--help) sed -n '2,9p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "unknown option: $arg" >&2; exit 2 ;;
  esac
done
UNITS="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
UNIT="$UNITS/lane-office.service"
step() { printf '\n%s\n' "$1"; }
run() { if [ "$DRY" = 1 ]; then printf '  would run: %s\n' "$*"; else "$@"; fi; }
have_systemd() { command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; }

if [ "$REMOVE" = 1 ]; then
  step "Removing the background service"
  if have_systemd && [ -f "$UNIT" ]; then
    run systemctl --user disable --now lane-office.service
    run rm -f "$UNIT"
    run systemctl --user daemon-reload
  else
    echo "  no background service found"
  fi
  echo "Your settings, boards and the frontend folder are left where they are: $HERE"
  exit 0
fi

step "1. Python"
PYTHON="$(command -v python3 || true)"
[ -n "$PYTHON" ] || { echo "  python3 is needed and was not found" >&2; exit 1; }
"$PYTHON" -c 'import sys, sqlite3; sys.exit(sys.version_info < (3, 8))' || { echo "  Python 3.8 or newer with sqlite3 is needed" >&2; exit 1; }
echo "  $("$PYTHON" --version) at $PYTHON"

step "2. Settings"
if [ -f office.config.json ]; then
  echo "  keeping your office.config.json"
else
  run cp office.config.example.json office.config.json
  [ "$DRY" = 1 ] || echo "  wrote office.config.json from the example"
fi

step "3. The folder T3 Code loads for the office icon"
PORT="$("$PYTHON" -c 'import json, os; print(json.load(open("office.config.json")).get("port", 4517) if os.path.isfile("office.config.json") else 4517)')"
if [ "$DRY" = 1 ]; then
  echo "  would run: $PYTHON -B build-frontend.py --office http://127.0.0.1:$PORT"
elif ! "$PYTHON" -B build-frontend.py --office "http://127.0.0.1:$PORT"; then
  echo "  The T3 Code desktop app was not found. Run this once you know where it is:"
  echo "    $PYTHON build-frontend.py --app /path/to/resources/app.asar"
fi

step "4. Can the office read T3 Code's records?"
if [ "$DRY" = 1 ]; then
  echo "  would run: $PYTHON -B server.py --check"
else
  "$PYTHON" -B server.py --check || echo "  (lines marked FIX above need attention; the sample office still works: $PYTHON server.py --demo)"
fi

step "5. Running in the background"
if [ "$SERVICE" = 0 ]; then
  echo "  skipped. Start it by hand with: $PYTHON \"$HERE/server.py\""
elif have_systemd; then
  if [ "$DRY" = 1 ]; then
    echo "  would write: $UNIT"
  else
    mkdir -p "$UNITS"
    "$PYTHON" - "$PYTHON" "$HERE" > "$UNIT" <<'RENDER'
import sys
python, here = sys.argv[1:3]
quote = lambda path: '"%s"' % path.replace("\\", "\\\\").replace('"', '\\"').replace("%", "%%")
text = open(here + "/systemd/lane-office.service", encoding="utf-8").read()
print(text.replace("@PYTHON@", python).replace("@HERE@/server.py", quote(here + "/server.py")).replace("@CONFIG@", quote(here + "/office.config.json")), end="")
RENDER
  fi
  run systemctl --user daemon-reload
  run systemctl --user enable lane-office.service
  run systemctl --user restart lane-office.service
else
  echo "  no systemd user session here. Start it by hand with: $PYTHON \"$HERE/server.py\""
fi

step "Last step, by hand, once"
cat <<WORDS
  In T3 Code: View > Use Custom Frontend, and choose this folder:
    $HERE/frontend
  The office icon then appears beside the small icons at the top right.
  Click it, or press Ctrl+Shift+O. Esc goes back.

  To look before you connect anything: $PYTHON server.py --demo --port 4599
  then open http://127.0.0.1:4599 in a browser.
WORDS
