#!/usr/bin/env python3
"""Extract actual Arsenal card-style art crops from MTGA CardArt bundles.

Usage: extract_mtga_cosmetic_style_art.py <raw_dir> <out_dir> <json_art_ids>
Prints a JSON object mapping art_id string -> extracted PNG path.
"""
import sys, os, json, glob, warnings

warnings.filterwarnings("ignore")


def find_downloads_dir(raw_dir):
    if raw_dir and os.path.exists(raw_dir):
        p = os.path.abspath(raw_dir)
        if os.path.basename(p) == "Raw":
            return os.path.dirname(p)
        if os.path.basename(p) == "Downloads":
            return p
        cand = os.path.join(p, "MTGA_Data", "Downloads")
        if os.path.exists(cand):
            return cand
    return None


def main():
    if len(sys.argv) < 4:
        print(json.dumps({}))
        return
    raw_dir, out_dir, ids_json = sys.argv[1], sys.argv[2], sys.argv[3]
    try:
        art_ids = [int(x) for x in json.loads(ids_json)]
    except Exception:
        art_ids = []
    os.makedirs(out_dir, exist_ok=True)
    downloads = find_downloads_dir(raw_dir)
    result = {}
    existing = {}
    for aid in art_ids:
        p = os.path.join(out_dir, f"{aid}.png")
        if os.path.exists(p) and os.path.getsize(p) > 500:
            existing[aid] = p
            result[str(aid)] = p
    pending = [aid for aid in art_ids if aid not in existing]
    if not pending or not downloads:
        print(json.dumps(result))
        return
    try:
        import UnityPy
        UnityPy.config.FALLBACK_UNITY_VERSION = "2022.3.22f1"
    except Exception as e:
        print(json.dumps(result), file=sys.stdout)
        print(f"UnityPy unavailable: {e}", file=sys.stderr)
        return
    bundle_dir = os.path.join(downloads, "AssetBundle")
    for aid in pending:
        try:
            files = glob.glob(os.path.join(bundle_dir, f"{aid}_CardArt_*.mtga"))
            if not files:
                continue
            env = UnityPy.load(files[0])
            chosen = None
            for obj in env.objects:
                if obj.type.name == "Texture2D":
                    data = obj.read()
                    if str(getattr(data, "m_Name", "")).endswith("_util"):
                        continue
                    chosen = data
                    if str(getattr(data, "m_Name", "")).startswith(f"{aid}_"):
                        break
            if chosen is None:
                continue
            img = chosen.image
            if img.mode not in ("RGB", "RGBA"):
                img = img.convert("RGBA")
            out_path = os.path.join(out_dir, f"{aid}.png")
            img.save(out_path, "PNG", optimize=True)
            if os.path.exists(out_path) and os.path.getsize(out_path) > 500:
                result[str(aid)] = out_path
        except Exception:
            continue
    print(json.dumps(result))


if __name__ == "__main__":
    main()
