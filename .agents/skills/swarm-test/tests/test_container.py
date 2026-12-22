"""run-tester.sh against a fake `docker` that records its arguments: what a tester may see and reach."""
import json
import os
import signal
import subprocess
import tempfile
import time
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
RUN = os.path.join(HERE, "..", "container", "run-tester.sh")
FAKE = """#!/usr/bin/env python3
import json, os, sys, time
with open(os.environ["FAKE_LOG"], "a") as f:
    f.write(json.dumps(sys.argv[1:]) + "\\n")
if sys.argv[1] == "exec" and os.environ.get("FAKE_NO_FIREWALL"):
    sys.exit(1)
if sys.argv[1] == "run" and "-i" in sys.argv:
    sys.stdout.write(sys.stdin.read())
    time.sleep(float(os.environ.get("FAKE_SLEEP", "0")))
    sys.exit(int(os.environ.get("FAKE_RC", "0")))
"""


@unittest.skipIf(os.getuid() == 0, "run-tester.sh refuses to run as root")
class ContainerTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.d = tmp.name
        self.log = os.path.join(self.d, "docker.log")
        self.home = os.path.join(self.d, "home")
        self.work = os.path.join(self.home, "runs", "t-1", "attempt-1")
        os.makedirs(self.work)
        for name in ("swarm.py", "swarm.db"):
            open(os.path.join(self.home, name), "w").close()
        with open(os.path.join(self.d, "docker"), "w") as f:
            f.write(FAKE)
        os.chmod(os.path.join(self.d, "docker"), 0o755)

    def start(self, **env):
        base = {"PATH": f"{self.d}:{os.environ['PATH']}", "FAKE_LOG": self.log, "SWARM_HOME": self.home,
                "SWARM_WORKDIR": self.work, "SWARM_TASK_ID": "t-1", "SWARM_CLAIM": "c", "FOLIO_CHECKOUT": "/co",
                "GH_TOKEN": "secret", "SWARM_AGENT_HOME": "/login"}
        return subprocess.Popen([RUN, "agent", "--flag"], stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                stderr=subprocess.PIPE, text=True, env=base | env)

    def calls(self):
        if not os.path.exists(self.log):
            return []
        with open(self.log) as f:
            return [json.loads(x) for x in f]

    def test_tester_sees_only_its_mounts_and_joins_the_firewalled_network(self):
        p = self.start(FAKE_RC="3")
        out, _ = p.communicate("the prompt", timeout=20)
        self.assertEqual((p.returncode, out), (3, "the prompt"))
        holder, tester = [c for c in self.calls() if c[0] == "run"]
        self.assertIn("NET_ADMIN", holder)
        self.assertFalse([a for a in holder if a == "-v"])
        self.assertNotIn("NET_ADMIN", tester)
        self.assertEqual(tester[tester.index("--user") + 1], f"{os.getuid()}:{os.getgid()}")
        self.assertEqual(tester[tester.index("--network") + 1], "container:" + holder[holder.index("--name") + 1])
        mounts = [tester[i + 1] for i, a in enumerate(tester) if a == "-v"]
        self.assertEqual(mounts, [f"{self.home}:{self.home}", f"{self.home}/swarm.py:{self.home}/swarm.py:ro",
                                  f"{self.home}/runs:{self.home}/runs:ro", f"{self.work}:{self.work}",
                                  "/co:/co:ro", "/login:/run/agent-home:ro"])
        envs = [tester[i + 1] for i, a in enumerate(tester) if a == "-e"]
        self.assertNotIn("GH_TOKEN", envs)
        self.assertIn("TMPDIR=/tmp", envs)  # not in the work dir: the runner cleans up PIDs it finds there
        self.assertEqual(self.calls()[-1][:2], ["rm", "-f"])

    def test_no_tester_without_firewall_or_on_a_shared_network(self):
        p = self.start(FAKE_NO_FIREWALL="1", SWARM_FIREWALL_TRIES="3")
        p.communicate("", timeout=20)
        self.assertEqual(p.returncode, 2)
        self.assertEqual(len([c for c in self.calls() if c[0] == "run"]), 1)
        os.remove(self.log)
        for net in ("host", "bridge", "container:x"):
            p = self.start(SWARM_NETWORK=net)
            p.communicate("", timeout=20)
            self.assertEqual((p.returncode, self.calls()), (2, []))

    def test_stopping_the_wrapper_removes_the_containers(self):
        p = self.start(FAKE_SLEEP="30")
        p.stdin.close()
        deadline = time.time() + 10
        while time.time() < deadline and not any("-i" in c for c in self.calls()):
            time.sleep(0.05)
        p.send_signal(signal.SIGTERM)
        self.assertEqual(p.wait(timeout=10), 143)
        p.stdout.close()
        p.stderr.close()
        self.assertEqual(self.calls()[-1][:2], ["rm", "-f"])


if __name__ == "__main__":
    unittest.main()
