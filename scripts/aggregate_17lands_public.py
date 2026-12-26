#!/usr/bin/env python3
"""
Preprocess 17Lands CC BY 4.0 Public Data Sets into compact per-set JSON files
for Rhystic Tracker's `datasets` branch.

Data source & license:
  - Bulk public datasets downloaded from configurable host (default:
    https://data.17landscapes.com), licensed under CC BY 4.0 by 17Lands.
  - Joins card metadata (types, mana values, colours, Arena grpId if present)
    from 17Lands `cards.csv` so winning-deck creature/spell/land/curve targets
    can be computed accurately from `game_data_public`.
  - Fails loudly (non-zero exit) on any download or parse failure.

Usage:
  python3 scripts/aggregate_17lands_public.py \
      --set TRK --format PremierDraftCombined \
      --out-dir datasets_out

  python3 scripts/aggregate_17lands_public.py --self-test
"""

from __future__ import annotations

import argparse
import csv
import gzip
import hashlib
import io
import json
import math
import os
import statistics
import sys
import tempfile
import urllib.error
import urllib.request
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

DEFAULT_HOST = "https://data.17landscapes.com"
DEFAULT_CATALOG_URL = "https://www.17lands.com/api/public_datasets"
MIN_SAMPLE_GAMES = 500
GUILD_PAIRS = ("WU", "UB", "BR", "RG", "GW", "WB", "UR", "BG", "RW", "GU")
ATTRIBUTION_TEXT = (
    "Data aggregated from 17Lands Public Data Sets (CC BY 4.0). "
    "Not endorsed by 17Lands."
)


def canonical_color_pair(raw: str) -> str | None:
    letters = "".join(c for c in "WUBRG" if c in (raw or "").upper())
    if len(letters) != 2:
        return None
    for pair in GUILD_PAIRS:
        if set(pair) == set(letters):
            return pair
    return None


