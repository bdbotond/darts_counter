#!/usr/bin/env python3
"""
Zero-dependency local HTTP + Server-Sent Events (SSE) server for Darts Counter.
Allows smartphones and secondary screens to connect over Wi-Fi, Hotspot, or Bluetooth PAN.

Usage:
    python3 server.py [port]
"""

import sys
import os
import re
import ssl
import csv
import json
import time
import base64
import socket
import queue
import posixpath
import threading
from datetime import datetime
from urllib.parse import urlparse, parse_qs, quote
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler

PORT = int(sys.argv[1]) if len(sys.argv) > 1 else 8000
HTTPS_PORT = PORT + 1
DIRECTORY = os.path.dirname(os.path.abspath(__file__))
https_running = False

# Dataset manager for staging, labeling, and saving dart photos
class DatasetManager:
    CSV_HEADER = [
        "timestamp", "match_id", "leg", "visit", "player",
        "dart_index", "darts_thrown", "dart_label", "dart_score", "dart_multiplier",
        "visit_total", "entered_score", "double_attempts", "double_hit", "is_bust", "outcome", "filename"
    ]

    def __init__(self, root_dir):
        self.lock = threading.Lock()
        self.base_dir = os.path.join(root_dir, "photo_counter", "captured_dataset")
        self.images_dir = os.path.join(self.base_dir, "images")
        self.pending_dir = os.path.join(self.images_dir, "pending")
        self.unlabeled_dir = os.path.join(self.images_dir, "unlabeled")
        self.csv_path = os.path.join(self.base_dir, "labels.csv")
        self.jsonl_path = os.path.join(self.base_dir, "labels.jsonl")
        self.tls_dir = os.path.join(self.base_dir, ".tls")
        self.staged = {}
        self.committed_info = {}
        self.commit_history = {}
        self.ensure_dirs()
        self.recover_pending()

    def ensure_dirs(self):
        os.makedirs(self.images_dir, exist_ok=True)
        os.makedirs(self.pending_dir, exist_ok=True)
        os.makedirs(self.unlabeled_dir, exist_ok=True)
        os.makedirs(self.tls_dir, exist_ok=True)
        if not os.path.exists(self.csv_path):
            with open(self.csv_path, "w", newline="", encoding="utf-8") as f:
                writer = csv.writer(f)
                writer.writerow(self.CSV_HEADER)

    def _pending_paths(self, visit_key, dart_idx):
        clean_vk = re.sub(r"[^a-zA-Z0-9_-]", "_", str(visit_key or "visit"))
        base_name = f"{clean_vk}_d{dart_idx}"
        img_path = os.path.join(self.pending_dir, f"{base_name}.jpg")
        meta_path = os.path.join(self.pending_dir, f"{base_name}.json")
        return img_path, meta_path

    def recover_pending(self):
        with self.lock:
            if not os.path.exists(self.pending_dir):
                return
            now_ts = time.time()
            for fname in os.listdir(self.pending_dir):
                if not fname.endswith(".json"):
                    continue
                meta_path = os.path.join(self.pending_dir, fname)
                img_path = os.path.splitext(meta_path)[0] + ".jpg"
                try:
                    mtime = os.path.getmtime(meta_path)
                    if (now_ts - mtime) > 86400:
                        if os.path.exists(img_path):
                            dest = os.path.join(self.unlabeled_dir, os.path.basename(img_path))
                            os.replace(img_path, dest)
                        os.remove(meta_path)
                        continue

                    if not os.path.exists(img_path):
                        os.remove(meta_path)
                        continue

                    with open(meta_path, "r", encoding="utf-8") as f:
                        meta = json.load(f)
                    with open(img_path, "rb") as f:
                        img_bytes = f.read()

                    vk = meta.get("visit_key")
                    dart_idx = self._safe_int(meta.get("dart_index"), 1)
                    if vk:
                        if vk not in self.staged:
                            self.staged[vk] = {}
                        self.staged[vk][dart_idx] = {
                            "image_bytes": img_bytes,
                            "timestamp": meta.get("timestamp"),
                            "captured_at": meta.get("captured_at") or mtime,
                            "version": str(int((meta.get("captured_at") or mtime) * 1000)),
                            "match_id": meta.get("match_id"),
                            "leg_index": meta.get("leg_index", 1),
                            "visit_number": meta.get("visit_number", 1)
                        }
                except Exception:
                    pass

    @staticmethod
    def _safe_int(val, default=0):
        try:
            return int(val) if val is not None and str(val).strip() != "" else default
        except (ValueError, TypeError):
            return default

    @staticmethod
    def _align_dart(dart_breakdown, k, p_count):
        b_count = len(dart_breakdown)
        hit_indices = [
            i for i, item in enumerate(dart_breakdown)
            if isinstance(item, dict) and item.get("score", 0) > 0 and str(item.get("label", "")).lower() != "miss"
        ]
        h_count = len(hit_indices)
        if p_count == b_count:
            return k + 1, dart_breakdown[k], None
        if p_count == h_count and p_count < b_count:
            b_idx = hit_indices[k]
            return b_idx + 1, dart_breakdown[b_idx], None
        if p_count > b_count:
            if k < b_count:
                return k + 1, dart_breakdown[k], None
            return k + 1, None, f"d{k + 1}_unmatched"
        return k + 1, None, f"d{k + 1}_ambiguous"

    def stage_capture(self, visit_key, match_id, leg_index, visit_number, dart_index, image_bytes, timestamp=None, captured_at_ms=None):
        with self.lock:
            ts = timestamp or datetime.now().strftime("%Y%m%d_%H%M%S")
            dart_idx = self._safe_int(dart_index, 1)
            if visit_key in self.committed_info:
                info = self.committed_info[visit_key]
                eff_darts = info.get("dartsCount", 3)
                existing = self.commit_history.get(visit_key, [])
                tag = f"_d{dart_idx}_"
                if any(tag in fn for fn in existing):
                    return len(existing)

                bd = info.get("dartBreakdown")
                used = info.setdefault("usedIndices", set())
                item = None
                override = None
                if isinstance(bd, list) and len(bd) > 0:
                    # Fit into breakdown only if slot is unused and within breakdown bounds
                    if 1 <= dart_idx <= len(bd) and dart_idx not in used and not info.get("alignedUnseenMiss"):
                        item = bd[dart_idx - 1]
                    else:
                        override = f"d{dart_idx}_unmatched"
                used.add(dart_idx)
                files = self._write_dart_file(
                    ts, info.get("matchId") or match_id, info.get("legIndex", 1), info.get("visitNumber", 1),
                    info.get("player", ""), dart_idx, eff_darts, image_bytes,
                    info.get("score", 0), info.get("enteredScore", 0),
                    info.get("doubleAttempts", 0), info.get("doubleHit", 0),
                    info.get("bust", False), info.get("legWon", False), info.get("matchWon", False),
                    dart_item=item, label_override=override
                )
                self.commit_history.setdefault(visit_key, []).extend(files)
                return len(self.commit_history[visit_key])

            try:
                captured_at = float(captured_at_ms) / 1000.0 if captured_at_ms is not None else time.time()
            except (ValueError, TypeError):
                captured_at = time.time()
            img_path, meta_path = self._pending_paths(visit_key, dart_idx)
            try:
                with open(img_path, "wb") as f:
                    f.write(image_bytes)
                with open(meta_path, "w", encoding="utf-8") as f:
                    json.dump({
                        "visit_key": visit_key,
                        "match_id": match_id,
                        "leg_index": leg_index,
                        "visit_number": visit_number,
                        "dart_index": dart_idx,
                        "timestamp": ts,
                        "captured_at": captured_at
                    }, f)
            except Exception:
                pass

            if visit_key not in self.staged:
                self.staged[visit_key] = {}
            self.staged[visit_key][dart_idx] = {
                "image_bytes": image_bytes,
                "timestamp": ts,
                "captured_at": captured_at,
                "version": str(int(captured_at * 1000)),
                "match_id": match_id,
                "leg_index": leg_index,
                "visit_number": visit_number
            }
            return len(self.staged[visit_key])

    def unstage_dart(self, visit_key, dart_index):
        with self.lock:
            dart_idx = self._safe_int(dart_index, 1)
            img_path, meta_path = self._pending_paths(visit_key, dart_idx)
            try:
                if os.path.exists(img_path): os.remove(img_path)
                if os.path.exists(meta_path): os.remove(meta_path)
            except Exception:
                pass
            if visit_key in self.staged:
                self.staged[visit_key].pop(dart_idx, None)
                return len(self.staged[visit_key])
            return 0

    def _write_dart_file(self, ts, match_id, leg, visit, player, dart_idx, darts_thrown, image_bytes, total_score, entered_score, double_attempts, double_hit, is_bust, leg_won, match_won, dart_item=None, label_override=None):
        clean_match = re.sub(r"[^a-zA-Z0-9_-]", "", str(match_id or "match"))
        d_label = f"d{dart_idx}"
        d_score = ""
        d_mult = ""
        dart_caused_bust = bool(is_bust) and (dart_idx == darts_thrown)

        if label_override:
            d_label = label_override
            d_score = ""
            d_mult = 0
        elif isinstance(dart_item, dict):
            d_label = str(dart_item.get("label", dart_item.get("score", f"d{dart_idx}")))
            d_score = dart_item.get("score", 0)
            d_mult = dart_item.get("multiplier", 1)
        elif is_bust:
            if dart_caused_bust:
                d_label = f"d{dart_idx}_over{entered_score}" if entered_score > 0 else f"d{dart_idx}_BUST"
                d_score = entered_score
                d_mult = 1
            else:
                d_label = f"d{dart_idx}"
                d_score = ""
                d_mult = 1
        else:
            d_label = f"d{dart_idx}"
            d_score = ""
            d_mult = 1

        clean_label = re.sub(r"[^a-zA-Z0-9_-]", "", d_label)
        if match_won:
            outcome = "MATCH_WIN"
            outcome_tag = f"_WIN_{darts_thrown}d"
        elif leg_won:
            outcome = "LEG_WIN"
            outcome_tag = f"_WIN_{darts_thrown}d"
        elif is_bust:
            outcome = "BUST"
            over_tag = f"_over{entered_score}" if (entered_score > 0 and total_score == 0) else ""
            outcome_tag = f"{over_tag}_BUST_{darts_thrown}d"
        else:
            outcome = "NORMAL"
            outcome_tag = f"_{darts_thrown}d" if darts_thrown < 3 else ""

        filename = f"{ts}_{clean_match}_L{leg}_V{int(visit):02d}_d{dart_idx}_{clean_label}_tot{total_score}{outcome_tag}.jpg"
        filepath = os.path.join(self.images_dir, filename)
        with open(filepath, "wb") as f:
            f.write(image_bytes)

        row = [
            ts, clean_match, leg, visit, player,
            dart_idx, darts_thrown, clean_label, d_score, d_mult,
            total_score, entered_score, double_attempts, double_hit, bool(is_bust), outcome, filename
        ]
        with open(self.csv_path, "a", newline="", encoding="utf-8") as f:
            writer = csv.writer(f)
            writer.writerow(row)

        record = {
            "timestamp": ts, "match_id": clean_match, "leg": leg, "visit": visit,
            "player": player, "dart_index": dart_idx, "darts_thrown": darts_thrown,
            "dart_label": clean_label, "dart_score": d_score, "dart_multiplier": d_mult,
            "visit_total": total_score, "entered_score": entered_score,
            "double_attempts": double_attempts, "double_hit": double_hit,
            "is_bust": bool(is_bust), "dart_caused_bust": dart_caused_bust,
            "leg_won": bool(leg_won), "match_won": bool(match_won),
            "outcome": outcome, "filename": filename
        }
        with open(self.jsonl_path, "a", encoding="utf-8") as f:
            f.write(json.dumps(record) + "\n")

        return [filename]

    def commit_visit(self, visit_key, match_id, leg_index, visit_number, player, score, entered_score=None, darts_count=3, double_attempts=0, double_hit=0, bust=False, leg_won=False, match_won=False, dart_breakdown=None):
        with self.lock:
            if visit_key in self.commit_history and visit_key not in self.staged:
                return self.commit_history[visit_key]

            ts = datetime.now().strftime("%Y%m%d_%H%M%S")
            staged_darts = self.staged.pop(visit_key, {})
            max_staged = max(staged_darts.keys()) if staged_darts else 0
            has_breakdown = isinstance(dart_breakdown, list) and len(dart_breakdown) > 0
            if has_breakdown:
                effective_darts = min(max(len(dart_breakdown), max_staged, 1), 3)
            else:
                effective_darts = min(max(self._safe_int(darts_count, 3), max_staged, 1), 3)

            score_val = self._safe_int(score, 0)
            raw_entered = self._safe_int(entered_score, score_val)
            leg_val = self._safe_int(leg_index, 1)
            visit_val = self._safe_int(visit_number, 1)
            dbl_att = self._safe_int(double_attempts, 0)
            dbl_hit = self._safe_int(double_hit, 1 if (leg_won and dbl_att > 0) else 0)
            self.committed_info[visit_key] = {
                "matchId": match_id, "legIndex": leg_val, "visitNumber": visit_val,
                "player": player, "score": score_val, "enteredScore": raw_entered,
                "dartsCount": effective_darts, "doubleAttempts": dbl_att, "doubleHit": dbl_hit,
                "bust": bool(bust), "legWon": bool(leg_won), "matchWon": bool(match_won),
                "dartBreakdown": dart_breakdown
            }

            # Order sparse slots chronologically by capture time (fallback to slot index)
            ordered = sorted(
                staged_darts.items(),
                key=lambda kv: (kv[1].get("captured_at") or 0.0, kv[0])
            )
            p_count = len(ordered)
            used_indices = set()
            aligned_unseen_miss = False

            saved_files = []
            for k, (slot_idx, d) in enumerate(ordered):
                dart_item = None
                label_override = None
                if has_breakdown:
                    out_idx, dart_item, label_override = self._align_dart(dart_breakdown, k, p_count)
                    if out_idx != k + 1:
                        aligned_unseen_miss = True
                else:
                    out_idx = slot_idx
                used_indices.add(out_idx)

                files = self._write_dart_file(
                    d.get("timestamp") or ts, match_id, leg_val, visit_val,
                    player, out_idx, effective_darts, d["image_bytes"],
                    score_val, raw_entered, dbl_att, dbl_hit, bust, leg_won, match_won,
                    dart_item=dart_item, label_override=label_override
                )
                saved_files.extend(files)
                img_p, meta_p = self._pending_paths(visit_key, slot_idx)
                try:
                    if os.path.exists(img_p): os.remove(img_p)
                    if os.path.exists(meta_p): os.remove(meta_p)
                except Exception:
                    pass

            self.committed_info[visit_key]["usedIndices"] = used_indices
            self.committed_info[visit_key]["alignedUnseenMiss"] = aligned_unseen_miss
            self.commit_history[visit_key] = saved_files
            return saved_files

    def undo_visit(self, visit_key):
        with self.lock:
            files_to_remove = set(self.commit_history.pop(visit_key, []))
            self.committed_info.pop(visit_key, None)
            m_vk = re.match(r"^(.+)_L(\d+)_V(\d+)$", str(visit_key or ""))
            vk_match_id = m_vk.group(1) if m_vk else ""
            vk_leg_index = int(m_vk.group(2)) if m_vk else 1
            vk_visit_number = int(m_vk.group(3)) if m_vk else 1
            if not files_to_remove and m_vk and os.path.exists(self.images_dir):
                clean_m = re.sub(r"[^a-zA-Z0-9_-]", "", vk_match_id)
                token = f"_{clean_m}_L{vk_leg_index}_V{vk_visit_number:02d}_"
                files_to_remove = {fn for fn in os.listdir(self.images_dir) if token in fn}
            if not files_to_remove:
                return False

            restored = {}
            for fname in files_to_remove:
                fpath = os.path.join(self.images_dir, fname)
                if os.path.exists(fpath):
                    try:
                        with open(fpath, "rb") as f:
                            img_bytes = f.read()
                        m = re.search(r"_d([123])_", fname)
                        idx = int(m.group(1)) if m else (len(restored) + 1)
                        now_ts = time.time()
                        restored[idx] = {
                            "image_bytes": img_bytes,
                            "timestamp": "",
                            "captured_at": now_ts + idx * 0.001,
                            "version": str(int(now_ts * 1000)),
                            "match_id": vk_match_id,
                            "leg_index": vk_leg_index,
                            "visit_number": vk_visit_number,
                            "meta": {}
                        }
                        os.remove(fpath)
                    except Exception:
                        pass
            if restored:
                self.staged[visit_key] = restored
                for idx, r_item in restored.items():
                    img_p, meta_p = self._pending_paths(visit_key, idx)
                    try:
                        with open(img_p, "wb") as f:
                            f.write(r_item["image_bytes"])
                        with open(meta_p, "w", encoding="utf-8") as f:
                            json.dump({
                                "visit_key": visit_key,
                                "match_id": vk_match_id,
                                "leg_index": vk_leg_index,
                                "visit_number": vk_visit_number,
                                "dart_index": idx,
                                "timestamp": r_item.get("timestamp", ""),
                                "captured_at": r_item.get("captured_at")
                            }, f)
                    except Exception:
                        pass

            if os.path.exists(self.csv_path):
                rows = []
                with open(self.csv_path, "r", newline="", encoding="utf-8") as f:
                    reader = csv.reader(f)
                    for r in reader:
                        if len(r) >= 12 and r[-1] in files_to_remove:
                            continue
                        rows.append(r)
                tmp_csv = self.csv_path + ".tmp"
                with open(tmp_csv, "w", newline="", encoding="utf-8") as f:
                    writer = csv.writer(f)
                    writer.writerows(rows)
                os.replace(tmp_csv, self.csv_path)

            if os.path.exists(self.jsonl_path):
                lines = []
                with open(self.jsonl_path, "r", encoding="utf-8") as f:
                    for line in f:
                        line_str = line.strip()
                        if not line_str:
                            continue
                        try:
                            obj = json.loads(line_str)
                            if obj.get("filename") in files_to_remove:
                                continue
                            lines.append(line_str)
                        except Exception:
                            lines.append(line_str)
                tmp_jsonl = self.jsonl_path + ".tmp"
                with open(tmp_jsonl, "w", encoding="utf-8") as f:
                    for line_str in lines:
                        f.write(line_str + "\n")
                os.replace(tmp_jsonl, self.jsonl_path)

            return True

    def get_staged_count(self, visit_key):
        with self.lock:
            if visit_key in self.staged:
                return len(self.staged[visit_key])
            if visit_key in self.commit_history:
                return len(self.commit_history[visit_key])
            return 0

    def get_staged_thumbs(self, visit_key):
        with self.lock:
            thumbs = [None, None, None]
            if visit_key in self.staged:
                vk_enc = quote(str(visit_key), safe="")
                for idx in (1, 2, 3):
                    d = self.staged[visit_key].get(idx)
                    if d and d.get("image_bytes"):
                        ver = d.get("version") or d.get("timestamp") or "1"
                        thumbs[idx - 1] = f"/api/camera/thumb?visitKey={vk_enc}&dart={idx}&v={ver}"
            return thumbs

    def get_staged_image(self, visit_key, dart_idx):
        with self.lock:
            d = self.staged.get(visit_key, {}).get(self._safe_int(dart_idx, 1))
            return d.get("image_bytes") if d else None

    def get_saved_image(self, filename):
        if not filename or os.path.basename(filename) != filename or not filename.endswith(".jpg"):
            return None
        base_real = os.path.realpath(self.images_dir)
        target_real = os.path.realpath(os.path.join(self.images_dir, filename))
        if not target_real.startswith(base_real + os.sep) or not os.path.isfile(target_real):
            return None
        try:
            with open(target_real, "rb") as f:
                return f.read()
        except Exception:
            return None

    def get_recent_visits(self, limit=15):
        limit = max(1, min(self._safe_int(limit, 15), 50))
        with self.lock:
            if not os.path.exists(self.jsonl_path):
                return []
            records = []
            try:
                with open(self.jsonl_path, "r", encoding="utf-8") as f:
                    for line in f:
                        s = line.strip()
                        if not s:
                            continue
                        try:
                            records.append(json.loads(s))
                        except Exception:
                            pass
            except Exception:
                return []

        visits = []
        visit_map = {}
        for rec in reversed(records):
            m_id = rec.get("match_id", "")
            leg = rec.get("leg", 1)
            vis = rec.get("visit", 1)
            vk = f"{m_id}_L{leg}_V{vis}"
            fname = rec.get("filename", "")
            has_file = bool(fname and os.path.basename(fname) == fname and os.path.isfile(os.path.join(self.images_dir, fname)))
            if not has_file:
                continue
            if vk not in visit_map:
                if len(visits) >= limit:
                    break
                entry = {
                    "visitKey": vk,
                    "matchId": m_id,
                    "leg": leg,
                    "visit": vis,
                    "player": rec.get("player", ""),
                    "visitTotal": rec.get("visit_total", 0),
                    "enteredScore": rec.get("entered_score", rec.get("visit_total", 0)),
                    "outcome": rec.get("outcome", "NORMAL"),
                    "isBust": bool(rec.get("is_bust")),
                    "timestamp": rec.get("timestamp", ""),
                    "darts": []
                }
                visit_map[vk] = entry
                visits.append(entry)
            visit_map[vk]["darts"].append({
                "dartIndex": rec.get("dart_index", 1),
                "label": rec.get("dart_label", ""),
                "score": rec.get("dart_score", ""),
                "multiplier": rec.get("dart_multiplier", 1),
                "filename": fname,
                "imageUrl": f"/api/dataset/image?file={quote(fname, safe='')}"
            })

        for v in visits:
            v["darts"].sort(key=lambda d: self._safe_int(d.get("dartIndex"), 1))
        return visits

    def reset_visit(self, visit_key=None):
        with self.lock:
            if visit_key:
                if visit_key in self.staged:
                    for d_idx in list(self.staged[visit_key].keys()):
                        img_p, meta_p = self._pending_paths(visit_key, d_idx)
                        try:
                            if os.path.exists(img_p): os.remove(img_p)
                            if os.path.exists(meta_p): os.remove(meta_p)
                        except Exception:
                            pass
                    self.staged.pop(visit_key, None)
            else:
                self.staged.clear()
                if os.path.exists(self.pending_dir):
                    for fn in os.listdir(self.pending_dir):
                        try:
                            os.remove(os.path.join(self.pending_dir, fn))
                        except Exception:
                            pass

