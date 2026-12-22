"""Calibration kit: seeds stay applicable and self-consistent, and the scorer counts recall/precision right."""
import json
import os
import re
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
CAL = os.path.join(os.path.dirname(HERE), "calibration")
sys.path.insert(0, CAL)
import score  # noqa: E402
import seed  # noqa: E402

with open(os.path.join(CAL, "seeds.json"), encoding="utf-8") as f:
    SEEDS = json.load(f)["seeds"]


class SeedsTest(unittest.TestCase):
    def test_each_seed_matches_its_own_summary(self):
        for s in SEEDS:
            for p in s["match"]:
                self.assertRegex(s["summary"].lower(), re.compile(p, re.I), s["id"])

    def test_seeds_apply_to_this_checkout(self):
        root = os.path.abspath(os.path.join(CAL, "../../../.."))
        self.assertEqual(seed.plant(root, SEEDS, write=False), [], "`old` of these seeds no longer occurs exactly once")

    def test_a_seed_survives_changed_neighbours(self):
        with tempfile.TemporaryDirectory() as root:
            path = os.path.join(root, "a.ts")
            with open(path, "w") as f:
                f.write("new line above\nlimit = 10;\nother line below\n")
            s = [{"id": "x", "edits": [{"file": "a.ts", "old": "limit = 10;", "new": "limit = 11;"}]}]
            self.assertEqual(seed.plant(root, s), [])
            with open(path) as f:
                self.assertEqual(f.read(), "new line above\nlimit = 11;\nother line below\n")
            self.assertEqual(seed.plant(root, s), ["x"])  # gone: reported, not skipped

    def test_calibration_tasks_import_shape(self):
        with open(os.path.join(CAL, "tasks.json"), encoding="utf-8") as f:
            tasks = json.load(f)
        self.assertTrue(all(t["feature"] and t["title"] and t["spec"] for t in tasks))
        covered = {t["feature"] for t in tasks}
        for s in SEEDS:
            self.assertTrue(covered & set(s["features"]), f"seed {s['id']} has no calibration task")


class ScoreTest(unittest.TestCase):
    def test_recall_and_precision(self):
        findings = [
            {"id": 1, "title": "Newest booking missing from transaction list", "actual": "", "expected": "", "steps": ""},
            {"id": 2, "title": "Transactions: first entry skipped", "actual": "", "expected": "", "steps": ""},
            {"id": 3, "title": "Dividends nav label is English in DE locale", "actual": "", "expected": "", "steps": ""},
            {"id": 4, "title": "Chart tooltip clipped", "actual": "", "expected": "", "steps": ""},
            {"id": 5, "title": "Settings page slow to load", "actual": "", "expected": "", "steps": ""},
            {"id": 6, "title": "Login button misaligned", "actual": "", "expected": "", "steps": ""},
        ]
        res = score.score(findings, SEEDS, labels={"5": "false"},
                          baseline=[{"title": "Chart tooltip clipped on hover"}])
        self.assertEqual(res["found"], 2)
        self.assertEqual(res["per_seed"]["01"]["findings"], [1, 2])
        self.assertEqual(res["per_seed"]["04"]["findings"], [3])
        self.assertEqual(res["real_other"], [4])
        self.assertEqual(res["false_positive"], [5])
        self.assertEqual(res["unlabeled"], [6])
        self.assertEqual(res["recall"], round(2 / len(SEEDS), 3))
        self.assertEqual(res["precision_lower_bound"], 0.6)  # 3 on seeds / (3 + 1 false + 1 unlabeled)


if __name__ == "__main__":
    unittest.main()
