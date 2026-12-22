#!/bin/sh
# Copies the read-only mounted CLI login into the throwaway home, then runs the agent command.
set -eu
export HOME=/tmp/home
mkdir -p "$HOME" "$TMPDIR"
if [ -d /run/agent-home ]; then cp -R /run/agent-home/. "$HOME/"; fi
exec "$@"