dataset_mgr = DatasetManager(DIRECTORY)

def ensure_tls_cert(tls_dir, ips):
    cert_path = os.path.join(tls_dir, "cert.pem")
    key_path = os.path.join(tls_dir, "key.pem")
    if os.path.exists(cert_path) and os.path.exists(key_path):
        try:
            import ipaddress
            from cryptography import x509
            with open(cert_path, "rb") as f:
                existing = x509.load_pem_x509_certificate(f.read())
            san_ips = {str(ip) for ip in existing.extensions.get_extension_for_class(x509.SubjectAlternativeName).value.get_values_for_type(x509.IPAddress)}
            if all(ip in san_ips for ip in ips):
                return cert_path, key_path
        except Exception:
            return cert_path, key_path

    try:
        import datetime
        import ipaddress
        from cryptography import x509
        from cryptography.x509.oid import NameOID
        from cryptography.hazmat.primitives import hashes, serialization
        from cryptography.hazmat.primitives.asymmetric import rsa

        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        subject = issuer = x509.Name([x509.NameAttribute(NameOID.COMMON_NAME, "DartsCounterLocal")])
        sans = [x509.DNSName("localhost"), x509.IPAddress(ipaddress.IPv4Address("127.0.0.1"))]
        for ip in ips:
            try:
                sans.append(x509.IPAddress(ipaddress.IPv4Address(ip)))
            except Exception:
                pass

        now = datetime.datetime.now(datetime.timezone.utc)
        cert = (
            x509.CertificateBuilder()
            .subject_name(subject)
            .issuer_name(issuer)
            .public_key(key.public_key())
            .serial_number(x509.random_serial_number())
            .not_valid_before(now - datetime.timedelta(days=1))
            .not_valid_after(now + datetime.timedelta(days=365))
            .add_extension(x509.SubjectAlternativeName(sans), critical=False)
            .sign(key, hashes.SHA256())
        )

        with open(key_path, "wb") as f:
            f.write(key.private_bytes(
                encoding=serialization.Encoding.PEM,
                format=serialization.PrivateFormat.TraditionalOpenSSL,
                encryption_algorithm=serialization.NoEncryption()
            ))
        with open(cert_path, "wb") as f:
            f.write(cert.public_bytes(serialization.Encoding.PEM))

        return cert_path, key_path
    except Exception as e:
        print(f"Notice: TLS certificate creation skipped ({e}). HTTPS camera server will be disabled.")
        return None, None

