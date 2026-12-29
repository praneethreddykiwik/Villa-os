"""Turn render.py's pictures into the files the site serves.   python3 scripts/rooms3d/publish.py <render-dir> [fallback-dir]"""
import json, os, sys
from datetime import date
from PIL import Image
PUB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../public/showcase")
NAMES = {"serenity-living": "ser-267e-living", "serenity-dining": "ser-267e-dining", "serenity-kitchen": "ser-267e-kitchen", "serenity-up-master": "ser-267e-master", "serenity-up-terrace": "ser-267e-terrace"}
def put(src, dst):
    path = next((p for p in (os.path.join(d, src + ".png") for d in sys.argv[1:]) if os.path.exists(p)), None)
    if not path: raise SystemExit(f"no picture for {src}")
    im = Image.open(path).convert("RGB"); draft = im.width != 4096
    if draft: im = im.resize((4096, 2048), Image.LANCZOS)
    im.save(dst, "WEBP", quality=82, method=6); print(os.path.basename(dst), os.path.getsize(dst) // 1024, "KB", "DRAFT" if draft else "")
for a, b in NAMES.items(): put(a, f"{PUB}/panoramas/{b}.webp")
for r in ("living", "dining", "kitchen", "bedroom", "balcony"): put("onyx-" + r, f"{PUB}/onyx/panos/{r}.webp")
json.dump({"generated": str(date.today()), "generator": "scripts/rooms3d", "kind": "rendering", "note": "3D renderings, not photographs. Room arrangement follows the published floor plan; sizes, finishes and furniture are indicative.", "width": 4096, "height": 2048, "scenes": [{"id": b, "path": f"/showcase/panoramas/{b}.webp"} for b in NAMES.values()]}, open(f"{PUB}/panoramas/manifest.json", "w"), indent=2)
