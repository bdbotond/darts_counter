#!/usr/bin/env python3
"""
Test suite for DatasetManager photo staging, labeling, persistence and commit logic.
Runs with zero dependencies: python3 test_dataset.py
"""

import os
import csv
import json
import shutil
import tempfile
from server import DatasetManager

def create_dummy_jpeg():
    # Minimal 1x1 JPEG bytes header
    return b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x01\x00`\x00`\x00\x00\xff\xdb\x00C\x00\xff\xd9"

def test_stage_and_commit_with_breakdown():
    tmp = tempfile.mkdtemp(prefix="darts_test_")
    try:
        mgr = DatasetManager(tmp)
        vk = "match1_L1_V01"
        img = create_dummy_jpeg()

        # Stage 3 darts
        mgr.stage_capture(vk, "match1", 1, 1, 1, img)
        mgr.stage_capture(vk, "match1", 1, 1, 2, img)
        mgr.stage_capture(vk, "match1", 1, 1, 3, img)

        assert mgr.get_staged_count(vk) == 3
        # Check disk pending files exist
        p1, m1 = mgr._pending_paths(vk, 1)
        assert os.path.exists(p1) and os.path.exists(m1)

        breakdown = [
            {"score": 20, "multiplier": 1, "label": "20"},
            {"score": 60, "multiplier": 3, "label": "T20"},
            {"score": 50, "multiplier": 2, "label": "Bull"}
        ]
        files = mgr.commit_visit(
            visit_key=vk, match_id="match1", leg_index=1, visit_number=1,
            player="Player 1", score=130, dart_breakdown=breakdown
        )
        assert len(files) == 3
        # Pending files should be deleted on disk
        assert not os.path.exists(p1)
        assert not os.path.exists(m1)

        # Check CSV rows and labels
        with open(mgr.csv_path, "r", encoding="utf-8") as f:
            rows = list(csv.reader(f))
        assert len(rows) == 4  # header + 3 rows
        r1, r2, r3 = rows[1], rows[2], rows[3]
        assert r1[7] == "20" and r1[8] == "20"
        assert r2[7] == "T20" and r2[8] == "60"
        assert r3[7] == "Bull" and r3[8] == "50"
    finally:
        shutil.rmtree(tmp)

def test_unmatched_photo_labeling():
    tmp = tempfile.mkdtemp(prefix="darts_test_")
    try:
        mgr = DatasetManager(tmp)
        vk = "match1_L1_V02"
        img = create_dummy_jpeg()

        # Camera took 3 photos, but player checked out in 2 darts (60 total)
        mgr.stage_capture(vk, "match1", 1, 2, 1, img)
        mgr.stage_capture(vk, "match1", 1, 2, 2, img)
        mgr.stage_capture(vk, "match1", 1, 2, 3, img)

        breakdown = [
            {"score": 20, "multiplier": 1, "label": "20"},
            {"score": 40, "multiplier": 2, "label": "D20"}
        ]
        files = mgr.commit_visit(
            visit_key=vk, match_id="match1", leg_index=1, visit_number=2,
            player="Player 1", score=60, darts_count=2, leg_won=True, dart_breakdown=breakdown
        )
        assert len(files) == 3
        with open(mgr.csv_path, "r", encoding="utf-8") as f:
            rows = list(csv.reader(f))
        # 3rd dart should be d3_unmatched and NOT have visit score 60 as dart_score
        r3 = rows[3]
        assert r3[7] == "d3_unmatched"
        assert r3[8] != "60"
        assert r3[8] == "" or r3[8] == "0"
    finally:
        shutil.rmtree(tmp)