# Thread-safe event hub for SSE clients (multi-board scoped)
def normalize_board_id(val):
    if val is None:
        return "1"
    s = re.sub(r"[^a-zA-Z0-9_-]", "", str(val).strip())[:16]
    return s or "1"


class EventHub:
    MAX_PREVIEW_BYTES = 512 * 1024

    def __init__(self):
        self.lock = threading.Lock()
        # queue -> {"role": "host"|"overview"|"board"|"all", "board_id": str|None}
        self.listeners = {}
        self.board_states = {}
        self.board_camera_states = {}
        self.tournament_state = None
        self.board_config = {
            "boardCount": 1,
            "boards": [{"id": "1", "label": "Board 1"}]
        }
        # board_id -> {"cond": Condition, "bytes": bytes|None, "seq": int, "ts": float}
        self.previews = {}

    @property
    def latest_state(self):
        with self.lock:
            if "1" in self.board_states and self.board_states["1"] is not None:
                return self.board_states["1"]
            for st in self.board_states.values():
                if st is not None:
                    return st
            return None

    @latest_state.setter
    def latest_state(self, val):
        with self.lock:
            bid = normalize_board_id(val.get("boardId")) if isinstance(val, dict) else "1"
            self.board_states[bid] = val

    @property
    def latest_camera_state(self):
        with self.lock:
            return self.board_camera_states.get("1")

    @latest_camera_state.setter
    def latest_camera_state(self, val):
        with self.lock:
            bid = normalize_board_id(val.get("boardId")) if isinstance(val, dict) else "1"
            self.board_camera_states[bid] = val

    def _get_preview_slot(self, board_id="1"):
        bid = normalize_board_id(board_id)
        with self.lock:
            slot = self.previews.get(bid)
            if slot is None:
                slot = {
                    "cond": threading.Condition(),
                    "bytes": None,
                    "seq": 0,
                    "ts": 0.0
                }
                self.previews[bid] = slot
            return slot

    def set_preview(self, frame_bytes, board_id="1"):
        if not frame_bytes or len(frame_bytes) > self.MAX_PREVIEW_BYTES:
            return False
        slot = self._get_preview_slot(board_id)
        with slot["cond"]:
            slot["bytes"] = frame_bytes
            slot["seq"] += 1
            slot["ts"] = time.time()
            slot["cond"].notify_all()
        return True

    def wait_preview(self, last_seq, timeout=2.0, board_id="1"):
        slot = self._get_preview_slot(board_id)
        with slot["cond"]:
            if slot["seq"] == last_seq:
                slot["cond"].wait(timeout=timeout)
            return slot["bytes"], slot["seq"], slot["ts"]

    @staticmethod
    def _safe_put(q, msg):
        try:
            if q.full():
                try:
                    q.get_nowait()
                except queue.Empty:
                    pass
            q.put_nowait(msg)
            return True
        except Exception:
            return False

    def add_listener(self, q, board_id=None, role=None):
        eff_role = role if role in ("host", "overview", "board", "all") else ("board" if board_id else "all")
        eff_bid = normalize_board_id(board_id) if (eff_role == "board" or board_id) else None
        if eff_role != "board" and role in ("host", "overview"):
            eff_bid = None
        with self.lock:
            self.listeners[q] = {"role": eff_role, "board_id": eff_bid}
            if eff_role == "host":
                for bid, cam in list(self.board_camera_states.items()):
                    if cam is not None:
                        self._safe_put(q, {"type": "CAMERA_STATE", "boardId": bid, "payload": cam})
                return
            if self.board_config:
                self._safe_put(q, {"type": "BOARD_CONFIG", "payload": self.board_config})
            if eff_role == "board":
                st = self.board_states.get(eff_bid)
                if st:
                    self._safe_put(q, {"type": "GAME_STATE", "boardId": eff_bid, "payload": st})
                else:
                    self._safe_put(q, {"type": "GAME_STATE", "boardId": eff_bid, "payload": {"active": False, "boardId": eff_bid}})
                cam = self.board_camera_states.get(eff_bid)
                if cam:
                    self._safe_put(q, {"type": "CAMERA_STATE", "boardId": eff_bid, "payload": cam})
            else:
                if self.tournament_state is not None:
                    self._safe_put(q, {"type": "TOURNAMENT_STATE", "payload": self.tournament_state})
                for bid, st in list(self.board_states.items()):
                    if st is not None:
                        self._safe_put(q, {"type": "GAME_STATE", "boardId": bid, "payload": st})
                if eff_role == "all":
                    for bid, cam in list(self.board_camera_states.items()):
                        if cam is not None:
                            self._safe_put(q, {"type": "CAMERA_STATE", "boardId": bid, "payload": cam})

    def remove_listener(self, q):
        with self.lock:
            self.listeners.pop(q, None)

    def broadcast(self, message):
        if not isinstance(message, dict):
            return
        msg_type = message.get("type")
        payload = message.get("payload")
        raw_bid = message.get("boardId") or (payload.get("boardId") if isinstance(payload, dict) else None)
        bid = normalize_board_id(raw_bid) if raw_bid is not None else "1"

        with self.lock:
            if msg_type == "GAME_STATE":
                message["boardId"] = bid
                if isinstance(payload, dict):
                    payload["boardId"] = bid
                self.board_states[bid] = payload
            elif msg_type == "CAMERA_STATE":
                message["boardId"] = bid
                p = payload if isinstance(payload, dict) else {}
                p["boardId"] = bid
                if p.get("committed") or p.get("reset"):
                    self.board_camera_states[bid] = None
                elif not p.get("visitEndedEarly"):
                    self.board_camera_states[bid] = p
            elif msg_type == "REMOTE_ACTION":
                message["boardId"] = bid
                if isinstance(payload, dict):
                    payload["boardId"] = bid
            elif msg_type == "BOARD_CONFIG":
                if isinstance(payload, dict):
                    self.board_config = payload
                    valid_ids = {normalize_board_id(b.get("id")) for b in (payload.get("boards") or []) if isinstance(b, dict)}
                    if valid_ids:
                        for k in list(self.board_states.keys()):
                            if k not in valid_ids:
                                self.board_states.pop(k, None)
                        for k in list(self.board_camera_states.keys()):
                            if k not in valid_ids:
                                self.board_camera_states.pop(k, None)
            elif msg_type == "TOURNAMENT_STATE":
                self.tournament_state = payload

            dead = []
            for q, meta in list(self.listeners.items()):
                role = meta.get("role", "all")
                l_bid = meta.get("board_id")
                deliver = False
                if msg_type == "GAME_STATE":
                    deliver = (role in ("overview", "all")) or (role == "board" and l_bid == bid)
                elif msg_type == "CAMERA_STATE":
                    deliver = (role in ("host", "all")) or (role == "board" and l_bid == bid)
                elif msg_type == "REMOTE_ACTION":
                    deliver = (role in ("host", "all"))
                elif msg_type == "REQUEST_STATE":
                    deliver = (role in ("host", "all"))
                elif msg_type == "BOARD_CONFIG":
                    deliver = (role != "host")
                elif msg_type == "TOURNAMENT_STATE":
                    deliver = (role in ("overview", "all"))
                else:
                    deliver = True

                if deliver:
                    if not self._safe_put(q, message):
                        dead.append(q)
            for q in dead:
                self.listeners.pop(q, None)

