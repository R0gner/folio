# Tester image of the Folio swarm (SKILL.md section 1). Holds only public tools: the agent CLI, its login and the
# checkout are mounted read-only by run-tester.sh, so nothing private ends up in the image.
FROM node:22-trixie-slim

RUN apt-get update \
 && apt-get install -y --no-install-recommends \
      ca-certificates chromium curl fonts-liberation fonts-noto-color-emoji git iproute2 iptables jq \
      openjdk-21-jre-headless procps python3 ripgrep unzip \
 && rm -rf /var/lib/apt/lists/* \
 && ln -s "$(dirname "$(dirname "$(readlink -f /usr/bin/java)")")" /opt/java

ENV JAVA_HOME=/opt/java CHROME_BIN=/usr/bin/chromium LANG=C.UTF-8

COPY firewall.sh /usr/local/bin/swarm-firewall
COPY entrypoint.sh /usr/local/bin/swarm-entrypoint
RUN chmod 755 /usr/local/bin/swarm-firewall /usr/local/bin/swarm-entrypoint