def test_commit_idempotency():
    tmp = tempfile.mkdtemp(prefix="darts_test_")
    try:
        mgr = DatasetManager(tmp)
        vk = "match1_L1_V03"
        img = create_dummy_jpeg()
        mgr.stage_capture(vk, "match1", 1, 3, 1, img)

        files1 = mgr.commit_visit(vk, "match1", 1, 3, "P1", 20, dart_breakdown=[{"score": 20, "multiplier": 1, "label": "20"}])
        assert len(files1) == 1

        # Second commit (retry)
        files2 = mgr.commit_visit(vk, "match1", 1, 3, "P1", 20, dart_breakdown=[{"score": 20, "multiplier": 1, "label": "20"}])
        assert files1 == files2

        with open(mgr.csv_path, "r", encoding="utf-8") as f:
            rows = list(csv.reader(f))
        assert len(rows) == 2  # header + exactly 1 row, no duplicates
    finally:
        shutil.rmtree(tmp)

def test_disk_pending_recovery_on_restart():
    tmp = tempfile.mkdtemp(prefix="darts_test_")
    try:
        mgr1 = DatasetManager(tmp)
        vk = "match1_L1_V04"
        img = create_dummy_jpeg()
        mgr1.stage_capture(vk, "match1", 1, 4, 1, img)
        mgr1.stage_capture(vk, "match1", 1, 4, 2, img)

        # Simulate server crash/restart by creating a fresh DatasetManager instance
        mgr2 = DatasetManager(tmp)
        assert mgr2.get_staged_count(vk) == 2

        # Commit on the new manager instance works
        files = mgr2.commit_visit(vk, "match1", 1, 4, "P1", 40, dart_breakdown=[
            {"score": 20, "multiplier": 1, "label": "20"},
            {"score": 20, "multiplier": 1, "label": "20"}
        ])
        assert len(files) == 2
    finally:
        shutil.rmtree(tmp)

def test_late_stage_after_commit():
    tmp = tempfile.mkdtemp(prefix="darts_test_")
    try:
        mgr = DatasetManager(tmp)
        vk = "match1_L1_V05"
        img = create_dummy_jpeg()
        mgr.stage_capture(vk, "match1", 1, 5, 1, img)

        mgr.commit_visit(vk, "match1", 1, 5, "P1", 40, dart_breakdown=[
            {"score": 20, "multiplier": 1, "label": "20"},
            {"score": 20, "multiplier": 1, "label": "20"}
        ])

        # Dart 2 upload arrived late after commit
        cnt = mgr.stage_capture(vk, "match1", 1, 5, 2, img)
        assert cnt == 2

        # Re-upload of same dart 2 should not duplicate
        cnt_repeat = mgr.stage_capture(vk, "match1", 1, 5, 2, img)
        assert cnt_repeat == 2

        with open(mgr.csv_path, "r", encoding="utf-8") as f:
            rows = list(csv.reader(f))
        assert len(rows) == 3  # header + 2 darts
    finally:
        shutil.rmtree(tmp)

def test_undo_visit_restores_pending():
    tmp = tempfile.mkdtemp(prefix="darts_test_")
    try:
        mgr = DatasetManager(tmp)
        vk = "match1_L1_V06"
        img = create_dummy_jpeg()
        mgr.stage_capture(vk, "match1", 1, 6, 1, img)
        mgr.commit_visit(vk, "match1", 1, 6, "P1", 20, dart_breakdown=[{"score": 20, "multiplier": 1, "label": "20"}])

        assert mgr.get_staged_count(vk) == 1
        ok = mgr.undo_visit(vk)
        assert ok is True

        # Restored to staged
        assert mgr.get_staged_count(vk) == 1
        p1, m1 = mgr._pending_paths(vk, 1)
        assert os.path.exists(p1) and os.path.exists(m1)

        # CSV row removed
        with open(mgr.csv_path, "r", encoding="utf-8") as f:
            rows = list(csv.reader(f))
        assert len(rows) == 1  # header only
    finally:
        shutil.rmtree(tmp)