hub = EventHub()

def get_local_ip_addresses():
    """Detect active local IPv4 addresses, prioritizing Wi-Fi/Hotspot over Ethernet and virtual bridges."""
    wifi_ips = []
    eth_ips = []
    other_ips = []

    # Method 1 (Linux): parse ip -4 -br addr show to identify interface types and operational state
    try:
        import subprocess
        out = subprocess.check_output(["ip", "-4", "-br", "addr", "show"], stderr=subprocess.DEVNULL).decode()
        for line in out.splitlines():
            parts = line.strip().split()
            if len(parts) < 3:
                continue
            ifname, state, addrs = parts[0], parts[1], parts[2:]
            if ifname == "lo" or state.upper() == "DOWN":
                continue
            if any(ifname.startswith(p) for p in ("docker", "br-", "veth", "virbr", "tun", "tap", "dummy")):
                continue
            for a in addrs:
                ip = a.split("/")[0]
                if ip.startswith("127."):
                    continue
                if any(ifname.startswith(w) for w in ("wl", "wifi", "wlan", "hotspot")):
                    wifi_ips.append(ip)
                elif any(ifname.startswith(e) for e in ("en", "eth")):
                    eth_ips.append(ip)
                else:
                    other_ips.append(ip)
    except Exception:
        pass

    # Method 2: Fallback (macOS / Windows / restricted Linux)
    if not wifi_ips and not eth_ips and not other_ips:
        seen = set()
        try:
            s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            s.connect(("8.8.8.8", 80))
            ip = s.getsockname()[0]
            if not ip.startswith("127."):
                seen.add(ip)
            s.close()
        except Exception:
            pass

        try:
            hostname = socket.gethostname()
            for info in socket.getaddrinfo(hostname, None, socket.AF_INET):
                ip = info[4][0]
                if not ip.startswith("127.") and not any(ip.startswith(f"172.{b}.") for b in range(16, 32)):
                    seen.add(ip)
        except Exception:
            pass

        for ip in seen:
            other_ips.append(ip)

    res = []
    for ip in wifi_ips + eth_ips + other_ips:
        if ip not in res:
            res.append(ip)
    if not res:
        res.append("127.0.0.1")
    return res

