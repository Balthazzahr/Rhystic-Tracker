#!/usr/bin/env python3
"""
Extracts small preview thumbnails for MTG Arena Sleeves, Pets, and Emote Stickers
from local MTGA AssetBundles into ~/.config/rhystic-tracker/cosmetics/{sleeves,pets,emotes}/
and writes an index.json for fast frontend lookup.
"""
import glob
import json
import os
import re
import sys
from pathlib import Path

def norm_key(raw: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", (raw or "").lower())

def locate_asset_bundle_dir(raw_dir=None, log_path=None):
    downloads_dir = None
    if raw_dir and os.path.exists(raw_dir):
        if os.path.basename(raw_dir.rstrip("/")) == "Raw":
            downloads_dir = os.path.dirname(raw_dir.rstrip("/"))
        elif os.path.basename(raw_dir.rstrip("/")) == "Downloads":
            downloads_dir = raw_dir
        else:
            cand = os.path.join(raw_dir, "MTGA_Data", "Downloads")
            if os.path.exists(cand):
                downloads_dir = cand
    if (not downloads_dir or not os.path.exists(downloads_dir)) and log_path and os.path.exists(log_path):
        curr = os.path.dirname(os.path.abspath(log_path))
        for _ in range(8):
            if not curr or curr == "/":
                break
            cand_dl = os.path.join(curr, "MTGA_Data", "Downloads")
            if os.path.exists(cand_dl):
                downloads_dir = cand_dl
                break
            if os.path.basename(curr) == "drive_c":
                for sub in [
                    "Program Files/Wizards of the Coast/MTGA/MTGA_Data/Downloads",
                    "Program Files (x86)/Wizards of the Coast/MTGA/MTGA_Data/Downloads",
                ]:
                    c = os.path.join(curr, sub)
                    if os.path.exists(c):
                        downloads_dir = c
                        break
                if downloads_dir:
                    break
            curr = os.path.dirname(curr)
    if downloads_dir:
        ab = os.path.join(downloads_dir, "AssetBundle")
        if os.path.exists(ab):
            return ab
    return None

def tight_alpha_crop(img, alpha_threshold=20):
    if img.mode != "RGBA":
        img = img.convert("RGBA")
    alpha = img.split()[-1]
    mask = alpha.point(lambda p: 255 if p >= alpha_threshold else 0)
    bbox = mask.getbbox()
    return img.crop(bbox) if bbox else img

def save_thumb(img, dest: Path, max_w: int, max_h: int, crop_alpha: bool = False):
    from PIL import Image
    if crop_alpha:
        img = tight_alpha_crop(img)
    if img.mode != "RGBA":
        img = img.convert("RGBA")
    img.thumbnail((max_w, max_h), Image.Resampling.LANCZOS)
    dest.parent.mkdir(parents=True, exist_ok=True)
    img.save(str(dest), format="PNG", optimize=True)

def register_aliases(bucket: dict, raw_name: str, rel_file: str):
    cleaned = raw_name.strip()
    if not cleaned:
        return
    variants = {cleaned}
    # Strip common trailing suffixes used on emote/sticker static textures & diffuse sleeve maps
    for suffix in (
        "_staticimage1", "_staticimage", "_static_image",
        "_sticker", "_emote", "staticimage",
        "_diffuse", "_albedo", "_d",
    ):
        low = cleaned.lower()
        if low.endswith(suffix):
            variants.add(cleaned[: -len(suffix)])
    # Also strip trailing YesNo / Multiply etc. only as secondary aliases
    keys = set()
    for v in list(variants):
        v = v.strip("_- ")
        if not v:
            continue
        keys.add(v.lower())
        keys.add(norm_key(v))
        for prefix in (
            "cardback_", "cardback", "icon_pet_", "iconpet",
            "sticker_", "emote_", "phrase_", "achievements_",
        ):
            low = v.lower()
            if low.startswith(prefix):
                stripped = v[len(prefix):]
                keys.add(stripped.lower())
                keys.add(norm_key(stripped))
        # For textures like "TMT_PizzaTime" or "OM1_Fleem_Blink", also register without leading 3-char set code
        m_set = re.match(r"^[A-Za-z0-9]{2,4}_(.+)$", v)
        if m_set:
            rest = m_set.group(1)
            keys.add(rest.lower())
            keys.add(norm_key(rest))
    for k in keys:
        if k and k not in bucket:
            bucket[k] = rel_file

def extract_all(raw_dir=None, out_dir=None, log_path=None):
    import UnityPy
    UnityPy.config.FALLBACK_UNITY_VERSION = "2022.3.22f1"

    ab_dir = locate_asset_bundle_dir(raw_dir, log_path)
    if not ab_dir:
        print(json.dumps({"error": "MTGA AssetBundle directory not found"}))
        return 1

    base = Path(out_dir or os.path.expanduser("~/.config/rhystic-tracker/cosmetics"))
    sleeves_dir = base / "sleeves"
    pets_dir = base / "pets"
    emotes_dir = base / "emotes"
    for d in (sleeves_dir, pets_dir, emotes_dir):
        d.mkdir(parents=True, exist_ok=True)

    index_path = base / "index.json"
    index = {"sleeves": {}, "pets": {}, "emotes": {}}
    if index_path.exists():
        try:
            existing = json.loads(index_path.read_text(encoding="utf-8"))
            for k in ("sleeves", "pets", "emotes"):
                if isinstance(existing.get(k), dict):
                    index[k].update(existing[k])
        except Exception:
            pass

    counts = {"sleeves": 0, "pets": 0, "emotes": 0}

    # 1. Sleeves: Textures_Bucket_Card.Sleeve_*.mtga -> CardBack_* Texture2D (diffuse only, skip normal/util maps)
    SKIP_SLEEVE_SUFFIXES = ("_n", "_s", "_e", "_util", "_mask", "_decal", "_metal", "_rough", "_ao", "_fx", "_glow")
    sleeve_bundles = sorted(glob.glob(os.path.join(ab_dir, "Textures_Bucket_Card.Sleeve_*.mtga")))
    total_sb = len(sleeve_bundles)
    print(f"PROGRESS:Scanning {total_sb} sleeve bundles...", file=sys.stderr, flush=True)
    for bi, bundle_path in enumerate(sleeve_bundles, 1):
        if bi % 150 == 0 or bi == total_sb:
            print(f"PROGRESS:Sleeves {bi}/{total_sb} ({len(set(index['sleeves'].values()))} cached)...", file=sys.stderr, flush=True)
        try:
            env = UnityPy.load(bundle_path)
            for obj in env.objects:
                if obj.type.name != "Texture2D":
                    continue
                data = obj.read()
                name = getattr(data, "m_Name", "") or ""
                low = name.lower()
                if not name or not low.startswith("cardback"):
                    continue
                if any(low.endswith(sfx) for sfx in SKIP_SLEEVE_SUFFIXES):
                    continue
                safe = re.sub(r"[^a-zA-Z0-9._-]+", "_", name)
                dest = sleeves_dir / f"{safe}.png"
                rel = f"sleeves/{safe}.png"
                if not dest.exists():
                    img = data.image
                    if img and img.width >= 64 and img.height >= 64:
                        save_thumb(img, dest, 180, 252, crop_alpha=False)
                        counts["sleeves"] += 1
                if dest.exists():
                    register_aliases(index["sleeves"], name, rel)
        except Exception:
            continue

    # 1b. Card-Art Sleeves: CardBack_<SET>_<art_id> -> <art_id>_CardArt_*.mtga
    sleeve_art_ids = set()
    try:
        import sqlite3
        candidate_dirs = [
            base.parent,
            Path(os.path.expanduser("~/.config/rhystic-tracker")),
            Path(os.path.expanduser("~/Library/Application Support/rhystic-tracker")),
        ]
        if os.environ.get("APPDATA"):
            candidate_dirs.append(Path(os.environ["APPDATA"]) / "rhystic-tracker")
        seen_dbs = set()
        for cfg_dir in candidate_dirs:
            for db_name in ("rhystic_dev.db", "rhystic.db"):
                db_file = cfg_dir / db_name
                if not db_file.exists() or str(db_file) in seen_dbs:
                    continue
                seen_dbs.add(str(db_file))
                conn = sqlite3.connect(str(db_file))
                try:
                    for (item_id,) in conn.execute(
                        "SELECT item_id FROM cosmetic_inventory WHERE kind = 'sleeve'"
                    ):
                        m = re.search(r"_(\d{5,7})$", item_id or "")
                        if m:
                            sleeve_art_ids.add(m.group(1))
                except Exception:
                    pass
                finally:
                    conn.close()
    except Exception:
        pass

    if sleeve_art_ids:
        print(f"PROGRESS:Checking {len(sleeve_art_ids)} card-art sleeves...", file=sys.stderr, flush=True)
        for fn in os.listdir(ab_dir):
            if "_CardArt_" not in fn or not fn.endswith(".mtga"):
                continue
            art_id = fn.split("_CardArt_", 1)[0]
            if art_id not in sleeve_art_ids:
                continue
            dest = sleeves_dir / f"art_{art_id}.png"
            rel = f"sleeves/art_{art_id}.png"
            if not dest.exists():
                try:
                    env = UnityPy.load(os.path.join(ab_dir, fn))
                    best_img = None
                    for obj in env.objects:
                        if obj.type.name != "Texture2D":
                            continue
                        data = obj.read()
                        img = data.image
                        if img and img.width >= 64 and img.height >= 64:
                            if best_img is None or (img.width * img.height) > (best_img.width * best_img.height):
                                best_img = img
                    if best_img is not None:
                        save_thumb(best_img, dest, 180, 252, crop_alpha=False)
                        counts["sleeves"] += 1
                except Exception:
                    continue
            if dest.exists():
                index["sleeves"][art_id] = rel
                index["sleeves"][f"art_{art_id}"] = rel

    # 2. Pets: Bucket_Cosmetic.PetPayload_*.mtga -> Icon_Pet_* Sprite/Texture2D
    pet_bundles = sorted(glob.glob(os.path.join(ab_dir, "Bucket_Cosmetic.PetPayload_*.mtga")))
    total_pb = len(pet_bundles)
    print(f"PROGRESS:Scanning {total_pb} companion bundles...", file=sys.stderr, flush=True)
    for bi, bundle_path in enumerate(pet_bundles, 1):
        if bi % 40 == 0 or bi == total_pb:
            print(f"PROGRESS:Companions {bi}/{total_pb} ({len(set(index['pets'].values()))} cached)...", file=sys.stderr, flush=True)
        try:
            env = UnityPy.load(bundle_path)
            for obj in env.objects:
                if obj.type.name not in ("Texture2D", "Sprite"):
                    continue
                data = obj.read()
                name = getattr(data, "m_Name", "") or ""
                if not name or "icon_pet" not in name.lower():
                    continue
                safe = re.sub(r"[^a-zA-Z0-9._-]+", "_", name)
                dest = pets_dir / f"{safe}.png"
                rel = f"pets/{safe}.png"
                if not dest.exists():
                    img = data.image
                    if img and img.width >= 32 and img.height >= 32:
                        save_thumb(img, dest, 180, 180, crop_alpha=True)
                        counts["pets"] += 1
                if dest.exists():
                    register_aliases(index["pets"], name, rel)
        except Exception:
            continue

    # 3. Emotes & Stickers: Atlas_Sticker_*.mtga, Textures_Bucket_Prefab.EmoteViewPrefab_*.mtga & Textures_Bucket_ServerRewards_*.mtga
    emote_bundles = (
        sorted(glob.glob(os.path.join(ab_dir, "Atlas_Sticker_*.mtga")))
        + sorted(glob.glob(os.path.join(ab_dir, "Textures_Bucket_Prefab.EmoteViewPrefab_*.mtga")))
        + sorted(glob.glob(os.path.join(ab_dir, "Textures_Bucket_ServerRewards_*.mtga")))
    )
    print(f"PROGRESS:Scanning {len(emote_bundles)} sticker & emote bundles...", file=sys.stderr, flush=True)
    for bundle_path in emote_bundles:
        try:
            env = UnityPy.load(bundle_path)
            bname = os.path.basename(bundle_path)
            # Prefer a 'head' sprite from Atlas_Sticker_* bundles as a clean sticker portrait
            if bname.startswith("Atlas_Sticker_"):
                sticker_stem = re.sub(r"_[0-9a-f]{8}-[0-9a-f]{32}\.mtga$", "", bname).replace("Atlas_", "")
                chosen = None
                for obj in env.objects:
                    if obj.type.name != "Sprite":
                        continue
                    data = obj.read()
                    sname = (getattr(data, "m_Name", "") or "").lower()
                    if "head" in sname or "face" in sname or "body" in sname:
                        chosen = data
                        if "head" in sname:
                            break
                if chosen is not None:
                    safe = re.sub(r"[^a-zA-Z0-9._-]+", "_", sticker_stem)
                    dest = emotes_dir / f"{safe}.png"
                    rel = f"emotes/{safe}.png"
                    if not dest.exists():
                        img = chosen.image
                        if img and img.width >= 24 and img.height >= 24:
                            save_thumb(img, dest, 160, 160, crop_alpha=True)
                            counts["emotes"] += 1
                    if dest.exists():
                        register_aliases(index["emotes"], sticker_stem, rel)
            else:
                for obj in env.objects:
                    if obj.type.name != "Texture2D":
                        continue
                    data = obj.read()
                    name = getattr(data, "m_Name", "") or ""
                    low = name.lower()
                    if not name or not (
                        "staticimage" in low
                        or "static_image" in low
                        or low.startswith("sticker_")
                        or "phrase_icon" in low
                        or "_emote_" in low
                    ):
                        continue
                    if "atlas" in low or "pieces" in low or "glitched" in low:
                        continue
                    safe = re.sub(r"[^a-zA-Z0-9._-]+", "_", name)
                    dest = emotes_dir / f"{safe}.png"
                    rel = f"emotes/{safe}.png"
                    if not dest.exists():
                        img = data.image
                        if img and img.width >= 32 and img.height >= 32:
                            save_thumb(img, dest, 160, 160, crop_alpha=True)
                            counts["emotes"] += 1
                    if dest.exists():
                        register_aliases(index["emotes"], name, rel)
        except Exception:
            continue

    index_path.write_text(json.dumps(index), encoding="utf-8")
    print(json.dumps({
        "ok": True,
        "new_extracted": counts,
        "total_sleeves": len(set(index["sleeves"].values())),
        "total_pets": len(set(index["pets"].values())),
        "total_emotes": len(set(index["emotes"].values())),
    }))
    return 0

if __name__ == "__main__":
    raw = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] else None
    out = sys.argv[2] if len(sys.argv) > 2 and sys.argv[2] else None
    log = sys.argv[3] if len(sys.argv) > 3 and sys.argv[3] else None
    sys.exit(extract_all(raw, out, log))
