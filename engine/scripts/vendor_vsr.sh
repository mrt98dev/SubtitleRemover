#!/usr/bin/env bash
# Copy code model từ VSR (pin commit) vào vsr_engine/inpaint/_vendor. Chạy từ thư mục engine/.
set -euo pipefail
COMMIT=e109b9ddc1d0e8f153199dfa05c1d767546906d8
SRC=.vendor-src
DST=vsr_engine/inpaint/_vendor
if [ ! -d "$SRC" ]; then
  git clone --filter=blob:none --no-checkout https://github.com/YaoFANGUK/video-subtitle-remover "$SRC"
  git -C "$SRC" sparse-checkout set --no-cone backend/inpaint backend/tools/inpaint_tools.py
  git -C "$SRC" checkout "$COMMIT"
fi
mkdir -p "$DST"
HDR="# Vendored from YaoFANGUK/video-subtitle-remover@$COMMIT (Apache-2.0)"
vend() { { echo "$HDR"; cat "$SRC/$1"; } > "$DST/$2"; }
vend backend/inpaint/sttn/network_sttn.py network_sttn.py
vend backend/inpaint/utils/spectral_norm.py spectral_norm.py
vend backend/inpaint/utils/lama_util.py lama_util.py
{ echo "$HDR"; echo "import cv2"; echo "import numpy as np"; echo;
  sed -n '/^def get_inpaint_area_by_mask/,/^def expand_frame_ranges/p' "$SRC/backend/tools/inpaint_tools.py" | sed '$d'; } > "$DST/area.py"
sed -i.bak 's/from backend\.inpaint\.utils\.spectral_norm/from vsr_engine.inpaint._vendor.spectral_norm/' "$DST/network_sttn.py"
rm -f "$DST"/*.bak
touch "$DST/__init__.py"
grep -rn "backend\." "$DST" && { echo "Còn import backend.*"; exit 1; } || echo "OK"