# Compact pure-python QR code generator (Version 1-6 Byte mode, Error Correction Level L)
# Generates valid SVG without external libraries
class MiniQR:
    # GF(256) math with primitive poly 0x11d (285)
    EXP = [0] * 512
    LOG = [0] * 256
    initialized = False

    @classmethod
    def init_gf(cls):
        if cls.initialized:
            return
        x = 1
        for i in range(255):
            cls.EXP[i] = x
            cls.LOG[x] = i
            x <<= 1
            if x & 0x100:
                x ^= 0x11d
        for i in range(255, 512):
            cls.EXP[i] = cls.EXP[i - 255]
        cls.initialized = True

    @classmethod
    def poly_mul(cls, p1, p2):
        res = [0] * (len(p1) + len(p2) - 1)
        for i, c1 in enumerate(p1):
            if c1 == 0:
                continue
            for j, c2 in enumerate(p2):
                if c2 == 0:
                    continue
                res[i + j] ^= cls.EXP[cls.LOG[c1] + cls.LOG[c2]]
        return res

    @classmethod
    def poly_mod(cls, dividend, divisor):
        res = list(dividend)
        for i in range(len(dividend) - len(divisor) + 1):
            coef = res[i]
            if coef != 0:
                for j in range(1, len(divisor)):
                    if divisor[j] != 0:
                        res[i + j] ^= cls.EXP[cls.LOG[divisor[j]] + cls.LOG[coef]]
        return res[len(dividend) - len(divisor) + 1:]

    @classmethod
    def rs_generator(cls, num_ec):
        g = [1]
        for i in range(num_ec):
            g = cls.poly_mul(g, [1, cls.EXP[i]])
        return g

    # Capacity table for Byte mode, EC level L
    # (version, total_codewords, ec_codewords, data_capacity_bytes)
    VERSIONS = [
        (1, 26, 7, 17),
        (2, 44, 10, 32),
        (3, 70, 15, 53),
        (4, 100, 20, 78),
        (5, 134, 26, 106),
        (6, 172, 36, 134),
    ]

    ALIGN_PATTERNS = {
        2: [6, 18],
        3: [6, 22],
        4: [6, 26],
        5: [6, 30],
        6: [6, 34],
    }

    @classmethod
    def encode(cls, text):
        cls.init_gf()
        data = text.encode("utf-8")
        ver_info = None
        for v, total_cw, ec_cw, cap in cls.VERSIONS:
            if len(data) <= cap:
                ver_info = (v, total_cw, ec_cw, cap)
                break
        if not ver_info:
            ver_info = cls.VERSIONS[-1]
            data = data[:ver_info[3]]

        version, total_cw, ec_cw, _cap = ver_info
        data_cw_count = total_cw - ec_cw
        size = 17 + version * 4

        # Mode indicator for byte: 0100 (4 bits)
        # Character count: 8 bits for ver 1-9
        bits = "0100" + f"{len(data):08b}"
        for b in data:
            bits += f"{b:08b}"
        # Terminator
        needed_bits = data_cw_count * 8
        bits += "0000"
        if len(bits) > needed_bits:
            bits = bits[:needed_bits]
        # Pad to multiple of 8
        if len(bits) % 8 != 0:
            bits += "0" * (8 - (len(bits) % 8))
        # Pad bytes 236 and 17
        pad_bytes = ["11101100", "00010001"]
        pad_idx = 0
        while len(bits) < needed_bits:
            bits += pad_bytes[pad_idx % 2]
            pad_idx += 1

        data_bytes = [int(bits[i:i+8], 2) for i in range(0, len(bits), 8)]
        if version == 6:
            # Version 6-L uses 2 interleaved RS blocks of (68 data + 18 EC)
            gen_poly = cls.rs_generator(18)
            b1_data, b2_data = data_bytes[:68], data_bytes[68:]
            b1_ec = cls.poly_mod(b1_data + [0] * 18, gen_poly)
            b2_ec = cls.poly_mod(b2_data + [0] * 18, gen_poly)
            all_codewords = (
                [x for pair in zip(b1_data, b2_data) for x in pair]
                + [x for pair in zip(b1_ec, b2_ec) for x in pair]
            )
        else:
            gen_poly = cls.rs_generator(ec_cw)
            to_encode = data_bytes + [0] * ec_cw
            ec_bytes = cls.poly_mod(to_encode, gen_poly)
            all_codewords = data_bytes + ec_bytes

        # Convert to bitstream
        final_bits = "".join(f"{b:08b}" for b in all_codewords)

        # Build matrix
        matrix = [[None] * size for _ in range(size)]
        reserved = [[False] * size for _ in range(size)]

        def set_func(r, c, val):
            matrix[r][c] = val
            reserved[r][c] = True

        # Finder patterns
        def add_finder(start_r, start_c):
            for r in range(7):
                for c in range(7):
                    is_black = (r in (0, 6) or c in (0, 6) or (2 <= r <= 4 and 2 <= c <= 4))
                    set_func(start_r + r, start_c + c, 1 if is_black else 0)
            # Separator
            for r in range(-1, 8):
                for c in range(-1, 8):
                    rr, cc = start_r + r, start_c + c
                    if 0 <= rr < size and 0 <= cc < size and not reserved[rr][cc]:
                        set_func(rr, cc, 0)

        add_finder(0, 0)
        add_finder(0, size - 7)
        add_finder(size - 7, 0)

        # Timing patterns
        for i in range(8, size - 8):
            if not reserved[6][i]:
                set_func(6, i, 1 if i % 2 == 0 else 0)
            if not reserved[i][6]:
                set_func(i, 6, 1 if i % 2 == 0 else 0)

        # Alignment patterns
        if version in cls.ALIGN_PATTERNS:
            coords = cls.ALIGN_PATTERNS[version]
            for ar in coords:
                for ac in coords:
                    if (ar < 9 and ac < 9) or (ar < 9 and ac >= size - 9) or (ar >= size - 9 and ac < 9):
                        continue
                    for dr in range(-2, 3):
                        for dc in range(-2, 3):
                            is_b = (max(abs(dr), abs(dc)) in (0, 2))
                            set_func(ar + dr, ac + dc, 1 if is_b else 0)

        # Dark module
        set_func(4 * version + 9, 8, 1)

        # Reserve format info areas
        for c in range(9):
            if not reserved[8][c]:
                reserved[8][c] = True
        for r in range(9):
            if not reserved[r][8]:
                reserved[r][8] = True
        for c in range(size - 8, size):
            reserved[8][c] = True
        for r in range(size - 7, size):
            reserved[r][8] = True

        # Place data bits (Mask 0: (row + col) % 2 == 0)
        bit_idx = 0
        right = size - 1
        upward = True
        while right > 0:
            if right == 6:
                right -= 1
            rows = range(size - 1, -1, -1) if upward else range(size)
            for r in rows:
                for c in (right, right - 1):
                    if not reserved[r][c]:
                        bit_val = int(final_bits[bit_idx]) if bit_idx < len(final_bits) else 0
                        bit_idx += 1
                        # Apply mask pattern 0: (r + c) % 2 == 0
                        if (r + c) % 2 == 0:
                            bit_val ^= 1
                        matrix[r][c] = bit_val
            right -= 2
            upward = not upward

        # Format info: EC Level L (01) + Mask 0 (000) = 01000 = 8
        # Format string for L0: 111011111000100 (15 bits with BCH)
        fmt = "111011111000100"
        fmt_coords_1 = [
            (8, 0), (8, 1), (8, 2), (8, 3), (8, 4), (8, 5), (8, 7), (8, 8),
            (7, 8), (5, 8), (4, 8), (3, 8), (2, 8), (1, 8), (0, 8)
        ]
        fmt_coords_2 = [
            (size - 1, 8), (size - 2, 8), (size - 3, 8), (size - 4, 8),
            (size - 5, 8), (size - 6, 8), (size - 7, 8), (8, size - 8),
            (8, size - 7), (8, size - 6), (8, size - 5), (8, size - 4),
            (8, size - 3), (8, size - 2), (8, size - 1)
        ]
        for idx in range(15):
            val = int(fmt[idx])
            r1, c1 = fmt_coords_1[idx]
            r2, c2 = fmt_coords_2[idx]
            matrix[r1][c1] = val
            matrix[r2][c2] = val

        return matrix

    @classmethod
    def to_svg(cls, text, module_size=6, margin=4):
        matrix = cls.encode(text)
        size = len(matrix)
        total_dim = (size + margin * 2) * module_size
        rects = []
        for r in range(size):
            for c in range(size):
                if matrix[r][c] == 1:
                    x = (c + margin) * module_size
                    y = (r + margin) * module_size
                    rects.append(f'<rect x="{x}" y="{y}" width="{module_size}" height="{module_size}" fill="#000000"/>')
        body = "".join(rects)
        return (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {total_dim} {total_dim}" '
            f'width="{total_dim}" height="{total_dim}" shape-rendering="crispEdges">'
            f'<rect width="100%" height="100%" fill="#ffffff"/>'
            f'{body}</svg>'
        )

    @classmethod
    def to_ascii(cls, text, margin=2):
        matrix = cls.encode(text)
        size = len(matrix)
        padded = [[0] * (size + margin * 2) for _ in range(margin)]
        for row in matrix:
            padded.append([0] * margin + row + [0] * margin)
        padded += [[0] * (size + margin * 2) for _ in range(margin)]

        lines = []
        for r in range(0, len(padded), 2):
            top_row = padded[r]
            bot_row = padded[r + 1] if r + 1 < len(padded) else [0] * len(top_row)
            row_chars = []
            for c in range(len(top_row)):
                t, b = top_row[c], bot_row[c]
                if t == 1 and b == 1:
                    row_chars.append(" ")
                elif t == 1 and b == 0:
                    row_chars.append("▄")
                elif t == 0 and b == 1:
                    row_chars.append("▀")
                else:
                    row_chars.append("█")
            lines.append("".join(row_chars))
        return "\n".join(lines)


class DartsHTTPRequestHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=DIRECTORY, **kwargs)

    def handle_one_request(self):
        try:
            super().handle_one_request()
        except (ssl.SSLError, ConnectionResetError, BrokenPipeError):
            self.close_connection = True

    def handle(self):
        try:
            super().handle()
        except (ssl.SSLError, ConnectionResetError, BrokenPipeError):
            pass

    def log_message(self, format, *args):
        # Suppress noisy SSE poll logs; keep startup and errors visible
        try:
            msg = format % args if args else format
            if "/api/events" in msg or "/api/message" in msg or "/api/camera/preview" in msg:
                return
        except Exception:
            pass
        super().log_message(format, *args)

    def send_cors_headers(self):
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type, *")
        self.send_header("Access-Control-Allow-Private-Network", "true")

    def end_headers(self):
        if getattr(self, "path", "").split("?")[0].endswith((".js", ".css", ".html", "/")):
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _send_bytes(self, status, ctype, data, cache=None):
        self.send_response(status)
        if ctype:
            self.send_header("Content-Type", ctype)
        self.send_header("Content-Length", str(len(data)))
        if cache is not None:
            self.send_header("Cache-Control", cache)
        self.send_cors_headers()
        self.end_headers()
        if data:
            self.wfile.write(data)

    def _send_json(self, obj, status=200, cache=None):
        body = json.dumps(obj).encode("utf-8")
        self._send_bytes(status, "application/json", body, cache=cache)

    def _read_body(self, max_bytes=10 * 1024 * 1024):
        raw_len = self.headers.get("Content-Length", "0")
        try:
            content_len = int(raw_len)
        except (ValueError, TypeError):
            self._send_json({"status": "error", "message": "Invalid Content-Length"}, status=400)
            return None
        if content_len < 0:
            self._send_json({"status": "error", "message": "Invalid Content-Length"}, status=400)
            return None
        if content_len > max_bytes:
            self._send_json({"status": "error", "message": "Payload too large"}, status=413)
            return None
        return self.rfile.read(content_len) if content_len > 0 else b""

    @staticmethod
    def _is_allowed_static_path(raw_path):
        if "%" in raw_path or "\\" in raw_path:
            return False
        raw_parts = [p for p in raw_path.split("/") if p]
        if any(p in (".", "..") or p.startswith(".") for p in raw_parts):
            return False
        norm_path = "/" if raw_path == "/" else posixpath.normpath(raw_path)
        if norm_path in ("/", "/index.html", "/bust.png", "/bust.jpg"):
            return True
        parts = [p for p in norm_path.split("/") if p]
        return len(parts) >= 2 and parts[0] in ("css", "js")

    def do_GET(self):
        parsed = urlparse(self.path)

        if parsed.path == "/favicon.ico":
            self.send_response(204)
            self.end_headers()
            return

        if parsed.path == "/api/info":
            ips = get_local_ip_addresses()
            with hub.lock:
                bc = dict(hub.board_config or {"boardCount": 1, "boards": [{"id": "1", "label": "Board 1"}]})
            info = {
                "port": PORT,
                "httpsPort": HTTPS_PORT if https_running else None,
                "ips": ips,
                "urls": [f"http://{ip}:{PORT}/?screen=remote" for ip in ips],
                "displayUrls": [f"http://{ip}:{PORT}/?screen=display" for ip in ips],
                "overviewUrls": [f"http://{ip}:{PORT}/?screen=overview" for ip in ips],
                "cameraUrls": [f"https://{ip}:{HTTPS_PORT}/?screen=camera" for ip in ips] if https_running else [f"http://{ip}:{PORT}/?screen=camera" for ip in ips],
                "cameraHttpUrls": [f"http://{ip}:{PORT}/?screen=camera" for ip in ips],
                "boardCount": bc.get("boardCount", 1),
                "boards": bc.get("boards", [{"id": "1", "label": "Board 1"}])
            }
            self._send_json(info)
            return

        if parsed.path == "/api/state":
            query = parse_qs(parsed.query)
            raw_board = query.get("board", [None])[0]
            with hub.lock:
                if raw_board is not None and str(raw_board).strip() != "":
                    bid = normalize_board_id(raw_board)
                    payload = {
                        "boardId": bid,
                        "gameState": hub.board_states.get(bid),
                        "cameraState": hub.board_camera_states.get(bid),
                        "boards": dict(hub.board_states),
                        "boardConfig": hub.board_config
                    }
                else:
                    default_st = hub.board_states.get("1")
                    if default_st is None:
                        default_st = next((st for st in hub.board_states.values() if st is not None), None)
                    payload = {
                        "gameState": default_st,
                        "cameraState": hub.board_camera_states.get("1"),
                        "boards": dict(hub.board_states),
                        "cameraStates": dict(hub.board_camera_states),
                        "tournamentState": hub.tournament_state,
                        "boardConfig": hub.board_config
                    }
            self._send_json(payload, cache="no-store")
            return

        if parsed.path == "/api/camera/stream":
            query = parse_qs(parsed.query)
            bid = normalize_board_id(query.get("board", ["1"])[0])
            self.send_response(200)
            self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=frame")
            self.send_header("Cache-Control", "no-store")
            self.send_header("Connection", "close")
            self.send_cors_headers()
            self.end_headers()
            last_seq = -1
            last_frame_at = time.time()
            try:
                while True:
                    frame, seq, ts = hub.wait_preview(last_seq, timeout=2.0, board_id=bid)
                    now = time.time()
                    if not frame or seq == last_seq or (now - ts) > 10.0:
                        last_seq = seq
                        if (now - last_frame_at) > 10.0:
                            break
                        continue
                    last_seq = seq
                    last_frame_at = now
                    header = (
                        b"--frame\r\n"
                        b"Content-Type: image/jpeg\r\n"
                        + f"Content-Length: {len(frame)}\r\n\r\n".encode("ascii")
                    )
                    self.wfile.write(header + frame + b"\r\n")
                    self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError, ssl.SSLError, OSError):
                pass
            return

        if parsed.path == "/api/dataset/recent":
            query = parse_qs(parsed.query)
            limit = query.get("limit", ["15"])[0]
            self._send_json({"visits": dataset_mgr.get_recent_visits(limit)}, cache="no-store")
            return

        if parsed.path == "/api/dataset/image":
            query = parse_qs(parsed.query)
            fname = query.get("file", [""])[0]
            img_bytes = dataset_mgr.get_saved_image(fname)
            if not img_bytes:
                self._send_bytes(404, None, b"")
                return
            self._send_bytes(200, "image/jpeg", img_bytes, cache="max-age=60")
            return

        if parsed.path == "/api/camera/thumb":
            query = parse_qs(parsed.query)
            vk = query.get("visitKey", [""])[0]
            dart_idx = query.get("dart", ["1"])[0]
            img_bytes = dataset_mgr.get_staged_image(vk, dart_idx)
            if not img_bytes:
                self._send_bytes(404, None, b"")
                return
            self._send_bytes(200, "image/jpeg", img_bytes, cache="no-store")
            return

        if parsed.path == "/api/camera/state":
            query = parse_qs(parsed.query)
            vk = query.get("visitKey", [""])[0]
            bid = normalize_board_id(query.get("board", ["1"])[0])
            count = dataset_mgr.get_staged_count(vk)
            thumbs = dataset_mgr.get_staged_thumbs(vk)
            self._send_json({"status": "ok", "boardId": bid, "visitKey": vk, "capturedDarts": count, "thumbs": thumbs})
            return

        if parsed.path == "/api/qr":
            query = parse_qs(parsed.query)
            data_val = query.get("data", [""])[0]
            if not data_val:
                data_val = f"http://127.0.0.1:{PORT}/?screen=remote"
            svg_content = MiniQR.to_svg(data_val).encode("utf-8")
            self._send_bytes(200, "image/svg+xml", svg_content, cache="no-cache")
            return

        if parsed.path == "/api/events":
            # Server-Sent Events stream (scoped by ?board=N or ?role=host|overview)
            query = parse_qs(parsed.query)
            raw_board = query.get("board", [None])[0]
            raw_role = query.get("role", [None])[0]
            self.send_response(200)
            self.send_header("Content-Type", "text/event-stream")
            self.send_header("Cache-Control", "no-cache")
            self.send_header("Connection", "keep-alive")
            self.send_cors_headers()
            self.end_headers()

            client_queue = queue.Queue(maxsize=100)
            hub.add_listener(client_queue, board_id=raw_board, role=raw_role)

            # Send initial keepalive comment
            try:
                self.wfile.write(b": connected\n\n")
                self.wfile.flush()
            except Exception:
                hub.remove_listener(client_queue)
                return

            try:
                while True:
                    try:
                        msg = client_queue.get(timeout=15.0)
                        data_str = json.dumps(msg)
                        self.wfile.write(f"data: {data_str}\n\n".encode("utf-8"))
                        self.wfile.flush()
                    except queue.Empty:
                        # Keep-alive heartbeat
                        self.wfile.write(b": keepalive\n\n")
                        self.wfile.flush()
            except (BrokenPipeError, ConnectionResetError, Exception):
                pass
            finally:
                hub.remove_listener(client_queue)
            return

        # Serve static files (allowlist only)
        if not self._is_allowed_static_path(parsed.path):
            self.send_response(404)
            self.end_headers()
            return
        super().do_GET()

    def do_POST(self):
        parsed = urlparse(self.path)
        if parsed.path == "/api/message":
            body_bytes = self._read_body(1024 * 1024)
            if body_bytes is None:
                return
            try:
                message = json.loads(body_bytes.decode("utf-8"))
                hub.broadcast(message)
                self._send_json({"status": "ok"})
            except Exception as e:
                self._send_json({"status": "error", "message": str(e)}, status=400)
            return

        if parsed.path == "/api/camera/preview":
            query = parse_qs(parsed.query)
            bid = normalize_board_id(query.get("board", ["1"])[0])
            body_bytes = self._read_body(EventHub.MAX_PREVIEW_BYTES)
            if body_bytes is None:
                return
            if not body_bytes:
                self._send_bytes(400, None, b"")
                return
            hub.set_preview(body_bytes, board_id=bid)
            self.send_response(204)
            self.send_cors_headers()
            self.end_headers()
            return

        if parsed.path == "/api/capture":
            body_bytes = self._read_body(10 * 1024 * 1024)
            if body_bytes is None:
                return
            try:
                data = json.loads(body_bytes.decode("utf-8"))
                img_str = data.get("imageBase64", "")
                if "," in img_str:
                    img_str = img_str.split(",", 1)[1]
                img_bytes = base64.b64decode(img_str)
                vk = data.get("visitKey", "active_visit")
                bid = normalize_board_id(data.get("boardId"))
                d_idx = int(data.get("dartIndex", 1))
                with dataset_mgr.lock:
                    is_late = vk in dataset_mgr.committed_info
                cnt = dataset_mgr.stage_capture(
                    visit_key=vk,
                    match_id=data.get("matchId"),
                    leg_index=data.get("legIndex", 1),
                    visit_number=data.get("visitNumber", 1),
                    dart_index=d_idx,
                    image_bytes=img_bytes,
                    timestamp=data.get("timestamp"),
                    captured_at_ms=data.get("capturedAtMs")
                )
                if not is_late:
                    hub.broadcast({
                        "type": "CAMERA_STATE",
                        "boardId": bid,
                        "payload": {
                            "boardId": bid,
                            "visitKey": vk,
                            "dartIndex": d_idx,
                            "capturedDarts": cnt,
                            "thumbs": dataset_mgr.get_staged_thumbs(vk)
                        }
                    })
                self._send_json({"status": "ok", "boardId": bid, "dartIndex": d_idx, "capturedDarts": cnt, "lateCommitted": is_late})
            except Exception as e:
                self._send_json({"status": "error", "message": str(e)}, status=400)
            return

        if parsed.path == "/api/dataset/commit_visit":
            body_bytes = self._read_body(20 * 1024 * 1024)
            if body_bytes is None:
                return
            try:
                data = json.loads(body_bytes.decode("utf-8"))
                vk = data.get("visitKey", "")
                bid = normalize_board_id(data.get("boardId"))
                for item in (data.get("captures") or []):
                    img_s = item.get("imageBase64", "")
                    if "," in img_s:
                        img_s = img_s.split(",", 1)[1]
                    if img_s:
                        dataset_mgr.stage_capture(
                            visit_key=vk,
                            match_id=data.get("matchId"),
                            leg_index=data.get("legIndex", 1),
                            visit_number=data.get("visitNumber", 1),
                            dart_index=int(item.get("dartIndex", 1)),
                            image_bytes=base64.b64decode(img_s),
                            timestamp=item.get("timestamp"),
                            captured_at_ms=item.get("capturedAtMs")
                        )
                saved = dataset_mgr.commit_visit(
                    visit_key=vk,
                    match_id=data.get("matchId"),
                    leg_index=data.get("legIndex", 1),
                    visit_number=data.get("visitNumber", 1),
                    player=data.get("player", ""),
                    score=data.get("score", 0),
                    bust=data.get("bust", False),
                    dart_breakdown=data.get("dartBreakdown"),
                    entered_score=data.get("enteredScore"),
                    darts_count=data.get("dartsCount", 3),
                    double_attempts=data.get("doubleAttempts", 0),
                    double_hit=data.get("doubleHit", 0),
                    leg_won=data.get("legWon", False),
                    match_won=data.get("matchWon", False)
                )
                hub.broadcast({
                    "type": "CAMERA_STATE",
                    "boardId": bid,
                    "payload": {
                        "boardId": bid,
                        "visitKey": vk,
                        "capturedDarts": 0,
                        "thumbs": [None, None, None],
                        "committed": True,
                        "savedFiles": saved,
                        "bust": bool(data.get("bust")),
                        "legWon": bool(data.get("legWon")),
                        "matchWon": bool(data.get("matchWon")),
                        "dartsCount": data.get("dartsCount", 3)
                    }
                })
                self._send_json({"status": "ok", "savedCount": len(saved), "files": saved})
            except Exception as e:
                self._send_json({"status": "error", "message": str(e)}, status=400)
            return

        if parsed.path == "/api/dataset/undo_visit":
            body_bytes = self._read_body(1024 * 1024)
            if body_bytes is None:
                return
            try:
                data = json.loads(body_bytes.decode("utf-8"))
                vk = data.get("visitKey", "")
                bid = normalize_board_id(data.get("boardId"))
                ok = dataset_mgr.undo_visit(vk)
                hub.broadcast({
                    "type": "CAMERA_STATE",
                    "boardId": bid,
                    "payload": {
                        "boardId": bid,
                        "visitKey": vk,
                        "capturedDarts": dataset_mgr.get_staged_count(vk),
                        "thumbs": dataset_mgr.get_staged_thumbs(vk),
                        "undone": True
                    }
                })
                self._send_json({"status": "ok", "undone": ok})
            except Exception as e:
                self._send_json({"status": "error", "message": str(e)}, status=400)
            return

        if parsed.path == "/api/camera/reset":
            body_bytes = self._read_body(1024 * 1024)
            if body_bytes is None:
                return
            try:
                data = json.loads(body_bytes.decode("utf-8")) if body_bytes else {}
                vk = data.get("visitKey")
                bid = normalize_board_id(data.get("boardId"))
                d_idx = data.get("dartIndex")
                if d_idx is not None:
                    if vk:
                        cnt = dataset_mgr.unstage_dart(vk, d_idx)
                        thumbs = dataset_mgr.get_staged_thumbs(vk)
                    else:
                        cnt = 0
                        thumbs = [None, None, None]
                    hub.broadcast({
                        "type": "CAMERA_STATE",
                        "boardId": bid,
                        "payload": {
                            "boardId": bid,
                            "visitKey": vk or "",
                            "capturedDarts": cnt,
                            "thumbs": thumbs
                        }
                    })
                else:
                    if vk:
                        dataset_mgr.reset_visit(vk)
                    hub.broadcast({
                        "type": "CAMERA_STATE",
                        "boardId": bid,
                        "payload": {
                            "boardId": bid,
                            "visitKey": vk or "",
                            "capturedDarts": 0,
                            "thumbs": [None, None, None],
                            "reset": True
                        }
                    })
                self._send_json({"status": "ok", "boardId": bid})
            except Exception as e:
                self._send_json({"status": "error", "message": str(e)}, status=400)
            return

        self.send_response(404)
        self.end_headers()

    def do_OPTIONS(self):
        self.send_response(204)
        self.send_cors_headers()
        self.end_headers()


