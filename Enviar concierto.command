#!/bin/bash
# Prepara una copia ligera (sin audios) de tu concierto de MainStage para poder leer los nombres
# de los canales y controles de cada patch. Doble clic en el Finder.
cd "$(dirname "$0")"
echo ""
echo "🔎 Buscando conciertos de MainStage…"
CONCERTS=()
while IFS= read -r -d '' c; do CONCERTS+=("$c"); done < <(
  find "$HOME/Music" "$HOME/Documents" "$HOME/Desktop" "$HOME/Downloads" -maxdepth 5 -type d -name "*.concert" -print0 2>/dev/null
)
if [ ${#CONCERTS[@]} -eq 0 ]; then
  echo "No encontré ningún concierto (.concert). Arrastra aquí tu concierto y pulsa Enter:"
  read -r C
  C="${C%\"}"; C="${C#\"}"; C="${C%\'}"; C="${C#\'}"; C="${C% }"
  CONCERTS=("$C")
fi
if [ ${#CONCERTS[@]} -gt 1 ]; then
  echo ""
  i=1
  for c in "${CONCERTS[@]}"; do echo "  $i) $(basename "$c")"; i=$((i+1)); done
  echo ""
  read -r -p "¿Cuál es? Escribe el número y pulsa Enter: " N
  C="${CONCERTS[$((N-1))]}"
else
  C="${CONCERTS[0]}"
fi
if [ ! -d "$C" ]; then echo "❌ No encuentro: $C"; read -n 1 -s -r -p "Pulsa una tecla para salir"; exit 1; fi

OUT="$HOME/Desktop/concierto-nano.zip"
rm -f "$OUT"
echo ""
echo "📦 Comprimiendo «$(basename "$C")» sin audios…"
cd "$(dirname "$C")" && zip -qr "$OUT" "$(basename "$C")" \
  -x "*.wav" "*.WAV" "*.aif" "*.aiff" "*.AIF" "*.caf" "*.mp3" "*.m4a" "*.flac" "*.exs" "*.sampler" "*/Audio Files/*" "*/Samples/*"
SIZE=$(du -h "$OUT" | cut -f1)
echo "✅ Listo: concierto-nano.zip en tu Escritorio ($SIZE)"
echo ""
echo "Ahora se abre la página de GitHub: arrastra ahí concierto-nano.zip y pulsa «Commit changes»."
open -R "$OUT"
open "https://github.com/lasch1987/Nano-control-/upload/ccr-b398c2f4-atmsp6"
echo ""
read -n 1 -s -r -p "Pulsa una tecla para cerrar"
