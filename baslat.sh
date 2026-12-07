#!/bin/sh
# Mac / Linux: Terminal'de "sh baslat.sh" yaz
cd "$(dirname "$0")"
( sleep 1; (open http://localhost:8765 || xdg-open http://localhost:8765) >/dev/null 2>&1 ) &
python3 -m http.server 8765
