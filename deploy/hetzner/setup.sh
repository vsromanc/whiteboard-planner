#!/usr/bin/env bash
set -euo pipefail

if [[ "${EUID}" -ne 0 ]]; then
  echo "Please run as root (e.g. sudo ./deploy/hetzner/setup.sh)" >&2
  exit 1
fi

export DEBIAN_FRONTEND=noninteractive

echo "==> Installing base packages and UFW..."
apt-get update
apt-get install -y ca-certificates curl gnupg ufw git unattended-upgrades

if ! command -v docker >/dev/null 2>&1; then
  echo "==> Installing Docker Engine & Compose plugin..."
  . /etc/os-release
  install -m 0755 -d /etc/apt/keyrings
  curl -fsSL "https://download.docker.com/linux/${ID}/gpg" | gpg --dearmor -o /etc/apt/keyrings/docker.gpg
  chmod a+r /etc/apt/keyrings/docker.gpg
  echo \
    "deb [arch=$(dpkg --print-architecture) signed-by=/etc/apt/keyrings/docker.gpg] https://download.docker.com/linux/${ID} ${VERSION_CODENAME} stable" \
    > /etc/apt/sources.list.d/docker.list
  apt-get update
  apt-get install -y docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin
fi

systemctl enable --now docker

echo "==> Configuring UFW firewall (22/tcp, 80/tcp, 443/tcp, 443/udp)..."
ufw default deny incoming
ufw default allow outgoing
ufw allow 22/tcp
ufw allow 80/tcp
ufw allow 443/tcp
ufw allow 443/udp
ufw --force enable

mkdir -p /opt/skiss

echo ""
echo "Bootstrap complete."
echo "Next steps:"
echo "  1. git clone https://github.com/vsromanc/whiteboard-planner.git /opt/skiss"
echo "  2. cd /opt/skiss && cp .env.example .env && nano .env"
echo "  3. ./deploy/hetzner/deploy.sh"
