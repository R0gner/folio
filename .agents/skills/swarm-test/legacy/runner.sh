#!/usr/bin/env bash
# Keeps N workers busy until every task is done. Run with nohup/setsid.
# (no set -u: empty assoc arrays)
SW=${SWARM_HOME:?set SWARM_HOME}; N=${N:-5}; cd $SW
echo $$ > runner.pid
declare -A PIDS=()
quick=0; idle=0; i=0
while true; do
  [ -f $SW/STOP ] && { echo "$(date -Is) STOP file, waiting for workers" >> runner.log; wait; break; }
  for w in "${!PIDS[@]}"; do
    if ! kill -0 "${PIDS[$w]}" 2>/dev/null; then
      wait "${PIDS[$w]}"; rc=$?; unset "PIDS[$w]"
      if [ $rc -eq 20 ]; then quick=$((quick+1)); else [ $rc -ne 10 ] && quick=0; fi
    fi
  done
  if [ $quick -ge 3 ]; then
    echo "$(date -Is) 3 quick failures in a row, backing off 20 min" >> runner.log; sleep 1200; quick=0
  fi
  pending=$(sqlite3 tasks.db "SELECT COUNT(*) FROM tasks WHERE status='pending' AND attempts<2")
  claimed=$(sqlite3 tasks.db "SELECT COUNT(*) FROM tasks WHERE status='claimed'")
  if [ ${#PIDS[@]} -eq 0 ] && [ "$pending" -eq 0 ] && [ "$claimed" -eq 0 ]; then
    echo "$(date -Is) all tasks finished" >> runner.log; break
  fi
  if [ ${#PIDS[@]} -lt $N ] && [ "$pending" -gt 0 ]; then
    i=$((i+1)); w="w$i"
    ./worker.sh "$w" & PIDS[$w]=$!
    sleep 20; continue   # stagger starts
  fi
  sleep 30
done
rm -f runner.pid