def test_unstage_and_reset():
    tmp = tempfile.mkdtemp(prefix="darts_test_")
    try:
        mgr = DatasetManager(tmp)
        vk = "match1_L1_V07"
        img = create_dummy_jpeg()
        mgr.stage_capture(vk, "match1", 1, 7, 1, img)
        mgr.stage_capture(vk, "match1", 1, 7, 2, img)

        p1, m1 = mgr._pending_paths(vk, 1)
        p2, m2 = mgr._pending_paths(vk, 2)
        assert os.path.exists(p1) and os.path.exists(p2)

        mgr.unstage_dart(vk, 1)
        assert not os.path.exists(p1) and not os.path.exists(m1)
        assert os.path.exists(p2) and os.path.exists(m2)

        mgr.reset_visit(vk)
        assert not os.path.exists(p2) and not os.path.exists(m2)
    finally:
        shutil.rmtree(tmp)

def test_unseen_miss_alignment():
    tmp = tempfile.mkdtemp(prefix="darts_test_")
    try:
        mgr = DatasetManager(tmp)
        vk = "match1_L1_V08"
        img1 = create_dummy_jpeg() + b"1"
        img2 = create_dummy_jpeg() + b"2"
        mgr.stage_capture(vk, "match1", 1, 8, 1, img1)
        mgr.stage_capture(vk, "match1", 1, 8, 2, img2)

        breakdown = [
            {"score": 60, "multiplier": 3, "label": "T20"},
            {"score": 0, "multiplier": 1, "label": "Miss"},
            {"score": 57, "multiplier": 3, "label": "T19"}
        ]
        files = mgr.commit_visit(vk, "match1", 1, 8, "P1", 117, darts_count=3, dart_breakdown=breakdown)
        assert len(files) == 2
        assert "_d1_T20_" in files[0]
        assert "_d3_T19_" in files[1]

        with open(mgr.csv_path, "r", encoding="utf-8") as f:
            rows = list(csv.reader(f))
        assert rows[1][5] == "1" and rows[1][7] == "T20"
        assert rows[2][5] == "3" and rows[2][7] == "T19"
    finally:
        shutil.rmtree(tmp)

def test_surround_miss_and_ambiguous_alignment():
    tmp = tempfile.mkdtemp(prefix="darts_test_")
    try:
        mgr = DatasetManager(tmp)
        img = create_dummy_jpeg()

        # Surround miss: 3 photos for [T20, Miss, T19] -> 1:1
        vk1 = "match1_L1_V09"
        for i in (1, 2, 3):
            mgr.stage_capture(vk1, "match1", 1, 9, i, img)
        files1 = mgr.commit_visit(vk1, "match1", 1, 9, "P1", 117, dart_breakdown=[
            {"score": 60, "multiplier": 3, "label": "T20"},
            {"score": 0, "multiplier": 1, "label": "Miss"},
            {"score": 57, "multiplier": 3, "label": "T19"}
        ])
        assert "_d1_T20_" in files1[0] and "_d2_Miss_" in files1[1] and "_d3_T19_" in files1[2]

        # Ambiguous: 2 photos for [Miss, Miss, T20] (H=1 < P=2 < B=3)
        vk2 = "match1_L1_V10"
        mgr.stage_capture(vk2, "match1", 1, 10, 1, img)
        mgr.stage_capture(vk2, "match1", 1, 10, 2, img)
        files2 = mgr.commit_visit(vk2, "match1", 1, 10, "P1", 60, dart_breakdown=[
            {"score": 0, "multiplier": 1, "label": "Miss"},
            {"score": 0, "multiplier": 1, "label": "Miss"},
            {"score": 60, "multiplier": 3, "label": "T20"}
        ])
        assert "_d1_ambiguous_" in files2[0] and "_d2_ambiguous_" in files2[1]
    finally:
        shutil.rmtree(tmp)

