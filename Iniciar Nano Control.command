#!/bin/bash
# Doble clic en el Finder para arrancar Nano Control en el Mac.
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  echo "Falta Node.js. Instálalo desde https://nodejs.org (versión LTS) y vuelve a abrir este archivo."
  read -n 1 -s -r -p "Pulsa una tecla para salir"; exit 1
fi
[ -d node_modules ] || npm install --omit=dev

# Si ya hay un Nano Control abierto (de esta u otra carpeta descargada), se cierra para usar este
OLD=$(pgrep -f "node .*bridge/server\.js" 2>/dev/null | grep -v -x -e "$$" -e "$PPID")
if [ -n "$OLD" ]; then
  echo "↻ Cerrando el Nano Control que ya estaba abierto…"
  kill $OLD 2>/dev/null
  sleep 1
fi
# Por si otro programa ocupaba el puerto 7777
BUSY=$(lsof -ti tcp:7777 -sTCP:LISTEN 2>/dev/null)
if [ -n "$BUSY" ]; then
  echo "↻ Liberando el puerto 7777…"
  kill $BUSY 2>/dev/null
  sleep 1
fi
exec node bridge/server.js "$@"