def run_server():
    server_address = ("0.0.0.0", PORT)
    ThreadingHTTPServer.allow_reuse_address = True
    try:
        httpd = ThreadingHTTPServer(server_address, DartsHTTPRequestHandler)
    except OSError as e:
        print(f"\n❌ Error starting server on port {PORT}: {e}")
        print(f"Try running on a different port: python3 server.py {PORT + 1}\n")
        sys.exit(1)

    ips = get_local_ip_addresses()
    primary_ip = ips[0]
    remote_url = f"http://{primary_ip}:{PORT}/?screen=remote"

    # Start HTTPS companion server for mobile camera access (fall back to next free port if PORT+1 is busy)
    global https_running, HTTPS_PORT
    cert_path, key_path = ensure_tls_cert(dataset_mgr.tls_dir, ips)
    https_server = None
    if cert_path and key_path:
        last_err = None
        for cand_port in range(PORT + 1, PORT + 11):
            try:
                https_address = ("0.0.0.0", cand_port)
                https_server = ThreadingHTTPServer(https_address, DartsHTTPRequestHandler)
                ssl_ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
                ssl_ctx.load_cert_chain(certfile=cert_path, keyfile=key_path)
                https_server.socket = ssl_ctx.wrap_socket(https_server.socket, server_side=True)
                HTTPS_PORT = cand_port
                https_running = True
                threading.Thread(target=https_server.serve_forever, daemon=True).start()
                break
            except OSError as e:
                last_err = e
                https_server = None
            except Exception as e:
                last_err = e
                https_server = None
                break
        if not https_running and last_err:
            print(f"Notice: HTTPS companion server not started ({last_err})")

    camera_url = f"https://{primary_ip}:{HTTPS_PORT}/?screen=camera" if https_running else f"http://{primary_ip}:{PORT}/?screen=camera"

    print("\n" + "=" * 60)
    print("🎯 Darts Counter Local Network Server Running")
    print("=" * 60)
    print(f"🖥️  Main Host UI:      http://localhost:{PORT}")
    print(f"📺  TV Spectator:       http://localhost:{PORT}/?screen=display")
    print(f"🏆  Tournament Overview: http://localhost:{PORT}/?screen=overview")
    print(f"🔍  Camera Inspector:   http://localhost:{PORT}/?screen=inspector")
    print("-" * 60)
    print(f"📱 Remote Scorer QR:  {remote_url}")
    try:
        print(MiniQR.to_ascii(remote_url))
    except Exception:
        pass
    print("-" * 60)
    print(f"📷 Dartboard Camera:  {camera_url}")
    try:
        print(MiniQR.to_ascii(camera_url))
    except Exception:
        pass
    print("=" * 60 + "\n")

    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\nShutting down server...")
        httpd.server_close()
        if https_server:
            https_server.server_close()

if __name__ == "__main__":
    run_server()