def test_sparse_delete_sorts_by_timestamp_and_thumb_urls():
    import time
    tmp = tempfile.mkdtemp(prefix="darts_test_")
    try:
        mgr = DatasetManager(tmp)
        vk = "match1_L1_V11"
        img_a = create_dummy_jpeg() + b"A"
        img_b = create_dummy_jpeg() + b"B"
        img_c = create_dummy_jpeg() + b"C"

        mgr.stage_capture(vk, "match1", 1, 11, 1, create_dummy_jpeg() + b"BAD")
        time.sleep(0.01)
        mgr.stage_capture(vk, "match1", 1, 11, 2, img_a)
        time.sleep(0.01)
        mgr.stage_capture(vk, "match1", 1, 11, 3, img_b)

        # Delete slot 1, then capture newest dart into freed slot 1
        mgr.unstage_dart(vk, 1)
        time.sleep(0.01)
        mgr.stage_capture(vk, "match1", 1, 11, 1, img_c)

        # Verify lightweight URL thumbs (no base64) and raw image fetch
        thumbs = mgr.get_staged_thumbs(vk)
        assert all(t and t.startswith("/api/camera/thumb?") and "base64" not in t for t in thumbs)
        assert mgr.get_staged_image(vk, 1) == img_c

        files = mgr.commit_visit(vk, "match1", 1, 11, "P1", 60, dart_breakdown=[
            {"score": 20, "multiplier": 1, "label": "20"},
            {"score": 20, "multiplier": 1, "label": "20"},
            {"score": 20, "multiplier": 1, "label": "20"}
        ])
        # Slot 2 (img_a) -> d1, Slot 3 (img_b) -> d2, Slot 1 (img_c, newest) -> d3
        with open(os.path.join(mgr.images_dir, files[0]), "rb") as f:
            assert f.read() == img_a
        with open(os.path.join(mgr.images_dir, files[1]), "rb") as f:
            assert f.read() == img_b
        with open(os.path.join(mgr.images_dir, files[2]), "rb") as f:
            assert f.read() == img_c
    finally:
        shutil.rmtree(tmp)

def test_captured_at_ms_ordering_and_ambiguous_p_lt_h():
    tmp = tempfile.mkdtemp(prefix="darts_test_")
    try:
        mgr = DatasetManager(tmp)
        img1 = create_dummy_jpeg() + b"FIRST"
        img2 = create_dummy_jpeg() + b"SECOND"

        # M2: Dart 2 arrives at server before offline-retried Dart 1, but Dart 1 has earlier capturedAtMs
        vk1 = "match1_L1_V12"
        mgr.stage_capture(vk1, "match1", 1, 12, 2, img2, captured_at_ms=2000)
        mgr.stage_capture(vk1, "match1", 1, 12, 1, img1, captured_at_ms=1000)
        files1 = mgr.commit_visit(vk1, "match1", 1, 12, "P1", 80, dart_breakdown=[
            {"score": 60, "multiplier": 3, "label": "T20"},
            {"score": 20, "multiplier": 1, "label": "20"}
        ])
        assert "_d1_T20_" in files1[0] and "_d2_20_" in files1[1]
        with open(os.path.join(mgr.images_dir, files1[0]), "rb") as f:
            assert f.read() == img1
        with open(os.path.join(mgr.images_dir, files1[1]), "rb") as f:
            assert f.read() == img2

        # M4: P < H (2 photos for 3 hits, occluded dart) -> tagged ambiguous
        vk2 = "match1_L1_V13"
        mgr.stage_capture(vk2, "match1", 1, 13, 1, img1)
        mgr.stage_capture(vk2, "match1", 1, 13, 2, img2)
        files2 = mgr.commit_visit(vk2, "match1", 1, 13, "P1", 100, dart_breakdown=[
            {"score": 60, "multiplier": 3, "label": "T20"},
            {"score": 20, "multiplier": 1, "label": "20"},
            {"score": 20, "multiplier": 2, "label": "D10"}
        ])
        assert "_d1_ambiguous_" in files2[0] and "_d2_ambiguous_" in files2[1]

        # m2: Late stage after unseen-miss aligned commit -> unmatched
        vk3 = "match1_L1_V14"
        mgr.stage_capture(vk3, "match1", 1, 14, 1, img1)
        mgr.stage_capture(vk3, "match1", 1, 14, 2, img2)
        mgr.commit_visit(vk3, "match1", 1, 14, "P1", 117, dart_breakdown=[
            {"score": 60, "multiplier": 3, "label": "T20"},
            {"score": 0, "multiplier": 1, "label": "Miss"},
            {"score": 57, "multiplier": 3, "label": "T19"}
        ])
        cnt = mgr.stage_capture(vk3, "match1", 1, 14, 2, create_dummy_jpeg() + b"LATE")
        assert cnt == 3
        assert any("_d2_unmatched_" in fn for fn in mgr.commit_history[vk3])
    finally:
        shutil.rmtree(tmp)

