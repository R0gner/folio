#!/usr/bin/env python3
"""Plants the calibration bugs of seeds.json: seed.py <checkout> [01,03]. Prints the planted ids.
Each edit replaces the one place where `old` occurs, so changes elsewhere in the file never break a seed."""
import contextlib
import json
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))


def plant(root, seeds, write=True):
    """Returns the ids whose text is missing or not unique; nothing is written then."""
    files, broken = {}, []
    for s in seeds:
        for e in s["edits"]:
            path = os.path.join(root, e["file"])
            if path not in files:
                with contextlib.suppress(FileNotFoundError), open(path, encoding="utf-8") as f:
                    files[path] = f.read()
            if files.get(path, "").count(e["old"]) != 1:
                broken.append(s["id"])
            else:
                files[path] = files[path].replace(e["old"], e["new"], 1)
    if write and not broken:
        for path, text in files.items():
            with open(path, "w", encoding="utf-8") as f:
                f.write(text)
    return broken


if __name__ == "__main__":
    with open(os.path.join(HERE, "seeds.json"), encoding="utf-8") as f:
        seeds = json.load(f)["seeds"]
    want = set(sys.argv[2].split(",")) if len(sys.argv) > 2 else {s["id"] for s in seeds}
    seeds = [s for s in seeds if s["id"] in want]
    broken = plant(sys.argv[1], seeds)
    if broken:
        sys.exit(f"seed(s) {', '.join(broken)}: `old` in seeds.json no longer occurs exactly once, update it")
    print(",".join(s["id"] for s in seeds))
