#!/bin/bash
# macOS: bu dosyaya çift tıkla. Pratik bitene kadar açılan Terminal penceresini kapatma.
cd "$(dirname "$0")" || exit 1
PORT=8765
if command -v python3 >/dev/null 2>&1; then PY=python3
elif command -v python >/dev/null 2>&1; then PY=python
else
  echo "Python bulunamadı. https://www.python.org/downloads/ adresinden kurup tekrar dene."
  read -r -p "Kapatmak için Enter'a bas..." _; exit 1
fi
# port doluysa (önceki pencere açık kalmışsa) sadece tarayıcıyı aç
if lsof -i :$PORT >/dev/null 2>&1; then open "http://localhost:$PORT"; exit 0; fi
echo "Şan pratiği açılıyor... Bu pencereyi kapatınca uygulama durur."
( sleep 1; open "http://localhost:$PORT" ) &
$PY -m http.server $PORT