def download_bytes(url: str, timeout: int = 120) -> bytes:
    req = urllib.request.Request(
        url,
        headers={"User-Agent": "RhysticTracker-DatasetBuilder/2.0 (CC-BY-4.0)"},
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as resp:
            status = getattr(resp, "status", 200)
            if status != 200:
                raise RuntimeError(f"HTTP {status} downloading {url}")
            data = resp.read()
            if not data:
                raise RuntimeError(f"Empty response body downloading {url}")
            return data
    except urllib.error.HTTPError as exc:
        raise RuntimeError(f"HTTP {exc.code} downloading {url}: {exc.reason}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"Network error downloading {url}: {exc.reason}") from exc


def parse_cards_csv(raw_bytes: bytes, target_expansion: str) -> dict[str, dict]:
    """
    Parse 17Lands cards.csv into a name -> metadata map.
    Supports optional columns like `id` / `mtga_id`, `expansion`, `name`,
    `mana_value` / `cmc`, `types` / `card_type`, `color_identity`, `rarity`.
    """
    text = raw_bytes.decode("utf-8", errors="replace")
    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        raise RuntimeError("cards.csv has no header row")

    cards: dict[str, dict] = {}
    exp_upper = target_expansion.upper()
    for row in reader:
        name = (row.get("name") or "").strip()
        if not name:
            continue
        row_exp = (row.get("expansion") or "").strip().upper()
        # Prefer exact expansion match if a card appears in multiple sets.
        if name in cards and row_exp != exp_upper:
            continue

        raw_id = (row.get("id") or row.get("mtga_id") or row.get("grp_id") or "").strip()
        grp_id = int(raw_id) if raw_id.isdigit() and int(raw_id) > 0 else None

        raw_mv = (row.get("mana_value") or row.get("cmc") or "0").strip()
        try:
            mv = int(round(float(raw_mv)))
        except ValueError:
            mv = 0

        type_line = (row.get("types") or row.get("card_type") or row.get("type_line") or "").strip()
        t_low = type_line.lower()
        is_land = "land" in t_low
        is_creature = "creature" in t_low

        cards[name] = {
            "grp_id": grp_id,
            "mana_value": max(0, mv),
            "type_line": type_line,
            "is_land": is_land,
            "is_creature": is_creature,
        }
    return cards


def aggregate_draft_csv(gz_bytes: bytes) -> dict[str, dict]:
    """
    Compute true ALSA (Average Last Seen At) and ATA (Average Taken At) per card
    name from `draft_data_public.<SET>.<FORMAT>.csv.gz`.
    Supports both 1-pick (`pick`) and Pick Two (`pick` + `pick_2`).
    """
    # seen_last_sum, seen_last_count, taken_pick_sum, taken_count
    stats: dict[str, list[float]] = defaultdict(lambda: [0.0, 0.0, 0.0, 0.0])

    with gzip.GzipFile(fileobj=io.BytesIO(gz_bytes)) as gz:
        reader = csv.reader(io.TextIOWrapper(gz, encoding="utf-8", errors="replace"))
        header = next(reader, None)
        if not header:
            raise RuntimeError("draft_data_public CSV is empty")
        col_idx = {h: i for i, h in enumerate(header)}
        pick_num_idx = col_idx.get("pick_number")
        pick_name_idx = col_idx.get("pick")
        pick2_name_idx = col_idx.get("pick_2")
        draft_id_idx = col_idx.get("draft_id")
        pack_num_idx = col_idx.get("pack_number")
        if pick_num_idx is None or pick_name_idx is None:
            raise RuntimeError("draft_data_public missing pick_number or pick columns")

        pack_cols = [
            (i, h[len("pack_card_"):])
            for i, h in enumerate(header)
            if h.startswith("pack_card_")
        ]
        use_true_alsa = draft_id_idx is not None and pack_num_idx is not None

        # When draft_id + pack_number are present (real 17Lands files), group rows
        # by (draft_id, pack_number) and record each card's MAX pick_number seen
        # in that pack so ALSA is true Average Last Seen At.
        cur_group: tuple[str, str] | None = None
        group_max_seen: dict[str, float] = {}

        def flush_group() -> None:
            for cname, max_p in group_max_seen.items():
                st = stats[cname]
                st[0] += max_p
                st[1] += 1.0
            group_max_seen.clear()

        for row in reader:
            if len(row) <= max(pick_num_idx, pick_name_idx):
                continue
            try:
                # 17Lands draft_data pick_number is 0-based; ALSA/ATA are 1-based.
                pick_no = float(row[pick_num_idx]) + 1.0
            except ValueError:
                continue

            if use_true_alsa:
                gk = (row[draft_id_idx], row[pack_num_idx])
                if gk != cur_group:
                    flush_group()
                    cur_group = gk

            picked_name = row[pick_name_idx].strip()
            if picked_name:
                st = stats[picked_name]
                st[2] += pick_no
                st[3] += 1.0
            if pick2_name_idx is not None and pick2_name_idx < len(row):
                picked2 = row[pick2_name_idx].strip()
                if picked2:
                    st = stats[picked2]
                    st[2] += pick_no
                    st[3] += 1.0

            for idx, card_name in pack_cols:
                if idx < len(row) and row[idx] and row[idx] != "0":
                    if use_true_alsa:
                        prev = group_max_seen.get(card_name)
                        if prev is None or pick_no > prev:
                            group_max_seen[card_name] = pick_no
                    else:
                        st = stats[card_name]
                        st[0] += pick_no
                        st[1] += 1.0

        if use_true_alsa:
            flush_group()

    out: dict[str, dict] = {}
    for name, (s_sum, s_cnt, t_sum, t_cnt) in stats.items():
        out[name] = {
            "alsa": round(s_sum / s_cnt, 2) if s_cnt > 0 else None,
            "ata": round(t_sum / t_cnt, 2) if t_cnt > 0 else None,
        }
    return out


def aggregate_game_csv(
    gz_bytes: bytes,
    cards_meta: dict[str, dict],
) -> tuple[dict[str, dict[str, dict]], dict[str, dict], int]:
    """
    Compute per-color-filter card ratings (GIH WR, OH WR, IWD) AND winning-deck
    composition targets (creatures, spells, lands, 6-bucket mana curve) from
    `game_data_public.<SET>.<FORMAT>.csv.gz`.
    """
    # filter_key -> card_name -> [gih_wins, gih_games, oh_wins, oh_games, not_drawn_wins, not_drawn_games]
    card_stats: dict[str, dict[str, list[int]]] = defaultdict(
        lambda: defaultdict(lambda: [0, 0, 0, 0, 0, 0])
    )
    # filter_key -> [total_wins, total_games]
    arch_wins: dict[str, list[int]] = defaultdict(lambda: [0, 0])
    # filter_key -> lists of winning-deck compositions
    win_creatures: dict[str, list[int]] = defaultdict(list)
    win_spells: dict[str, list[int]] = defaultdict(list)
    win_lands: dict[str, list[int]] = defaultdict(list)
    win_curves: dict[str, list[list[int]]] = defaultdict(list)

    total_games = 0

    with gzip.GzipFile(fileobj=io.BytesIO(gz_bytes)) as gz:
        reader = csv.reader(io.TextIOWrapper(gz, encoding="utf-8", errors="replace"))
        header = next(reader, None)
        if not header:
            raise RuntimeError("game_data_public CSV is empty")
        col_idx = {h: i for i, h in enumerate(header)}
        won_idx = col_idx.get("won")
        colors_idx = col_idx.get("main_colors")
        if won_idx is None:
            raise RuntimeError("game_data_public missing 'won' column")

        card_cols: list[tuple[str, int | None, int | None, int | None, int | None]] = []
        card_names = sorted(
            {
                h[len("deck_"):]
                for h in header
                if h.startswith("deck_")
            }
        )
        for name in card_names:
            card_cols.append(
                (
                    name,
                    col_idx.get(f"deck_{name}"),
                    col_idx.get(f"opening_hand_{name}"),
                    col_idx.get(f"drawn_{name}"),
                    col_idx.get(f"tutored_{name}"),
                )
            )

        for row in reader:
            if len(row) <= won_idx:
                continue
            won_raw = row[won_idx].strip().lower()
            won = 1 if won_raw in ("1", "true", "t") else 0
            total_games += 1

            pair = (
                canonical_color_pair(row[colors_idx])
                if colors_idx is not None and colors_idx < len(row)
                else None
            )
            filters = ["ALL"] + ([pair] if pair else [])

            for fk in filters:
                arch_wins[fk][0] += won
                arch_wins[fk][1] += 1

            deck_creatures = 0
            deck_spells = 0
            deck_lands = 0
            curve = [0, 0, 0, 0, 0, 0]  # 1, 2, 3, 4, 5, 6+

            for name, d_i, oh_i, dr_i, tut_i in card_cols:
                d_cnt = int(row[d_i]) if d_i is not None and d_i < len(row) and row[d_i].isdigit() else 0
                if d_cnt <= 0:
                    continue
                oh_cnt = int(row[oh_i]) if oh_i is not None and oh_i < len(row) and row[oh_i].isdigit() else 0
                dr_cnt = int(row[dr_i]) if dr_i is not None and dr_i < len(row) and row[dr_i].isdigit() else 0
                tut_cnt = int(row[tut_i]) if tut_i is not None and tut_i < len(row) and row[tut_i].isdigit() else 0

                ever_drawn = (oh_cnt + dr_cnt + tut_cnt) > 0
                for fk in filters:
                    st = card_stats[fk][name]
                    if ever_drawn:
                        st[0] += won
                        st[1] += 1
                    else:
                        st[4] += won
                        st[5] += 1
                    if oh_cnt > 0:
                        st[2] += won
                        st[3] += 1

                if won == 1:
                    meta = cards_meta.get(name)
                    if meta:
                        if meta["is_land"]:
                            deck_lands += d_cnt
                        else:
                            if meta["is_creature"]:
                                deck_creatures += d_cnt
                            else:
                                deck_spells += d_cnt
                            mv = meta["mana_value"]
                            bucket = 0 if mv <= 1 else (5 if mv >= 6 else mv - 1)
                            curve[bucket] += d_cnt

            if won == 1 and (deck_creatures + deck_spells + deck_lands) >= 30:
                for fk in filters:
                    win_creatures[fk].append(deck_creatures)
                    win_spells[fk].append(deck_spells)
                    win_lands[fk].append(deck_lands)
                    win_curves[fk].append(curve)

    # Finalize deck composition targets per color filter.
    targets: dict[str, dict] = {}
    for fk, (w, g) in arch_wins.items():
        if g == 0:
            continue
        cs = sorted(win_creatures.get(fk, []))
        ss = sorted(win_spells.get(fk, []))
        ls = sorted(win_lands.get(fk, []))
        cvs = win_curves.get(fk, [])

        def bounds(vals: list[int], default_lo: int, default_hi: int) -> tuple[int, int]:
            if not vals:
                return default_lo, default_hi
            med = int(round(statistics.median(vals)))
            return max(0, med - 1), med + 1

        c_min, c_max = bounds(cs, 14, 17)
        s_min, s_max = bounds(ss, 6, 9)
        t_lands = int(round(statistics.median(ls))) if ls else 17
        avg_curve = [0.0] * 6
        if cvs:
            for b in range(6):
                avg_curve[b] = round(sum(c[b] for c in cvs) / len(cvs), 1)

        targets[fk] = {
            "games": g,
            "archetype_win_rate": round(w / g, 4) if g >= MIN_SAMPLE_GAMES else None,
            "target_creatures_min": c_min,
            "target_creatures_max": c_max,
            "target_spells_min": s_min,
            "target_spells_max": s_max,
            "target_lands": t_lands,
            "curve": avg_curve,
        }

    return card_stats, targets, total_games


def build_dataset_json(
    expansion: str,
    fmt: str,
    cards_meta: dict[str, dict],
    draft_stats: dict[str, dict],
    game_stats: dict[str, dict[str, list[int]]],
    targets: dict[str, dict],
    total_games: int,
    dataset_date: str,
    min_sample: int = MIN_SAMPLE_GAMES,
) -> dict:
    filters_out: dict[str, dict] = {}
    all_filter_keys = ["ALL"] + [p for p in GUILD_PAIRS if p in game_stats or p in targets]

    for fk in all_filter_keys:
        raw_cards = game_stats.get(fk, {})
        names = sorted(set(raw_cards.keys()) | (set(draft_stats.keys()) if fk == "ALL" else set()))
        gih_rates_for_z: list[float] = []
        rows: list[dict] = []

        for name in names:
            gih_w, gih_g, oh_w, oh_g, nd_w, nd_g = raw_cards.get(name, [0, 0, 0, 0, 0, 0])
            gih_wr = round(gih_w / gih_g, 4) if gih_g >= min_sample else None
            oh_wr = round(oh_w / oh_g, 4) if oh_g >= min_sample else None
            iwd = (
                round((gih_w / gih_g) - (nd_w / nd_g), 4)
                if gih_g >= min_sample and nd_g >= min_sample
                else None
            )
            if gih_wr is not None:
                gih_rates_for_z.append(gih_wr)
            d_st = draft_stats.get(name, {})
            meta = cards_meta.get(name, {})
            rows.append(
                {
                    "grp_id": meta.get("grp_id"),
                    "card_name": name,
                    "gih_wr": gih_wr,
                    "gih_games": gih_g,
                    "oh_wr": oh_wr,
                    "alsa": d_st.get("alsa"),
                    "ata": d_st.get("ata"),
                    "iwd": iwd,
                }
            )

        mean_wr = round(statistics.mean(gih_rates_for_z), 4) if gih_rates_for_z else None
        std_wr = (
            round(statistics.pstdev(gih_rates_for_z), 4)
            if len(gih_rates_for_z) >= 2
            else None
        )

        filters_out[fk] = {
            "mean_gih_wr": mean_wr,
            "std_gih_wr": std_wr,
            "cards": rows,
            "deck_target": targets.get(fk),
        }

    return {
        "schema_version": 1,
        "expansion": expansion.upper(),
        "format": fmt,
        "dataset_date": dataset_date,
        "total_games": total_games,
        "min_sample_games": min_sample,
        "license": "CC BY 4.0",
        "attribution": ATTRIBUTION_TEXT,
        "filters": filters_out,
    }


def write_dataset_and_manifest(out_dir: Path, payload: dict) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    filename = f"{payload['expansion']}_{payload['format']}.json"
    dst = out_dir / filename
    encoded = json.dumps(payload, separators=(",", ":"), sort_keys=True).encode("utf-8")
    dst.write_bytes(encoded)
    sha256 = hashlib.sha256(encoded).hexdigest()

    manifest_path = out_dir / "manifest.json"
    if manifest_path.is_file():
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    else:
        manifest = {
            "schema_version": 1,
            "license": "CC BY 4.0",
            "attribution": ATTRIBUTION_TEXT,
            "datasets": [],
        }

    entry = {
        "expansion": payload["expansion"],
        "format": payload["format"],
        "dataset_date": payload["dataset_date"],
        "total_games": payload["total_games"],
        "card_count": len(payload["filters"].get("ALL", {}).get("cards", [])),
        "file": filename,
        "sha256": sha256,
    }
    existing = [
        d
        for d in manifest.get("datasets", [])
        if not (d["expansion"] == entry["expansion"] and d["format"] == entry["format"])
    ]
    existing.append(entry)
    existing.sort(key=lambda d: (d["expansion"], d["format"]))
    manifest["datasets"] = existing
    manifest["updated_at"] = datetime.now(timezone.utc).isoformat()
    manifest_path.write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    return dst


def run_self_test() -> int:
    cards_csv = (
        "id,expansion,name,mana_value,types\n"
        "91001,TRK,Bomb Creature,3,Creature — Human\n"
        "91002,TRK,Solid Removal,2,Instant\n"
        "91003,TRK,Low Sample Mythic,5,Creature — Avatar\n"
        "91004,TRK,Plains,0,Basic Land — Plains\n"
    ).encode("utf-8")

    draft_buf = io.BytesIO()
    with gzip.GzipFile(fileobj=draft_buf, mode="wb") as gz:
        gz.write(
            (
                "pick_number,pick,pack_card_Bomb Creature,pack_card_Solid Removal,pack_card_Low Sample Mythic\n"
                "0,Bomb Creature,1,1,1\n"
                "1,Low Sample Mythic,0,1,1\n"
                "3,Solid Removal,0,1,0\n"
            ).encode("utf-8")
        )

    game_buf = io.BytesIO()
    with gzip.GzipFile(fileobj=game_buf, mode="wb") as gz:
        lines = [
            "won,main_colors,"
            "deck_Bomb Creature,opening_hand_Bomb Creature,drawn_Bomb Creature,tutored_Bomb Creature,"
            "deck_Solid Removal,opening_hand_Solid Removal,drawn_Solid Removal,tutored_Solid Removal,"
            "deck_Low Sample Mythic,opening_hand_Low Sample Mythic,drawn_Low Sample Mythic,tutored_Low Sample Mythic,"
            "deck_Plains,opening_hand_Plains,drawn_Plains,tutored_Plains"
        ]
        # 12 games for Bomb Creature (8 wins), 12 for Solid Removal (6 wins), 2 for Low Sample Mythic (2 wins)
        for i in range(12):
            won = 1 if i < 8 else 0
            lines.append(f"{won},WU,16,1,1,0,7,0,1,0,0,0,0,0,17,2,1,0")
        for i in range(2):
            lines.append("1,WU,15,0,0,0,8,0,0,0,1,1,0,0,16,2,1,0")
        gz.write(("\n".join(lines) + "\n").encode("utf-8"))

    meta = parse_cards_csv(cards_csv, "TRK")
    d_stats = aggregate_draft_csv(draft_buf.getvalue())
    g_stats, targets, total_games = aggregate_game_csv(game_buf.getvalue(), meta)
    payload = build_dataset_json(
        "TRK",
        "PremierDraftCombined",
        meta,
        d_stats,
        g_stats,
        targets,
        total_games,
        "2026-12-25",
        min_sample=5,
    )

    all_cards = {c["card_name"]: c for c in payload["filters"]["ALL"]["cards"]}
    assert all_cards["Bomb Creature"]["grp_id"] == 91001
    assert all_cards["Bomb Creature"]["gih_wr"] is not None
    assert math.isclose(all_cards["Bomb Creature"]["gih_wr"], 8 / 12, rel_tol=1e-3)
    assert all_cards["Low Sample Mythic"]["gih_wr"] is None  # < min_sample (2 < 5)
    assert all_cards["Low Sample Mythic"]["ata"] == 2.0      # ATA still populated!
    assert payload["filters"]["WU"]["deck_target"]["target_lands"] == 17
    assert payload["filters"]["WU"]["deck_target"]["target_creatures_min"] <= 16 <= payload["filters"]["WU"]["deck_target"]["target_creatures_max"]

    with tempfile.TemporaryDirectory() as tmp:
        out_file = write_dataset_and_manifest(Path(tmp), payload)
        assert out_file.is_file()
        manifest = json.loads((Path(tmp) / "manifest.json").read_text(encoding="utf-8"))
        assert len(manifest["datasets"]) == 1
        assert manifest["datasets"][0]["format"] == "PremierDraftCombined"

    print("aggregate_17lands_public.py self-test: PASS")
    return 0


def sync_from_catalog(
    out_dir: Path,
    catalog_url: str,
    host: str,
    max_sets: int = 8,
    include_trad: bool = False,
) -> int:
    """
    Discover the most recent MTGA draft sets from 17Lands' official public
    dataset catalog, skip any (expansion, format) already up-to-date in
    manifest.json, and aggregate missing/updated datasets into out_dir.
    """
    print(f"Fetching 17Lands public dataset catalog: {catalog_url}")
    raw_catalog = download_bytes(catalog_url, timeout=60)
    catalog = json.loads(raw_catalog.decode("utf-8"))
    if not isinstance(catalog, list) or not catalog:
        raise RuntimeError("17Lands public dataset catalog returned empty or non-list payload")

    # Group valid draft entries by expansion in catalog order (newest first).
    by_exp: dict[str, list[dict]] = {}
    exp_order: list[str] = []
    for item in catalog:
        if not isinstance(item, dict):
            continue
        exp = str(item.get("expansion") or "").strip().upper()
        # Keep clean MTGA expansion codes (e.g. TRK, FRA, HOB, FDN), skip cubes/spaces.
        if not exp or not exp.isalnum() or len(exp) > 6:
            continue
        ev = str(item.get("event_type") or "").strip()
        urls = item.get("urls") or {}
        if not urls.get("draft") or not urls.get("game"):
            continue
        if ev not in ("PremierDraftCombined", "PremierDraft", "QuickDraft", "PickTwoDraft", "TradDraft"):
            continue
        if exp not in by_exp:
            by_exp[exp] = []
            exp_order.append(exp)
        by_exp[exp].append(item)

    target_exps = exp_order[: max(1, max_sets)]

    # Load existing manifest to skip unchanged (expansion, format) pairs.
    existing_dates: dict[tuple[str, str], str] = {}
    manifest_path = out_dir / "manifest.json"
    if manifest_path.is_file():
        try:
            m = json.loads(manifest_path.read_text(encoding="utf-8"))
            for d in m.get("datasets", []):
                existing_dates[(d["expansion"].upper(), d["format"])] = str(d.get("dataset_date", ""))
        except Exception:
            pass

    plan: list[tuple[str, str, str, str, str]] = []
    for exp in target_exps:
        entries = {e["event_type"]: e for e in by_exp[exp]}
        chosen_formats: list[str] = []
        if "PremierDraftCombined" in entries:
            chosen_formats.append("PremierDraftCombined")
        elif "PremierDraft" in entries:
            chosen_formats.append("PremierDraft")
        if "QuickDraft" in entries:
            chosen_formats.append("QuickDraft")
        if "PickTwoDraft" in entries:
            chosen_formats.append("PickTwoDraft")
        if include_trad and "TradDraft" in entries:
            chosen_formats.append("TradDraft")
        if not chosen_formats and "TradDraft" in entries:
            chosen_formats.append("TradDraft")

        for fmt in chosen_formats:
            e = entries[fmt]
            last_upd = str(e.get("last_updated") or datetime.now(timezone.utc).strftime("%Y-%m-%d"))
            cur_date = existing_dates.get((exp, fmt), "")
            if cur_date and cur_date >= last_upd and (out_dir / f"{exp}_{fmt}.json").is_file():
                print(f"  [skip] {exp} {fmt} already up to date ({cur_date} >= {last_upd})")
                continue
            urls = e["urls"]
            plan.append((exp, fmt, last_upd, urls["draft"], urls["game"]))

    if not plan:
        print(f"All top {len(target_exps)} sets in manifest are already up to date.")
        return 0

    cards_url = f"{host.rstrip('/')}/analysis_data/cards/cards.csv"
    print(f"Downloading shared cards metadata once: {cards_url}")
    cards_bytes = download_bytes(cards_url)

    for exp, fmt, last_upd, draft_url, game_url in plan:
        print(f"Syncing {exp} {fmt} (updated {last_upd})...")
        draft_bytes = download_bytes(draft_url, timeout=240)
        game_bytes = download_bytes(game_url, timeout=240)
        meta = parse_cards_csv(cards_bytes, exp)
        d_stats = aggregate_draft_csv(draft_bytes)
        g_stats, targets, total_games = aggregate_game_csv(game_bytes, meta)
        payload = build_dataset_json(exp, fmt, meta, d_stats, g_stats, targets, total_games, last_upd)
        out_file = write_dataset_and_manifest(out_dir, payload)
        print(f"  -> Wrote {out_file} ({total_games:,} games, {len(payload['filters']['ALL']['cards'])} cards)")

    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Aggregate 17Lands CC BY 4.0 Public Data Sets into compact JSON."
    )
    parser.add_argument("--set", dest="expansion", help="Expansion set code (e.g. TRK)")
    parser.add_argument(
        "--format",
        dest="fmt",
        default="PremierDraft",
        help="Format name (e.g. PremierDraft, PremierDraftCombined, QuickDraft, TradDraft)",
    )
    parser.add_argument(
        "--host",
        default=os.environ.get("RHYSTIC_17LANDS_HOST", DEFAULT_HOST),
        help=f"Configurable public dataset host (default: {DEFAULT_HOST})",
    )
    parser.add_argument(
        "--sync-catalog",
        action="store_true",
        help="Auto-discover and sync the latest active MTGA draft sets from 17Lands' public catalog",
    )
    parser.add_argument(
        "--catalog-url",
        default=os.environ.get("RHYSTIC_17LANDS_CATALOG_URL", DEFAULT_CATALOG_URL),
        help=f"Public dataset catalog URL (default: {DEFAULT_CATALOG_URL})",
    )
    parser.add_argument(
        "--max-sets",
        type=int,
        default=8,
        help="Maximum number of recent sets to sync in --sync-catalog mode (default: 8)",
    )
    parser.add_argument(
        "--include-trad",
        action="store_true",
        help="Also sync TradDraft alongside Premier/Quick/PickTwo in --sync-catalog mode",
    )
    parser.add_argument("--out-dir", default="datasets", help="Output directory for JSON + manifest.json")
    parser.add_argument("--self-test", action="store_true", help="Run offline unit self-test")
    args = parser.parse_args()

    if args.self_test:
        return run_self_test()

    if args.sync_catalog:
        return sync_from_catalog(
            Path(args.out_dir),
            args.catalog_url,
            args.host,
            max_sets=args.max_sets,
            include_trad=args.include_trad,
        )

    if not args.expansion:
        parser.error("--set or --sync-catalog is required (or pass --self-test)")

    exp = args.expansion.strip().upper()
    fmt = args.fmt.strip()
    host = args.host.rstrip("/")

    cards_url = f"{host}/analysis_data/cards/cards.csv"
    draft_url = f"{host}/analysis_data/draft_data/draft_data_public.{exp}.{fmt}.csv.gz"
    game_url = f"{host}/analysis_data/game_data/game_data_public.{exp}.{fmt}.csv.gz"

    print(f"Downloading cards metadata: {cards_url}")
    cards_bytes = download_bytes(cards_url)
    print(f"Downloading draft data: {draft_url}")
    draft_bytes = download_bytes(draft_url)
    print(f"Downloading game data: {game_url}")
    game_bytes = download_bytes(game_url)

    meta = parse_cards_csv(cards_bytes, exp)
    d_stats = aggregate_draft_csv(draft_bytes)
    g_stats, targets, total_games = aggregate_game_csv(game_bytes, meta)

    today = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    payload = build_dataset_json(exp, fmt, meta, d_stats, g_stats, targets, total_games, today)
    out_file = write_dataset_and_manifest(Path(args.out_dir), payload)
    print(f"Wrote {out_file} ({total_games:,} games, {len(payload['filters']['ALL']['cards'])} cards)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
