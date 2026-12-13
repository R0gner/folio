#!/usr/bin/env bash
# Builds a throwaway, seeded Folio checkout for calibrating the tester role.
#   make-checkout.sh <dest-dir> [--seeds 01,03,07] [--build]
# The checkout is a `git archive` export (no .git, so no diff or history to peek at) of this repository's HEAD
# with the planted-bug patches applied and this calibration folder removed. Point env.checkout at it.
set -euo pipefail
DEST=${1:?usage: make-checkout.sh <dest-dir> [--seeds 01,03] [--build]}; shift
SEEDS=""; BUILD=0
while [ $# -gt 0 ]; do
  case "$1" in
    --seeds) SEEDS="$2"; shift 2 ;;
    --build) BUILD=1; shift ;;
    *) echo "unknown option $1" >&2; exit 2 ;;
  esac
done
HERE=$(cd "$(dirname "$0")" && pwd)
REPO=$(git -C "$HERE" rev-parse --show-toplevel)
DEST=$(realpath -m "$DEST")
case "$DEST/" in "$REPO/"*) echo "dest must be outside the repository" >&2; exit 2 ;; esac
[ -e "$DEST" ] && [ -n "$(ls -A "$DEST" 2>/dev/null)" ] && { echo "$DEST exists and is not empty" >&2; exit 2; }
mkdir -p "$DEST"
git -C "$REPO" archive --format=tar HEAD | tar -x -C "$DEST"
applied=()
for p in "$HERE"/seeds/*.patch; do
  id=$(basename "$p" | cut -d- -f1)
  if [ -n "$SEEDS" ] && [[ ",$SEEDS," != *",$id,"* ]]; then continue; fi
  (cd "$DEST" && git apply "$p") || { echo "seed $id no longer applies: regenerate it" >&2; exit 1; }
  applied+=("$id")
done
rm -rf "$DEST/.agents/skills/swarm-test/calibration"
echo "seeded checkout: $DEST (seeds: $(IFS=,; echo "${applied[*]}"))"
if [ "$BUILD" = 1 ]; then
  (cd "$DEST/backend" && ./gradlew --no-daemon --quiet installDist)
  (cd "$DEST/frontend" && npm ci --silent && npm run --silent build >/dev/null)
  echo "built"
fi
echo "score later with: python3 $HERE/score.py --db <swarm home>/swarm.db --seeds $(IFS=,; echo "${applied[*]}")"
