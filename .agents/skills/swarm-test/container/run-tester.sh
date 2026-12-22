#!/usr/bin/env bash
# Runs one swarm tester in a container that reaches the public web but neither the Docker host nor its networks.
# Use it as the prefix of the tester role's command (SKILL.md section 1):
#   command = "/path/to/run-tester.sh opencode run --standalone --archived --auto --format json -m {model}"
# The prompt comes on stdin, the runner's environment (SWARM*, FOLIO_CHECKOUT) from the caller.
#
#   SWARM_IMAGE       image built from this folder             (default folio-swarm-tester)
#   SWARM_NETWORK     bridge network made for the swarm        (default folio-swarm)
#   SWARM_AGENT_BIN   agent CLI binary on the host, mounted at /usr/local/bin/<name>, read-only
#   SWARM_AGENT_HOME  folder with the CLI's login/config only, laid out like $HOME, read-only
#   SWARM_DENY        extra addresses to block, e.g. the public IP of the host's own network
#   SWARM_DNS         public resolvers                         (default 1.1.1.1,9.9.9.9)
set -euo pipefail
: "${SWARM_HOME:?}" "${SWARM_WORKDIR:?}" "${SWARM_TASK_ID:?}" "${FOLIO_CHECKOUT:?}"
image=${SWARM_IMAGE:-folio-swarm-tester}
network=${SWARM_NETWORK:-folio-swarm}
dns=${SWARM_DNS:-1.1.1.1,9.9.9.9}
if [ "$(id -u)" = 0 ]; then echo "run-tester: run the swarm as a normal user, not root" >&2; exit 2; fi
case $network in host|bridge|default|none|container:*) echo "run-tester: SWARM_NETWORK must be a network of its own" >&2; exit 2;; esac

name="swarm-$(printf '%s' "$SWARM_TASK_ID" | tr -c 'a-zA-Z0-9_.-' '-')-$(basename "$SWARM_WORKDIR")-$$"
cleanup() { docker rm -f "$name" "$name-net" >/dev/null 2>&1 || true; }
trap cleanup EXIT
trap 'exit 143' TERM INT HUP

dns_args=(); for d in ${dns//,/ }; do dns_args+=(--dns "$d"); done
docker run -d --rm --init --name "$name-net" --network "$network" "${dns_args[@]}" \
  --cap-drop ALL --cap-add NET_ADMIN --cap-add NET_RAW --security-opt no-new-privileges \
  --sysctl net.ipv6.conf.all.disable_ipv6=1 --memory 64m --pids-limit 32 \
  -e SWARM_DNS="$dns" -e SWARM_DENY="${SWARM_DENY:-}" "$image" swarm-firewall >/dev/null
for _ in $(seq "${SWARM_FIREWALL_TRIES:-100}"); do
  docker exec "$name-net" test -e /run/swarm-firewall-ready 2>/dev/null && ready=1 && break
  sleep 0.1
done
[ "${ready:-}" = 1 ] || { echo "run-tester: firewall did not come up, not starting the tester" >&2; exit 2; }

# Agents work with the runner's absolute paths. The swarm home is writable only for the queue database and the
# task's own work dir. TMPDIR is the container's own /tmp: the runner must never act on PIDs written inside another PID
# namespace, and Chrome's socket needs a short path.
mounts=(-v "$SWARM_HOME:$SWARM_HOME")
for p in swarm.py swarm.config.toml swarm.config.json prompts runs consolidate regression-issues.md runner.log runner.out; do
  if [ -e "$SWARM_HOME/$p" ]; then mounts+=(-v "$SWARM_HOME/$p:$SWARM_HOME/$p:ro"); fi
done
mounts+=(-v "$SWARM_WORKDIR:$SWARM_WORKDIR" -v "$FOLIO_CHECKOUT:$FOLIO_CHECKOUT:ro")
if [ -n "${SWARM_AGENT_BIN:-}" ]; then mounts+=(-v "$(readlink -f "$SWARM_AGENT_BIN"):/usr/local/bin/$(basename "$SWARM_AGENT_BIN"):ro"); fi
if [ -n "${SWARM_AGENT_HOME:-}" ]; then mounts+=(-v "$SWARM_AGENT_HOME:/run/agent-home:ro"); fi

envs=(-e TMPDIR=/tmp -e JAVA_OPTS)
while IFS= read -r v; do envs+=(-e "$v"); done < <(compgen -e | grep -E '^(SWARM|SWARM_(HOME|TASK_ID|CLAIM|ROLE|FEATURE|WORKDIR)|FOLIO_CHECKOUT)$')

docker run -i --rm --init --name "$name" --network "container:$name-net" --user "$(id -u):$(id -g)" \
  --cap-drop ALL --security-opt no-new-privileges --cpus "${SWARM_CPUS:-1.5}" --memory "${SWARM_MEMORY:-2500m}" \
  --pids-limit 512 "${mounts[@]}" "${envs[@]}" -w "$SWARM_WORKDIR" "$image" swarm-entrypoint "$@" <&0 &
wait $!
