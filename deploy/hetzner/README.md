# Hosting Skiss on Hetzner Cloud

This setup runs **Skiss** (`skiss:8080`) behind **Caddy** (`caddy:2-alpine`) with automatic Let's Encrypt HTTPS, WebSocket proxying, unbuffered audio streaming (`flush_interval -1`), and rate-limit IP forwarding (`X-Real-IP`).

## 1. Create a Hetzner Cloud VPS

1. In the [Hetzner Cloud Console](https://console.hetzner.cloud/), create a new project and server:
   - **Image:** Ubuntu 24.04 (or Debian 12)
   - **Type:** **CAX11** (ARM, 2 vCPU / 4 GB) or **CX22** (x86, 2 vCPU / 4 GB) — either easily handles many concurrent sessions
   - **Networking:** Public IPv4 + IPv6
   - **SSH Key:** Add your local SSH public key
2. Note the server's **IPv4** and **IPv6** addresses.

*(Optional)* If you also use a **Hetzner Cloud Firewall**, allow inbound:
- TCP `22` (SSH)
- TCP `80` (HTTP — Let's Encrypt + HTTP→HTTPS redirect)
- TCP `443` & UDP `443` (HTTPS & HTTP/3)

## 2. Point DNS for `skiss.dev`

At your DNS provider, create:
- `A` record: `skiss.dev` → `<server IPv4>`
- `AAAA` record: `skiss.dev` → `<server IPv6>`
- *(Optional)* `CNAME` record: `www.skiss.dev` → `skiss.dev` (Caddy redirects `www` to the apex domain)

Wait until `dig +short A skiss.dev` returns your server's IPv4 before starting Caddy so Let's Encrypt can issue the certificate immediately.

## 3. Bootstrap the server

SSH into your server as `root` and run the bootstrap script (installs Docker Engine, Compose, unattended upgrades, and UFW firewall):

```sh
ssh root@<server-ip>
curl -fsSL https://raw.githubusercontent.com/vsromanc/whiteboard-planner/main/deploy/hetzner/setup.sh | bash
```

Or if you cloned the repository first:

```sh
git clone https://github.com/vsromanc/whiteboard-planner.git /opt/skiss
cd /opt/skiss
sudo ./deploy/hetzner/setup.sh
```

## 4. Configure `.env` and start Skiss

```sh
git clone https://github.com/vsromanc/whiteboard-planner.git /opt/skiss
cd /opt/skiss
cp .env.example .env
nano .env
```

Set at minimum:
- `SKISS_DOMAIN=skiss.dev` (or your domain)
- At least one voice key if you want hosted voice enabled (e.g. `OPENAI_API_KEY=sk-...`, `DEEPGRAM_API_KEY=...`, `ELEVENLABS_API_KEY=...`). Leave blank to use the browser's free built-in voice.

Then build and start the stack:

```sh
./deploy/hetzner/deploy.sh
```

## 5. Verify & maintain

- **Check health & TLS:**
  ```sh
  curl -fsS https://skiss.dev/health
  ```
- **Follow logs:**
  ```sh
  docker compose -f deploy/hetzner/docker-compose.yml logs -f
  ```
- **Update to the latest version:**
  ```sh
  cd /opt/skiss && ./deploy/hetzner/deploy.sh
  ```
- **Restart without pulling:**
  ```sh
  ./deploy/hetzner/deploy.sh --no-pull
  ```