def test_preview_buffer_and_recent_visits_and_image_security():
    from server import EventHub
    hub = EventHub()
    img = create_dummy_jpeg() + b"PREVIEW"

    frame0, seq0, _ = hub.wait_preview(0, timeout=0.01)
    assert frame0 is None and seq0 == 0
    assert hub.set_preview(b"x" * (EventHub.MAX_PREVIEW_BYTES + 1)) is False
    assert hub.set_preview(img) is True
    frame, seq, ts = hub.wait_preview(-1, timeout=0.1)
    assert frame == img and seq == 1 and ts > 0

    tmp = tempfile.mkdtemp(prefix="darts_test_")
    try:
        mgr = DatasetManager(tmp)
        mgr.stage_capture("m1_L1_V1", "m1", 1, 1, 1, img)
        files1 = mgr.commit_visit("m1_L1_V1", "m1", 1, 1, "Alice", 60, dart_breakdown=[{"score": 60, "multiplier": 3, "label": "T20"}])
        mgr.stage_capture("m1_L1_V2", "m1", 1, 2, 1, img)
        mgr.stage_capture("m1_L1_V2", "m1", 1, 2, 2, img)
        files2 = mgr.commit_visit("m1_L1_V2", "m1", 1, 2, "Bob", 40, dart_breakdown=[
            {"score": 20, "multiplier": 1, "label": "20"},
            {"score": 20, "multiplier": 1, "label": "20"}
        ])

        recent = mgr.get_recent_visits(limit=10)
        assert len(recent) == 2
        assert recent[0]["visitKey"] == "m1_L1_V2" and recent[0]["player"] == "Bob" and len(recent[0]["darts"]) == 2
        assert recent[1]["visitKey"] == "m1_L1_V1" and recent[1]["darts"][0]["label"] == "T20"

        # Valid saved image lookup
        assert mgr.get_saved_image(files1[0]) == img
        assert mgr.get_saved_image(files2[0]) == img
        # Path traversal and non-jpg rejection
        assert mgr.get_saved_image("../labels.csv") is None
        assert mgr.get_saved_image("../labels.jsonl") is None
        assert mgr.get_saved_image("pending/foo.jpg") is None
        assert mgr.get_saved_image("nonexistent.jpg") is None
    finally:
        shutil.rmtree(tmp)

if __name__ == "__main__":
    test_stage_and_commit_with_breakdown()
    test_unmatched_photo_labeling()
    test_commit_idempotency()
    test_disk_pending_recovery_on_restart()
    test_late_stage_after_commit()
    test_undo_visit_restores_pending()
    test_unstage_and_reset()
    test_unseen_miss_alignment()
    test_surround_miss_and_ambiguous_alignment()
    test_sparse_delete_sorts_by_timestamp_and_thumb_urls()
    test_captured_at_ms_ordering_and_ambiguous_p_lt_h()
    test_preview_buffer_and_recent_visits_and_image_security()
    print("ALL DATASET TESTS PASSED!")
