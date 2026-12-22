"""Queue, lease, budget, consolidation and filing logic of swarm.py, plus one end-to-end run with a fake agent.
Standard library only: python3 -m unittest discover -s .agents/skills/swarm-test/tests
"""
import contextlib
import io
import json
import os
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
from datetime import datetime, timezone
from unittest import mock

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import swarm  # noqa: E402

OWNER = f"{socket.gethostname()}:{os.getpid()}"


def dead_pid() -> int:
    p = subprocess.Popen([sys.executable, "-c", "pass"])
    p.wait()
    return p.pid


def read_calls(log):
    with open(log) as f:
        return [json.loads(line) for line in f]


def run_cli(home, *args, env=None):
    buf, err = io.StringIO(), io.StringIO()
    old = os.environ.copy()
    os.environ.update(env or {})
    try:
        with contextlib.redirect_stdout(buf), contextlib.redirect_stderr(err):
            try:
                rc = swarm.main(["--home", home, *args])
            except SystemExit as e:
                rc = e.code
    finally:
        os.environ.clear()
        os.environ.update(old)
    return rc, buf.getvalue(), err.getvalue()


class Base(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.home = self.tmp.name
        self.st = swarm.Store(self.home)
        self.cfg = swarm.load_config(None)
        os.environ["SWARM_GH"] = os.path.join(self.home, "no-gh")  # never reach GitHub from tests

    def tearDown(self):
        self.st.c.close()
        self.tmp.cleanup()

    def claim(self, owner=OWNER, role=None):
        return swarm.claim(self.st, self.cfg, owner, role)


class QueueTest(Base):
    def test_phases_gate_claims(self):
        swarm.add_task(self.st, "tester", "holdings", "t1", "spec")
        swarm.add_task(self.st, "planner", "holdings", "p1", "spec")
        swarm.add_task(self.st, "reviewer", "holdings", "r1", "spec")
        first = self.claim()
        self.assertEqual(first["task"]["role"], "planner")
        nxt = self.claim()
        self.assertIsNone(nxt["task"])
        self.assertEqual(nxt["reason"], "waiting")
        swarm.finish(self.st, first["task"]["id"], first["task"]["claim_token"], "done", "ok")
        t = self.claim()
        self.assertEqual(t["task"]["role"], "tester")
        self.assertIsNone(self.claim()["task"])  # reviewer waits for the tester
        swarm.finish(self.st, t["task"]["id"], t["task"]["claim_token"], "done", "ok")
        r = self.claim()["task"]
        self.assertEqual(r["role"], "reviewer")
        self.assertEqual(self.claim()["reason"], "waiting")  # still running
        swarm.finish(self.st, r["id"], r["claim_token"], "done", "ok")
        self.assertEqual(self.claim()["reason"], "empty")

    def test_priority_and_no_double_claim(self):
        a = swarm.add_task(self.st, "tester", "f", "low", "s", priority=90)
        b = swarm.add_task(self.st, "tester", "f", "high", "s", priority=10)
        self.assertEqual(self.claim()["task"]["id"], b)
        self.assertEqual(self.claim()["task"]["id"], a)
        self.assertIsNone(self.claim()["task"])

    def test_rate_limit_releases_without_attempt_and_backs_off(self):
        tid = swarm.add_task(self.st, "tester", "f", "t", "s")
        t = self.claim()["task"]
        self.assertEqual(swarm.release(self.st, self.cfg, tid, t["claim_token"], "rate_limited"), "pending")
        row = self.st.task(tid)
        self.assertEqual((row["attempts"], row["rate_limit_hits"]), (0, 1))
        res = self.claim()
        self.assertEqual(res["reason"], "backoff")
        first_until = float(self.st.meta("backoff_until:default"))
        self.assertAlmostEqual(first_until - time.time(), 300, delta=5)
        # three more rate limits never make the task fail; the backoff escalates
        for _ in range(3):
            self.st.set_meta("backoff_until:default", 0)
            t = self.claim()["task"]
            swarm.release(self.st, self.cfg, tid, t["claim_token"], "rate_limited")
        self.assertEqual(self.st.task(tid)["status"], "pending")
        self.assertEqual(self.st.task(tid)["attempts"], 0)
        self.assertAlmostEqual(float(self.st.meta("backoff_until:default")) - time.time(), 3600, delta=5)
        self.st.set_meta("backoff_until:default", 0)
        t = self.claim()["task"]
        swarm.finish(self.st, tid, t["claim_token"], "done", "ok")
        self.assertEqual(self.st.meta("consecutive_rate_limits:default"), "0")

    def test_rate_limit_pauses_only_its_own_cli(self):
        self.cfg["roles"] = {"tester": {"command": "opencode run -m {model}"},
                             "reviewer": {"command": "claude -p --model {model}"}}
        self.assertEqual((swarm.limit_group(self.cfg, "tester"), swarm.limit_group(self.cfg, "reviewer")),
                         ("opencode", "claude"))
        a = swarm.add_task(self.st, "tester", "f", "a", "s")
        b = swarm.add_task(self.st, "tester", "f", "b", "s")
        t = self.claim()["task"]
        reset = time.time() + 3 * 3600
        swarm.release(self.st, self.cfg, t["id"], t["claim_token"], "rate_limited", reset_at=reset)
        # the reset time from the limit message wins over the escalating backoff (plus the margin)
        self.assertAlmostEqual(float(self.st.meta("backoff_until:opencode")), reset + 120, delta=1)
        res = self.claim()
        self.assertEqual(res["reason"], "backoff")
        self.assertIn("opencode", res["detail"])
        # a claude rate limit leaves opencode roles alone
        self.st.set_meta("backoff_until:opencode", 0)
        self.st.set_meta("backoff_until:claude", time.time() + 600)
        self.assertIn(self.claim()["task"]["id"], (a, b))

    def test_group_token_budget_stops_only_that_group(self):
        self.cfg["roles"] = {"planner": {"command": "claude -p"}, "tester": {"command": "opencode run"}}
        self.cfg["budget"]["groups"] = {"claude": {"max_tokens": 100}}
        p = swarm.add_task(self.st, "planner", "f", "p", "s")
        t = self.claim()["task"]
        self.st.c.execute("INSERT INTO attempts(task_id, role, started_at, tokens_in) VALUES(?,?,?,?)",
                          (p, "planner", time.time(), 500))
        self.st.c.commit()
        swarm.finish(self.st, p, t["claim_token"], "done", "ok")
        swarm.add_task(self.st, "planner", "f", "p2", "s", priority=1)
        res = self.claim()
        self.assertEqual((res["task"], res["reason"]), (None, "budget"))
        self.assertIn("claude", res["detail"])


    def test_usage_command_stops_its_group_at_the_limit(self):
        self.cfg["roles"] = {"planner": {"command": "claude -p"}, "tester": {"command": "opencode run"}}
        self.cfg["budget"]["groups"] = {"claude": {"usage_command": "echo 84.5", "max_usage_percent": 85}}
        swarm._USAGE_CACHE.clear()
        swarm.add_task(self.st, "planner", "f", "p", "s")
        self.assertIsNotNone(self.claim()["task"])
        self.cfg["budget"]["groups"]["claude"]["usage_command"] = "echo 85"
        swarm.add_task(self.st, "planner", "f", "p2", "s", priority=1)
        res = self.claim()
        self.assertEqual((res["task"], res["reason"]), (None, "budget"))
        self.assertIn("85", res["detail"])
        # no number (error, stale source) stops too
        self.cfg["budget"]["groups"]["claude"]["usage_command"] = "false"
        self.assertEqual(swarm.group_block(self.st, self.cfg, "claude")[0], "budget")
        # other groups are not affected
        self.assertEqual(swarm.group_block(self.st, self.cfg, "opencode"), (None, ""))
    def test_secret_check_ignores_slugs_containing_key_prefixes(self):
        self.assertIsNone(swarm.SECRET_RE.search("data-maintenance/mask-list-scroll-not-restored-after-back"))
        self.assertIsNotNone(swarm.SECRET_RE.search("token sk-" + "a" * 24))
        self.assertIsNotNone(swarm.SECRET_RE.search("ghp_" + "b" * 30))

    def test_parse_reset(self):
        now = 1_800_000_000.0  # fixed clock
        self.assertEqual(swarm.parse_reset("Claude AI usage limit reached|1800003600", now), 1800003600)
        self.assertEqual(swarm.parse_reset("429 Too Many Requests, retry-after: 90", now), now + 90)
        self.assertEqual(swarm.parse_reset("rate limited, retry after 5 minutes", now), now + 300)
        iso_ts = swarm.parse_reset("limit reached, resets at 2027-01-15T10:00:00Z", now)
        self.assertEqual(iso_ts, datetime(2027, 1, 15, 10, tzinfo=timezone.utc).timestamp())
        t = swarm.parse_reset("5-hour limit reached - resets 5pm (Europe/Berlin)", now)
        from zoneinfo import ZoneInfo
        d = datetime.fromtimestamp(t, ZoneInfo("Europe/Berlin"))
        self.assertEqual((d.hour, d.minute), (17, 0))
        self.assertTrue(now < t <= now + 86400)
        w = swarm.parse_reset("Weekly limit reached - resets Jan 18, 9am (Europe/Berlin)", now)
        d = datetime.fromtimestamp(w, ZoneInfo("Europe/Berlin"))
        self.assertEqual((d.month, d.day, d.hour), (1, 18, 9))
        self.assertIsNone(swarm.parse_reset("usage limit reached", now))
        self.assertIsNone(swarm.parse_reset("resets at 1999-01-01T00:00:00Z", now))  # past: escalate instead

    def test_errors_count_attempts_and_failed_is_not_done(self):
        tid = swarm.add_task(self.st, "tester", "f", "t", "s")
        for expected in ("pending", "failed"):
            t = self.claim()["task"]
            self.assertEqual(swarm.release(self.st, self.cfg, tid, t["claim_token"], "error"), expected)
        s = swarm.summary(self.st)
        self.assertEqual((s["totals"]["failed"], s["totals"]["done"]), (1, 0))
        self.assertIn("1 FAILED", s["tasks_line"])
        rc, outp, _ = run_cli(self.home, "report")
        self.assertIn("Failed tasks", outp)
        self.assertIn(tid, outp)

    def test_interrupted_is_not_an_attempt(self):
        tid = swarm.add_task(self.st, "tester", "f", "t", "s")
        t = self.claim()["task"]
        self.assertEqual(swarm.release(self.st, self.cfg, tid, t["claim_token"], "interrupted"), "pending")
        self.assertEqual(self.st.task(tid)["attempts"], 0)
        self.assertIsNotNone(self.claim()["task"])  # no backoff either

    def test_claim_does_not_count_an_attempt(self):
        tid = swarm.add_task(self.st, "tester", "f", "t", "s")
        self.claim()
        self.assertEqual(self.st.task(tid)["attempts"], 0)


class V3Test(Base):
    def test_testers_wait_only_for_their_own_features_planner(self):
        p_a = swarm.add_task(self.st, "planner", "a", "plan a", "spec")
        swarm.add_task(self.st, "planner", "b", "plan b", "spec")
        swarm.add_task(self.st, "tester", "a", "test a", "spec", parent=p_a)
        swarm.add_task(self.st, "tester", "b", "test b", "spec")
        first = self.claim()
        self.assertEqual(first["task"]["feature"], "a")
        swarm.finish(self.st, first["task"]["id"], first["task"]["claim_token"], "done", "ok")
        # planner b is still open (claimed, e.g. paused by a rate limit): a's tester may start anyway
        pb = self.claim()
        self.assertEqual((pb["task"]["role"], pb["task"]["feature"]), ("planner", "b"))
        ta = self.claim()
        self.assertEqual((ta["task"]["role"], ta["task"]["feature"]), ("tester", "a"))
        self.assertIsNone(self.claim()["task"])  # b's tester waits for b's plan

    def test_planner_with_imported_plan_is_done_despite_rate_limit(self):
        pid = swarm.add_task(self.st, "planner", "a", "plan a", "spec")
        t = self.claim()["task"]
        swarm.add_task(self.st, "tester", "a", "test a", "spec", parent=pid)
        work = tempfile.mkdtemp()
        with open(os.path.join(work, "stderr.log"), "w") as f:
            f.write("Error: usage limit reached, resets 5pm (Europe/Berlin)")
        open(os.path.join(work, "transcript.out"), "w").close()

        class R:
            tmp = tempfile.mkdtemp()
            task, workdir, killed, attempt_id = t, work, None, 0
        self.st.c.execute("INSERT INTO attempts(id, task_id) VALUES(0, ?)", (t["id"],))
        self.assertEqual(swarm.end_agent(self.st, self.cfg, R(), 1), "done")
        self.assertEqual(self.st.task(pid)["status"], "done")
        self.assertIsNotNone(self.st.meta("backoff_until:" + swarm.limit_group(self.cfg, "planner")))

    def test_check_class(self):
        self.assertEqual(swarm.check_class("[api-types] OperationInputTypesTest"), "api-types")
        self.assertIsNone(swarm.check_class("e2e test for exactly this"))
        self.assertIsNone(swarm.check_class("[made-up] x"))

    def test_same_run_twins_become_one_issue(self):
        a = {"key": "x/weight", "title": "category.create truncates a fractional weight", "root_cause": "TaxonomyOps casts weight", "feature": "x"}
        b = {"key": "y/weight", "title": "category.update accepts a fractional weight and truncates it", "root_cause": "TaxonomyOps casts weight", "feature": "y"}
        c = {"key": "y/form", "title": "Taxonomy form never rendered", "root_cause": "MaskLayout hides TaxonomyForm", "feature": "y"}
        d = {"key": "z/form", "title": "Rename taxonomy unreachable", "root_cause": "DataTaxonomiesPage passes selected so MaskLayout drops TaxonomyForm", "feature": "z"}
        e = {"key": "z/note", "title": "Blank note event accepted", "root_cause": "InstrumentOps.addEvent skips notes", "feature": "z"}
        f = {"key": "z/split", "title": "1:1 split event accepted", "root_cause": "InstrumentOps.addEvent checks only the format", "feature": "z"}
        self.assertGreaterEqual(swarm.similar(a, b), swarm.SAME_RUN_SIMILARITY)
        self.assertGreaterEqual(swarm.similar(c, d), swarm.SAME_RUN_SIMILARITY)
        self.assertLess(swarm.similar(e, f), swarm.SAME_RUN_SIMILARITY)


class RunnerControlTest(Base):
    def test_workers_and_machine_limits_change_during_a_run(self):
        self.assertEqual(swarm.workers(self.st, self.cfg), 5)
        self.assertEqual(run_cli(self.home, "workers", "2")[0], 0)
        self.assertEqual(swarm.workers(self.st, self.cfg), 2)
        self.assertIsNone(swarm.machine_block(self.cfg))
        self.cfg["run"] = {**self.cfg["run"], "max_load": 20}
        with mock.patch("os.getloadavg", return_value=(21.0, 5.0, 5.0)):
            self.assertIn("load 21.0 > 20", swarm.machine_block(self.cfg))
        with mock.patch("os.getloadavg", return_value=(19.0, 50.0, 50.0)):
            self.assertIsNone(swarm.machine_block(self.cfg))
            self.cfg["run"]["max_load"] = "auto"
            with mock.patch("os.cpu_count", return_value=8):
                self.assertIn("load 19.0 > 12", swarm.machine_block(self.cfg))

    def test_critics_run_beside_testers_and_before_reviewers(self):
        swarm.add_task(self.st, "reviewer", "f", "r", "s")
        swarm.add_task(self.st, "critic", "design", "c", "s")
        swarm.add_task(self.st, "tester", "f", "t", "s")
        swarm.add_task(self.st, "planner", "g", "p", "s")
        self.assertEqual([self.claim()["task"]["role"] for _ in range(3)], ["critic", "planner", "tester"])
        self.assertEqual(self.claim()["reason"], "waiting")

    def test_explorer_config_takes_the_exploratory_tasks_with_its_own_limits(self):
        self.cfg["roles"] = {"tester": {"command": "opencode run", "model": "cheap"},
                             "explorer": {"command": "claude -p", "model": "strong"}}
        a = self.st.task(swarm.add_task(self.st, "tester", "f", "Explore: a user", "s"))
        b = self.st.task(swarm.add_task(self.st, "tester", "f", "cases", "s"))
        self.assertEqual([swarm.agent_role(self.cfg, t) for t in (a, b)], ["explorer", "tester"])
        t = self.claim()["task"]
        self.assertEqual(t["id"], a["id"])
        swarm.release(self.st, self.cfg, t["id"], t["claim_token"], "rate_limited", "limit")
        self.assertEqual(self.claim()["task"]["id"], b["id"], "a limit of the explorer's provider leaves testers alone")
        self.assertEqual(self.claim()["reason"], "backoff")
        del self.cfg["roles"]["explorer"]
        self.assertEqual(swarm.agent_role(self.cfg, a), "tester")

    def test_agents_get_a_tmpdir_short_enough_for_chromes_socket(self):
        tmp = swarm.agent_tmp()
        self.addCleanup(os.rmdir, tmp)
        self.assertLess(len(tmp), 30)

    def test_exploratory_tasks_get_their_prompt_and_planners_must_plan_them(self):
        a = self.st.task(swarm.add_task(self.st, "tester", "f", "Explore: a user", "s"))
        b = self.st.task(swarm.add_task(self.st, "tester", "f", "cases", "s"))
        self.assertIn("## Exploratory task", swarm.render_prompt(self.st, self.cfg, a, self.home))
        self.assertNotIn("## Exploratory task", swarm.render_prompt(self.st, self.cfg, b, self.home))
        path = os.path.join(self.home, "tasks.json")
        plan = [{"feature": "f", "title": t, "spec": "s"} for t in ("one", "two", "three", "four")]
        for titles, rc in ((2, 1), (3, 0)):
            plan = [{**t, "title": f"Explore: {i}" if i < titles else "cases"} for i, t in enumerate(plan)]
            with open(path, "w") as f:
                json.dump(plan, f)
            self.assertEqual(run_cli(self.home, "plan-import", path, env={"SWARM_ROLE": "planner"})[0], rc)


class LeaseTest(Base):
    def expire(self, tid, owner, agent_pid=None):
        self.st.c.execute("UPDATE tasks SET lease_until=?, owner=?, agent_pid=? WHERE id=?",
                          (time.time() - 1, owner, agent_pid, tid))

    def test_live_owner_keeps_an_expired_lease(self):
        tid = swarm.add_task(self.st, "tester", "f", "t", "s")
        self.claim()
        self.expire(tid, OWNER)
        self.assertIsNone(self.claim()["task"])  # never double-run a living worker
        self.assertEqual(self.st.task(tid)["status"], "claimed")

    def test_live_agent_of_dead_runner_keeps_the_lease(self):
        tid = swarm.add_task(self.st, "tester", "f", "t", "s")
        self.claim()
        self.expire(tid, f"{socket.gethostname()}:{dead_pid()}", agent_pid=os.getpid())
        self.assertIsNone(self.claim()["task"])

    def test_dead_owner_is_requeued_without_attempt(self):
        tid = swarm.add_task(self.st, "tester", "f", "t", "s")
        old = self.claim()["task"]
        self.expire(tid, f"{socket.gethostname()}:{dead_pid()}", agent_pid=dead_pid())
        new = self.claim()["task"]
        self.assertEqual(new["id"], tid)
        self.assertEqual((new["attempts"], new["lease_expiries"]), (0, 1))
        # the old claim is void: no heartbeat, no finish
        self.assertFalse(swarm.heartbeat(self.st, self.cfg, tid, old["claim_token"]))
        with self.assertRaises(SystemExit), contextlib.redirect_stderr(io.StringIO()):
            swarm.finish(self.st, tid, old["claim_token"], "done", "late")
        self.assertTrue(swarm.heartbeat(self.st, self.cfg, tid, new["claim_token"]))

    def test_other_host_gets_a_grace_period(self):
        tid = swarm.add_task(self.st, "tester", "f", "t", "s")
        self.claim()
        self.expire(tid, "elsewhere:1")
        self.assertIsNone(self.claim()["task"])
        self.st.c.execute("UPDATE tasks SET lease_until=? WHERE id=?", (time.time() - 400, tid))
        self.assertEqual(self.claim()["task"]["id"], tid)

    def test_repeated_lease_loss_fails_the_task(self):
        tid = swarm.add_task(self.st, "tester", "f", "t", "s")
        for _ in range(3):
            self.claim()
            self.expire(tid, f"{socket.gethostname()}:{dead_pid()}")
        self.claim()
        self.assertEqual(self.st.task(tid)["status"], "failed")


class BudgetTest(Base):
    def test_stop_file(self):
        swarm.add_task(self.st, "tester", "f", "t", "s")
        run_cli(self.home, "stop")
        self.assertEqual(self.claim()["reason"], "stop")
        run_cli(self.home, "stop", "--clear")
        self.assertIsNotNone(self.claim()["task"])

    def test_token_budget_weights_cache_reads(self):
        swarm.add_task(self.st, "tester", "f", "t", "s")
        self.cfg["budget"]["max_tokens"] = 1000
        self.st.c.execute("INSERT INTO attempts(task_id, tokens_in, tokens_out, cache_read) VALUES('x', 100, 100, 7000)")
        self.assertEqual(swarm.tokens_used(self.st, self.cfg), 900)
        self.assertIsNotNone(self.claim()["task"])
        swarm.add_task(self.st, "tester", "f", "t2", "s")
        self.st.c.execute("INSERT INTO attempts(task_id, tokens_in) VALUES('x', 200)")
        self.assertEqual(self.claim()["reason"], "budget")

    def test_wall_budget(self):
        swarm.add_task(self.st, "tester", "f", "t", "s")
        self.cfg["budget"]["max_wall_minutes"] = 1
        self.st.set_meta("run_started_at", time.time() - 120)
        self.assertEqual(self.claim()["reason"], "budget")


class RunnerHelpersTest(Base):
    def test_rate_limit_detection_ignores_transcript_body(self):
        so, se = os.path.join(self.home, "so"), os.path.join(self.home, "se")
        with open(so, "w") as f:
            f.write("tested GET /x -> 429 Too Many Requests\n" + "\n".join(f"line {i}" for i in range(10)))
        open(se, "w").close()
        self.assertFalse(swarm.is_rate_limited(self.cfg, 1, so, se))
        with open(se, "w") as f:
            f.write("Error: usage limit reached, resets at 5pm")
        self.assertTrue(swarm.is_rate_limited(self.cfg, 1, so, se))
        self.assertFalse(swarm.is_rate_limited(self.cfg, 0, so, se))

    def test_usage_parser(self):
        p = os.path.join(self.home, "t")
        with open(p, "w") as f:
            f.write('{"type":"assistant"}\n{"type":"result","usage":{"input_tokens":5,"output_tokens":7,'
                    '"cache_read_input_tokens":11,"cache_creation_input_tokens":13}}\n')
        self.assertEqual(swarm.parse_usage(p), {"tokens_in": 5, "tokens_out": 7, "cache_read": 11, "cache_write": 13})

    def test_usage_parser_sums_opencode_steps(self):
        p = os.path.join(self.home, "oc")
        with open(p, "w") as f:
            f.write('{"type":"step_start","part":{"type":"step-start"}}\n'
                    '{"type":"step_finish","part":{"type":"step-finish","tokens":{"input":100,"output":10,'
                    '"reasoning":5,"cache":{"read":1000,"write":0}}}}\n'
                    '{"type":"text","part":{"text":"done"}}\n'
                    '{"type":"step_finish","part":{"type":"step-finish","tokens":{"input":20,"output":3,'
                    '"reasoning":0,"cache":{"read":2000,"write":7}}}}\n')
        self.assertEqual(swarm.parse_usage(p), {"tokens_in": 120, "tokens_out": 18, "cache_read": 3000, "cache_write": 7})

    def test_build_argv(self):
        argv, stdin = swarm.build_argv({"command": "claude -p --model {model}", "model": "haiku"}, None, "/p", "/w")
        self.assertEqual((argv, stdin), (["claude", "-p", "--model", "haiku"], True))
        argv, stdin = swarm.build_argv({"command": "x --prompt-file {prompt_file}"}, "m", "/p", "/w")
        self.assertEqual((argv, stdin), (["x", "--prompt-file", "/p"], False))

    def test_example_config_parses(self):
        cfg = swarm.load_config(os.path.join(os.path.dirname(HERE), "swarm.config.example.toml"))
        self.assertEqual(cfg["roles"]["planner"]["model"], "opus")
        self.assertEqual(cfg["budget"]["max_tokens"], 150_000_000)
        # the recommended mix runs on two CLIs, so two independent limit groups
        self.assertEqual({swarm.limit_group(cfg, r) for r in cfg["roles"]}, {"claude", "opencode"})


class Seeded(Base):
    def setUp(self):
        super().setUp()
        self.tid = swarm.add_task(self.st, "tester", "holdings", "t", "s")
        self.f1 = swarm.add_finding(self.st, self.tid, {"title": "Sort arrow wrong", "severity": "low"})
        self.f2 = swarm.add_finding(self.st, self.tid, {"title": "Sort arrow inverted", "severity": "low"})
        self.f3 = swarm.add_finding(self.st, self.tid, {"title": "No quotes offline", "severity": "medium"})

    def write(self, data):
        p = os.path.join(self.home, "c.json")
        with open(p, "w") as f:
            json.dump(data, f)
        return p

    def cluster(self, **kw):
        c = {"key": "holdings/sort-arrow", "title": "Sort arrow points the wrong way", "severity": "low",
             "verdict": "verified", "kind": "layout", "repro_kind": "playwright", "repro": "digest /holdings",
             "caught_by": "[e2e] convention rule", "finding_ids": [self.f1, self.f2]}
        c.update(kw)
        return c


class ConsolidationTest(Seeded):

    def test_validation(self):
        bad = swarm.consolidate_import(self.st, self.write(
            {"feature": "holdings", "clusters": [self.cluster(caught_by=None, key="Bad Key")]}))
        self.assertFalse(bad["ok"])
        text = " ".join(bad["errors"])
        self.assertIn("caught_by", text)
        self.assertIn("key must look like", text)
        self.assertIn("neither clustered nor rejected", text)
        dup = swarm.consolidate_import(self.st, self.write(
            {"feature": "holdings", "clusters": [self.cluster()], "rejected": [{"finding_id": self.f1, "reason": "x"}]}))
        self.assertFalse(dup["ok"])

    def test_import_sets_verdicts(self):
        ok = swarm.consolidate_import(self.st, self.write(
            {"feature": "holdings", "clusters": [self.cluster()], "rejected": [{"finding_id": self.f3, "reason": "setup"}]}))
        self.assertTrue(ok["ok"], ok)
        v = {f["id"]: (f["verdict"], f["cluster_key"]) for f in swarm.findings(self.st)}
        self.assertEqual(v[self.f1], ("verified", "holdings/sort-arrow"))
        self.assertEqual(v[self.f3], ("rejected", None))

    def test_same_cause_under_two_features_is_one_cluster(self):
        # run a: three reviewers, each working on one feature, verified a root cause that another one had already
        self.assertTrue(swarm.consolidate_import(self.st, self.write(
            {"feature": "holdings", "clusters": [self.cluster()], "rejected": [{"finding_id": self.f3, "reason": "x"}]}), "r-1")["ok"])
        t = swarm.add_task(self.st, "tester", "trades", "t", "s")
        f = swarm.add_finding(self.st, t, {"title": "Sort arrow wrong on trades", "severity": "low"})
        twin = self.cluster(key="trades/arrow", title="Sort arrow points the wrong way on trades", finding_ids=[f])
        res = swarm.consolidate_import(self.st, self.write({"feature": "trades", "clusters": [twin]}), "r-2")
        self.assertIn("looks like holdings/sort-arrow", res["errors"][0])
        joined = {**twin, "key": "holdings/sort-arrow", "title": "other words"}
        self.assertTrue(swarm.consolidate_import(self.st, self.write({"feature": "trades", "clusters": [joined]}), "r-2")["ok"])
        cl = self.st.q("SELECT title, finding_ids FROM clusters")
        self.assertEqual([(c["title"], json.loads(c["finding_ids"])) for c in cl],
                         [("Sort arrow points the wrong way", [self.f1, self.f2, f])])
        distinct = {**twin, "distinct_from": ["holdings/sort-arrow"]}
        self.assertTrue(swarm.consolidate_import(self.st, self.write({"feature": "trades", "clusters": [distinct]}), "r-2")["ok"])

    def test_several_runners_queue_the_reviewers_once(self):
        self.st.c.execute("UPDATE tasks SET status='done'")
        other = swarm.Store(self.home)
        real = swarm.consolidate_export

        def slow(*args):  # the second runner arrives while the first one exports
            with self.assertRaises(sqlite3.OperationalError):
                other.c.execute("PRAGMA busy_timeout=0")
                swarm.maybe_consolidate(other, self.cfg, quiet=True)
            return real(*args)
        with mock.patch.object(swarm, "consolidate_export", slow):
            self.assertTrue(swarm.maybe_consolidate(self.st, self.cfg, quiet=True))
        self.assertFalse(swarm.maybe_consolidate(other, self.cfg, quiet=True))
        other.c.close()
        self.assertEqual(self.st.one("SELECT COUNT(*) FROM tasks WHERE role='reviewer'"), 1)

    def test_a_feature_is_reviewed_when_it_is_done_and_late_findings_once_more(self):
        # run b: finished features waited 29 minutes on average for the last testers of the others
        def reviews():
            swarm.maybe_consolidate(self.st, self.cfg, quiet=True)
            return [r["id"] for r in self.st.q("SELECT id FROM tasks WHERE role='reviewer' ORDER BY id")]
        critic = swarm.add_task(self.st, "critic", "design", "c", "s")
        other = swarm.add_task(self.st, "tester", "trades", "t", "s")
        self.st.c.execute("UPDATE tasks SET status='done' WHERE id=?", (self.tid,))
        self.assertEqual(reviews(), [], "critics write under every feature")
        self.st.c.execute("UPDATE tasks SET status='done' WHERE id=?", (critic,))
        self.assertEqual(reviews(), ["r-holdings-01"])
        self.assertEqual(self.claim()["task"]["id"], "r-holdings-01", "before the tester of the other feature")
        late = swarm.add_finding(self.st, other, {"title": "Seen in passing", "severity": "low", "feature": "holdings"})
        done = {"feature": "holdings", "clusters": [self.cluster()], "rejected": [{"finding_id": self.f3, "reason": "x"}]}
        self.assertTrue(swarm.consolidate_import(self.st, self.write(done), "r-holdings-01")["ok"], "the late one is not asked for")
        self.st.c.execute("UPDATE tasks SET status='done' WHERE role='reviewer'")
        self.assertEqual(reviews(), ["r-holdings-01"], "trades may still add more")
        self.st.c.execute("UPDATE tasks SET status='done'")
        self.assertEqual(reviews(), ["r-holdings-01", "r-holdings-02"])
        with open(os.path.join(self.home, "consolidate", "findings-holdings.json")) as f:
            self.assertEqual([x["id"] for x in json.load(f)["findings"]], [late])
        self.st.c.execute("UPDATE tasks SET status='done'")
        self.assertEqual(len(reviews()), 2, "a review that left findings open is not repeated for ever")

    def test_two_reviewers_importing_at_once_see_each_other(self):
        path, other, real = self.write({"feature": "holdings", "clusters": [self.cluster()],
                                        "rejected": [{"finding_id": self.f3, "reason": "setup"}]}), swarm.Store(self.home), swarm.check_class
        other.c.execute("PRAGMA busy_timeout=0")

        def slow(text):
            with self.assertRaises(sqlite3.OperationalError):
                swarm.consolidate_import(other, path, "r-2")
            return real(text)
        with mock.patch.object(swarm, "check_class", slow):
            self.assertTrue(swarm.consolidate_import(self.st, path, "r-1")["ok"])
        other.c.close()

    def test_export_groups_by_feature(self):
        files = swarm.consolidate_export(self.st, self.cfg, os.path.join(self.home, "exp"), [])
        with open(files["holdings"]) as f:
            data = json.load(f)
        self.assertEqual(len(data["findings"]), 3)


class FilingTest(Seeded):
    def setUp(self):
        super().setUp()
        self.st.set_meta("run_id", "run-1")
        f4 = swarm.add_finding(self.st, self.tid, {"title": "Total off by one cent", "severity": "high"})
        f5 = swarm.add_finding(self.st, self.tid, {"title": "Chart legend overlaps on phones", "severity": "low"})
        res = swarm.consolidate_import(self.st, self.write({"feature": "holdings", "clusters": [
            self.cluster(),
            self.cluster(key="holdings/total-cent", title="Holdings total off by one cent", severity="high",
                         finding_ids=[f4], repro_kind="api", repro="curl"),
            self.cluster(key="holdings/legend-overlap", title="Chart legend overlaps the donut on phones",
                         finding_ids=[f5]),
        ], "rejected": [{"finding_id": self.f3, "reason": "setup"}]}))
        self.assertTrue(res["ok"], res)
        self.existing = [
            {"number": 7, "title": "[holdings] something else", "state": "OPEN", "key": "holdings/total-cent"},
            {"number": 9, "title": "[holdings] Chart legend overlaps the donut on phones", "state": "CLOSED", "key": None},
        ]

    def test_plan_prefers_comments(self):
        plan = {p["cluster"]["key"]: p for p in swarm.plan_filing(self.st, self.cfg, self.existing, "run-1")}
        self.assertEqual((plan["holdings/total-cent"]["action"], plan["holdings/total-cent"]["issue"]), ("comment", 7))
        self.assertEqual(plan["holdings/legend-overlap"]["issue"], 9)
        self.assertIn("regression", plan["holdings/legend-overlap"]["why"])
        self.assertEqual(plan["holdings/sort-arrow"]["action"], "create")
        self.assertEqual(list(plan)[0], "holdings/total-cent")  # high severity first

    def test_issue_closed_as_not_planned_is_never_filed_again(self):
        self.existing[1].update(state="closed", intended=True)
        plan = {p["cluster"]["key"]: p for p in swarm.plan_filing(self.st, self.cfg, self.existing, "run-1")}
        self.assertEqual((plan["holdings/legend-overlap"]["action"], plan["holdings/legend-overlap"]["issue"]), ("skip", 9))
        rc, outp, _ = run_cli(self.home, "file", "--existing", self.write(self.existing))
        self.assertEqual(rc, 0)
        self.assertIn("## SKIP holdings/legend-overlap: matches #9", outp)
        self.assertNotIn("## COMMENT on #9", outp)
        self.assertIn("1 skipped (intended", outp)

    def test_needs_decision_adds_decision_label(self):
        self.st.c.execute("UPDATE clusters SET needs_decision=1 WHERE key='holdings/sort-arrow'")
        rc, outp, _ = run_cli(self.home, "file", "--existing", self.write(self.existing))
        self.assertEqual(rc, 0)
        self.assertIn("labels: agent-found, severity:low, zu klären", outp)

    def test_old_runs_are_repeated_on_main_before_filing(self):
        gh, log = self.fake_gh()
        self.st.set_meta("run_started_at", time.time() - 4 * 3600)
        rc, _, err = run_cli(self.home, "file", "--execute", env={"SWARM_GH": gh})
        self.assertEqual(rc, 7)
        self.assertIn("holdings/total-cent", err)
        self.assertNotIn("holdings/sort-arrow", err, "low ones are not held back")
        self.assertIn("not checked", self.early())
        self.assertEqual(run_cli(self.home, "on-main", "holdings/total-cent", "fixed", "--ref", "#12")[0], 0)
        self.assertIn("fixed (#12)", self.early())
        self.assertNotIn("Sort arrow", self.early())
        rc, plan, _ = run_cli(self.home, "file", "--existing", self.write([]))
        self.assertIn("## SKIP holdings/total-cent: on the newest main: fixed (#12)", plan)
        self.assertEqual(run_cli(self.home, "file", "--execute", env={"SWARM_GH": gh})[0], 0)
        self.assertNotIn("off by one cent", " ".join(" ".join(c[0]) for c in read_calls(log)))

    def early(self):
        with open(swarm.early_report(self.st)) as f:
            return f.read()

    def test_dry_run_prints_and_sends_nothing(self):
        ex = os.path.join(self.home, "existing.json")
        with open(ex, "w") as f:
            json.dump(self.existing, f)
        rc, outp, err = run_cli(self.home, "file", "--existing", ex)
        self.assertEqual(rc, 0)
        self.assertIn("## CREATE [holdings] Sort arrow points the wrong way", outp)
        self.assertIn("## COMMENT on #7", outp)
        self.assertIn("Which check would have caught this?", outp)
        self.assertIn("swarm-key: holdings/sort-arrow", outp)
        self.assertIn("dry run", err)
        self.assertEqual(self.st.one("SELECT COUNT(*) FROM filings"), 0)

    def test_cap_on_new_issues(self):
        rc, _, err = run_cli(self.home, "file", "--existing", self.write([]), "--max-new", "0")
        self.assertEqual(rc, 6)
        self.assertIn("cap is 0", err)

    def fake_gh(self):
        log = os.path.join(self.home, "gh.log")
        gh = os.path.join(self.home, "gh")
        with open(gh, "w") as f:
            f.write(f"""#!{sys.executable}
import json, sys
a = sys.argv[1:]
inp = sys.stdin.read() if "--body-file" in a else ""
open({log!r}, "a").write(json.dumps([a, inp]) + "\\n")
if a[:2] == ["api", "--paginate"] and "/comments" not in a[2]:
    for i in range(1, 251):  # three pages worth; marker on #2
        body = "x <!-- swarm-key: holdings/sort-arrow -->" if i == 2 else ""
        print(json.dumps({{"number": i, "title": f"[other] issue {{i}}", "state": "closed", "body": body}}))
elif a[:2] == ["issue", "create"]:
    print("https://github.com/o/r/issues/900")
""")
        os.chmod(gh, 0o755)
        return gh, log

    def test_execute_is_idempotent_and_dedupes_across_all_pages(self):
        gh, log = self.fake_gh()
        env = {"SWARM_GH": gh}
        rc, outp, err = run_cli(self.home, "file", "--execute", env=env)
        self.assertEqual(rc, 0, err)
        calls = read_calls(log)
        creates = [c for c in calls if c[0][:2] == ["issue", "create"]]
        comments = [c for c in calls if c[0][:2] == ["issue", "comment"]]
        # sort-arrow matched issue #2 by key (page 1 of 3); the other two clusters are new + the run report
        self.assertEqual(len(creates), 3)
        self.assertTrue(any("Run report run-1" in " ".join(c[0]) for c in creates))
        self.assertEqual([c[0][2] for c in comments], ["2"])
        self.assertIn("Seen again in swarm run `run-1`", comments[0][1])
        self.assertNotIn("Sort arrow", comments[0][1])  # one line, not the full body
        open(log, "w").close()
        rc, _, _ = run_cli(self.home, "file", "--execute", env=env)
        calls = read_calls(log)
        self.assertFalse([c for c in calls if c[0][:2] in (["issue", "create"], ["issue", "comment"])])

    def test_report_chunks_fit_github(self):
        with self.st.tx():
            for i in range(800):
                swarm.add_finding(self.st, self.tid, {"title": f"finding number {i} " + "x" * 120, "severity": "low"})
        chunks = swarm.run_report(self.st, "run-1", [])
        self.assertGreater(len(chunks), 1)
        self.assertTrue(all(len(c) <= swarm.BODY_LIMIT + 200 for c in chunks))
        self.assertEqual(sum(c.count("\n| F") for c in chunks), 805)

    def test_public_text(self):
        self.assertEqual(swarm.public_text(self.st, f"see {self.home}/runs/x.png"), "see $SWARM_HOME/runs/x.png")
        self.assertEqual(swarm.public_text(self.st, "at /home/someone/x"), "at ~/x")
        with self.assertRaises(SystemExit), contextlib.redirect_stderr(io.StringIO()):
            swarm.public_text(self.st, "token ghp_" + "a" * 36)


class EndToEndTest(unittest.TestCase):
    def test_fake_swarm_run(self):
        with tempfile.TemporaryDirectory() as home:
            agent = f"{sys.executable} {os.path.join(HERE, 'fake_agent.py')}"
            cfg = os.path.join(home, "cfg.toml")
            with open(cfg, "w") as f:
                f.write(f"""
[run]
heartbeat_seconds = 0.2
max_attempts = 2
[rate_limit]
backoff_seconds = [0.1]
[budget]
max_tokens = 10_000_000
""" + "".join(f'[roles.{r}]\nmodel = "fake"\ncommand = "{agent}"\n' for r in ("planner", "tester", "explorer", "reviewer")))
            feats = os.path.join(home, "features")
            os.makedirs(feats)
            for name in ("holdings.md", "README.md"):
                open(os.path.join(feats, name), "w").close()
            env = {"SWARM_GH": os.path.join(home, "no-gh"), "FAKE_RATE_LIMIT_ONCE": "1", "FAKE_CRASH": "t-holdings-03",
                   "FAKE_LINGER": "0.6"}
            rc, outp, _ = run_cli(home, "init", "--config", cfg, "--run-id", "fake-1", "--plan-features", feats, env=env)
            self.assertEqual(json.loads(outp)["planner_tasks"], ["p-holdings-01"])
            rc, _, _ = run_cli(home, "add", "--feature", "holdings", "--title", "crashes", "--spec", "s", "--id", "t-holdings-03")
            rc, _, err = run_cli(home, "run", "--workers", "3", "--poll", "0.02", env=env)
            self.assertEqual(rc, 1, err)  # one task failed, so the run is not clean
            st = swarm.Store(home)
            tasks = {t["id"]: dict(t) for t in st.q("SELECT * FROM tasks")}
            self.assertEqual(tasks["t-holdings-03"]["status"], "failed")
            testers = [t for t in tasks.values() if t["role"] == "tester" and t["id"] != "t-holdings-03"]
            self.assertEqual(len(testers), 2)
            for t in testers:  # rate-limited once each, never counted as an attempt
                self.assertEqual((t["status"], t["attempts"], t["rate_limit_hits"]), ("done", 0, 1))
            self.assertEqual(tasks["r-holdings-01"]["status"], "done")
            self.assertEqual(st.one("SELECT COUNT(*) FROM findings WHERE verdict='verified'"), 2)
            self.assertGreater(swarm.tokens_used(st, swarm.load_config(cfg)), 0)
            # Agents that mark their task done and then print their usage are not killed before the usage line.
            for role in ("planner", "reviewer"):
                self.assertGreater(st.one("SELECT MIN(a.tokens_in) FROM attempts a JOIN tasks t ON t.id=a.task_id"
                                          " WHERE t.role=?", (role,)), 0, role)
            with open(os.path.join(home, "EARLY.md")) as f:
                self.assertIn("## [high] Total shows zero after reload", f.read())
            rc, report, _ = run_cli(home, "report")
            self.assertIn("1 FAILED", report)
            self.assertIn("API golden test on the overview total", report)
            rc, plan, _ = run_cli(home, "file", env={"SWARM_GH": os.path.join(home, "no-gh")})
            self.assertEqual(rc, 0)
            self.assertIn("1 new issue(s)", plan)
            self.assertIn("## CREATE [swarm] Run report fake-1", plan)
            st.c.close()


class RunnerEdgeTest(unittest.TestCase):
    def test_missing_agent_binary_and_unconfigured_role(self):
        with tempfile.TemporaryDirectory() as home:
            cfg = os.path.join(home, "cfg.toml")
            with open(cfg, "w") as f:
                f.write('[roles.tester]\ncommand = "/nonexistent/agent-cli"\n')
            run_cli(home, "init", "--config", cfg)
            run_cli(home, "add", "--feature", "f", "--title", "t", "--spec", "s", "--id", "t1")
            run_cli(home, "add", "--role", "fixer", "--feature", "f", "--title", "fix", "--spec", "s", "--id", "x1")
            rc, _, err = run_cli(home, "run", "--poll", "0.01", env={"SWARM_GH": "/nonexistent"})
            self.assertEqual(rc, 1)
            self.assertIn("roles without a [roles.*] config: fixer", err)
            st = swarm.Store(home)
            self.assertEqual((st.task("t1")["status"], st.task("t1")["attempts"]), ("failed", 2))
            self.assertEqual(st.task("x1")["status"], "pending")
            st.c.close()

    def test_agy_usage_and_relative_reset_parsing(self):
        base = 1_765_000_000.0
        self.assertEqual(swarm.parse_reset("Individual quota reached. Resets in 27m56s.", now=base), base + 27 * 60 + 56)
        self.assertEqual(swarm.parse_reset("Resets in 2h15m30s", now=base), base + 2 * 3600 + 15 * 60 + 30)
        self.assertEqual(swarm.parse_reset("Resets in 45s", now=base), base + 45)
        with tempfile.TemporaryDirectory() as tmp:
            out = os.path.join(tmp, "out.jsonl")
            err = os.path.join(tmp, "err.log")
            open(err, "w").close()
            with open(out, "w") as f:
                f.write(json.dumps({
                    "event": "result",
                    "result": {
                        "status": "ERROR",
                        "error": "Individual quota reached. Resets in 27m56s.",
                        "usage": {"input_tokens": 1200, "output_tokens": 300, "thinking_tokens": 450, "cache_read_tokens": 8000},
                    },
                }) + "\n")
            u = swarm.parse_usage(out)
            self.assertEqual(u, {"tokens_in": 1200, "tokens_out": 750, "cache_read": 8000, "cache_write": 0})
            cfg = swarm.load_config(None)
            self.assertTrue(swarm.is_rate_limited(cfg, 0, out, err))
            self.assertTrue(swarm.is_rate_limited(cfg, 1, out, err))


if __name__ == "__main__":
    unittest.main()
