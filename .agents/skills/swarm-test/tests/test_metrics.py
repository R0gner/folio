"""metrics.py on a small made-up run."""
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import metrics  # noqa: E402
import swarm  # noqa: E402


class MetricsTest(unittest.TestCase):
    def test_numbers_of_a_run(self):
        with tempfile.TemporaryDirectory() as home:
            st = swarm.Store(home)
            plan = swarm.add_task(st, "tester", "holdings", "cases")
            expl = swarm.add_task(st, "tester", "holdings", "Explore: a user")
            for tid, start, tokens in ((plan, 0, 100_000), (expl, 1800, 300_000)):
                st.c.execute("UPDATE tasks SET status='done', finished_at=? WHERE id=?", (start + 1800, tid))
                st.c.execute("INSERT INTO attempts(task_id,role,started_at,ended_at,outcome,tokens_in,cache_read)"
                             " VALUES(?,'tester',?,?,'done',?,1000000)", (tid, start, start + 9999, tokens))
            fids = [swarm.add_finding(st, t, {"title": f"f{i}"}) for i, t in enumerate((plan, expl, expl, expl))]
            for fid, key in zip(fids, ("holdings/a", "holdings/b", "trades/b-again", None)):
                st.c.execute("UPDATE findings SET cluster_key=?, verdict=? WHERE id=?",
                             (key, "verified" if key else "rejected", fid))
                if key:
                    st.c.execute("INSERT INTO clusters(key,feature,title,severity,verdict,kind) VALUES(?,?,?,?,?,?)",
                                 (key, key.split("/")[0], key, "low", "verified", "layout"))
            d = os.path.join(home, "runs", expl, "attempt-2")
            os.makedirs(d)
            for name in ("375x812-dark-de-holdings-list.png", "1280x800-light-en-trades.png", "debug.png"):
                open(os.path.join(d, name), "w").close()
            with open(os.path.join(d, "transcript.out"), "w") as f:
                f.write('{"part":{"tool":"read","state":{"input":{"path":"/x/375x812-dark-de-holdings-list.png"}}}}\n'
                        '{"content":[{"type":"tool_use","name":"Read","input":{"file_path":"/x/debug.png"}}]}\n'
                        '{"part":{"tool":"shell","state":{"input":{"command":"ls 1280x800-light-en-trades.png"}}}}\n')
            st.c.close()
            m = metrics.compute(home, {"duplicate_clusters": ["trades/b-again"], "kinds": {"holdings/a": "wording"}},
                                {"sample": 10, "flaws": [{"id": 1, "reported": True}, {"id": 2, "reported": False, "opened": True}]},
                                {"recall": 0.5})
        self.assertEqual(m["root_causes"], 2)
        self.assertEqual(m["per_tester_hour"], 2.0)  # 2 causes in 2 x 30 minutes: the task's finish time counts
        self.assertEqual(m["per_million_tokens"], round(2 / 0.6, 2))
        self.assertEqual((m["precision"], m["duplicates"]), (0.75, 0.33))
        self.assertEqual(m["kind"], {"layout": 1, "wording": 1})
        self.assertEqual({k: v["per_task"] for k, v in m["origin"].items()}, {"planned": 1.0, "exploratory": 2.0})
        self.assertEqual((m["coverage"]["cells"], m["coverage"]["names_without_a_cell"]), (2, 1))
        self.assertEqual((m["pictures"]["taken"], m["pictures"]["opened"]), (3, 2))
        self.assertEqual((m["spotcheck"]["share"], m["spotcheck"]["missed_on_an_opened_picture"]), (0.5, 1))
        self.assertIn("| 50 % |", metrics.row(m))


if __name__ == "__main__":
    unittest.main()
