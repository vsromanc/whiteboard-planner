#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/../.."

if [[ ! -f .env ]]; then
  echo "Missing .env file. Create one from .env.example first:" >&2
  echo "  cp .env.example .env" >&2
  exit 1
fi

PULL=1
for arg in "$@"; do
  case "$arg" in
    --no-pull) PULL=0 ;;
    *)
      echo "Unknown option: $arg" >&2
      echo "Usage: $0 [--no-pull]" >&2
      exit 1
      ;;
  esac
done

if [[ "$PULL" -eq 1 && -d .git ]]; then
  echo "==> Pulling latest changes..."
  git pull --ff-only
fi

echo "==> Building and starting Skiss + Caddy..."
docker compose -f deploy/hetzner/docker-compose.yml up -d --build --remove-orphans

echo ""
docker compose -f deploy/hetzner/docker-compose.yml ps

DOMAIN="$(grep -E '^SKISS_DOMAIN=' .env | head -n1 | cut -d= -f2- | tr -d '[:space:]' || true)"
DOMAIN="${DOMAIN:-skiss.dev}"
echo ""
echo "Verify HTTPS once DNS has propagated:"
echo "  curl -fsS https://${DOMAIN}/health"
