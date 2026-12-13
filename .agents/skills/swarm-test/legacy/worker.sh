#!/usr/bin/env bash
# One worker: claim one task, run a headless Claude agent on it, release if unfinished.
set -u
W="$1"; SW=${SWARM_HOME:?set SWARM_HOME}
cd "$SW"
CLAIM=$(python3 swarm.py claim --worker "$W") || exit 3
TASK_ID=$(echo "$CLAIM" | jq -r '.task.id // empty')
[ -z "$TASK_ID" ] && exit 10   # nothing claimable
KIND=$(echo "$CLAIM" | jq -r .task.kind); MODEL=$(echo "$CLAIM" | jq -r .task.model)
WORKDIR=$SW/runs/$TASK_ID; mkdir -p "$WORKDIR"
PROMPT=$(SWARM_HOME="$SW" python3 - "$CLAIM" <<'PY'
import json,os,sys
t=json.loads(sys.argv[1])["task"]
tpl=open(os.environ["SWARM_HOME"]+"/"+("PLAN_PROMPT.md" if t["kind"] in("plan","review") else "TEST_PROMPT.md")).read()
if t["kind"]=="review": tpl=open(os.environ["SWARM_HOME"]+"/REVIEW_PROMPT.md").read()
print(tpl.replace("{feature}",t["feature"]).replace("{focus}",t["spec"]).replace("{title}",t["title"]).replace("{spec}",t["spec"]).replace("{{","{").replace("}}","}"))
PY
)
PROMPT="${PROMPT//\$TASK_ID/$TASK_ID}"; PROMPT="${PROMPT//\$WORKDIR/$WORKDIR}"
echo "$(date -Is) $W start $TASK_ID ($KIND, $MODEL)" >> $SW/runner.log
export TASK_ID WORKDIR SWARM="python3 $SW/swarm.py" SWARM_WORKER="$W" JAVA_OPTS="-Xmx1g"
cd "$WORKDIR"
START=$(date +%s)
timeout 85m claude -p "$PROMPT" --model "$MODEL" \
  --permission-mode bypassPermissions \
  --disallowedTools "Bash(docker:*)" "Bash(sudo:*)" "Bash(git push:*)" "Bash(git commit:*)" "Bash(gh pr:*)" \
     "Bash(gh issue create:*)" "Bash(gh issue close:*)" "Bash(gh issue edit:*)" "Bash(gh issue delete:*)" "Bash(gh api:*)" \
     "Edit($FOLIO_SRC/**)" "Write($FOLIO_SRC/**)" "Edit($LIVE_DEPLOY_DIR/**)" "Write($LIVE_DEPLOY_DIR/**)" \
     "Read($LIVE_DEPLOY_DIR/**)" "Edit($SWARM_HOME/src/**)" "Write($SWARM_HOME/src/**)" \
     "Edit($SWARM_HOME/*.py)" "Write($SWARM_HOME/*.py)" \
  --output-format stream-json --verbose > "$WORKDIR/transcript.jsonl" 2> "$WORKDIR/stderr.log"
RC=$?
DUR=$(( $(date +%s) - START ))
cd "$SW"
# kill leftover instances of this task (exact pids from its state files only)
for st in /tmp/folio-verify-$TASK_ID*/state.json; do [ -f "$st" ] && node src/.agents/skills/verify-folio/scripts/control-folio.mjs cleanup --state "$st" >/dev/null 2>&1; done
python3 swarm.py release "$TASK_ID" --reason "exit $RC after ${DUR}s" >/dev/null
echo "$(date -Is) $W end $TASK_ID rc=$RC dur=${DUR}s status=$(python3 swarm.py get $TASK_ID | jq -r .status)" >> $SW/runner.log
if [ $RC -ne 0 ] && [ $DUR -lt 180 ]; then exit 20; fi   # quick failure (rate limit?)
exit 0
