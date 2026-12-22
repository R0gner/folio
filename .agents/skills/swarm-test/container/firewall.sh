#!/bin/sh
# Runs as root in the network holder container (the only one with NET_ADMIN). Testers join this network namespace
# without any capability, so they cannot change the rules. Allowed: own loopback, public web (80/443). Denied:
# every private, link-local, CGNAT/VPN and multicast range (= the Docker host, its LAN and other containers), plus
# SWARM_DENY (comma separated, e.g. the public address of the host's network).
set -eu
iptables -P INPUT DROP
iptables -P FORWARD DROP
iptables -P OUTPUT DROP
iptables -A INPUT -i lo -j ACCEPT
iptables -A INPUT -m conntrack --ctstate ESTABLISHED,RELATED -j ACCEPT
iptables -A OUTPUT -o lo -j ACCEPT
for net in 0.0.0.0/8 10.0.0.0/8 100.64.0.0/10 127.0.0.0/8 169.254.0.0/16 172.16.0.0/12 192.168.0.0/16 198.18.0.0/15 \
           224.0.0.0/3 $(echo "${SWARM_DENY:-}" | tr ',' ' '); do
  iptables -A OUTPUT -d "$net" -j REJECT
done
iptables -A OUTPUT -p tcp -m multiport --dports 80,443 -j ACCEPT
# Docker's embedded resolver answers on loopback and forwards from this namespace to the --dns servers.
for dns in $(echo "${SWARM_DNS:-}" | tr ',' ' '); do
  iptables -A OUTPUT -d "$dns" -p udp --dport 53 -j ACCEPT
  iptables -A OUTPUT -d "$dns" -p tcp --dport 53 -j ACCEPT
done
iptables -A OUTPUT -j REJECT
if [ -e /proc/net/if_inet6 ]; then
  ip6tables -P INPUT DROP
  ip6tables -P FORWARD DROP
  ip6tables -P OUTPUT DROP
  ip6tables -A INPUT -i lo -j ACCEPT
  ip6tables -A OUTPUT -o lo -j ACCEPT
fi
touch /run/swarm-firewall-ready
exec sleep infinity
