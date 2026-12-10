<div align="center">

<img src="docs/assets/hero-banner.png" width="100%" alt="Nexora Reseller Platform" />

<br /><br />

<a href="https://github.com/NexoraImen/nexora-reseller-platform/releases/latest"><img src="https://img.shields.io/github/v/release/NexoraImen/nexora-reseller-platform?style=for-the-badge&amp;label=Release&amp;color=0088FF&amp;labelColor=050914" alt="Latest Release" /></a>
<a href="https://github.com/NexoraImen/nexora-reseller-platform/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/NexoraImen/nexora-reseller-platform/ci.yml?branch=main&amp;style=for-the-badge&amp;label=CI&amp;labelColor=050914" alt="CI Status" /></a>
<img src="https://img.shields.io/badge/Stack-Django%20%2B%20React%20%2B%20PG18-38BDF8?style=for-the-badge&amp;labelColor=050914" alt="Stack" />
<a href="https://t.me/yanexoravpn"><img src="https://img.shields.io/badge/Channel-yanexoravpn-00A8FF?style=for-the-badge&amp;logo=telegram&amp;logoColor=white&amp;labelColor=050914" alt="Telegram Channel" /></a>
<a href="https://t.me/crm_nexoravpn"><img src="https://img.shields.io/badge/Support-crm__nexoravpn-0EA5E9?style=for-the-badge&amp;logo=telegram&amp;logoColor=white&amp;labelColor=050914" alt="Telegram Support" /></a>

<br /><br />

**[🇮🇷 فارسی (Persian)](README.md)** &nbsp;·&nbsp;
**[🚀 Quick Install](#quick-install)** &nbsp;·&nbsp;
**[🛠 Manual Install](#manual-installation)** &nbsp;·&nbsp;
**[✨ Features](#features)** &nbsp;·&nbsp;
**[⚙️ CLI Menu](#management-cli)**

<br /><br />

<img src="docs/assets/dashboard-showcase.png" width="100%" alt="Nexora Reseller Platform Dashboard, Double-Entry Ledger, 15 Permissions, and Telegram Showcase" />

</div>

<br />

## Overview

**Nexora Reseller Platform** is a self-hosted, Persian RTL multi-reseller management platform powered by **Django REST Framework**, **React + TypeScript**, **PostgreSQL 18 (Row-Level Security)**, **Docker Compose**, and **Caddy (automatic HTTPS)**.

Every operator deploys on their own VPS, domain, database, and authorized upstream API credentials — with zero hidden dependency on the original developer's server or secrets.

<br />

## Requirements

- **OS:** Ubuntu 22.04 / 24.04 or Debian 11 / 12 (`amd64` / `arm64`)
- **Resources:** 2 GB+ RAM, 5 GB+ free disk
- **Network:** Public domain pointing to the server (`A` record), TCP ports `80` and `443` free and open
- **Upstream API:** Your authorized seller API token

<br />

## Quick Install

### Option 1 — One-Command Install

```bash
bash <(curl -fsSL https://raw.githubusercontent.com/NexoraImen/nexora-reseller-platform/main/install.sh)
```

### Option 2 — Install via `git clone`

```bash
git clone https://github.com/NexoraImen/nexora-reseller-platform.git /opt/nexora-reseller-platform
cd /opt/nexora-reseller-platform
sudo bash install.sh
```

After installation, open the interactive management menu anytime with:

```bash
sudo nexora-reseller
```

<br />

## Manual Installation

```bash
sudo git clone https://github.com/NexoraImen/nexora-reseller-platform.git /opt/nexora-reseller-platform
cd /opt/nexora-reseller-platform

read -r -s -p "Upstream API token: " API_TOKEN && echo
sudo NEXORA_INSTALLER_API_TOKEN="$API_TOKEN" \
  python3 scripts/write-installer-env.py --initialize panel.yourdomain.tld
unset API_TOKEN

sudo chmod +x deploy/postgres/01-create-roles.sh
sudo docker compose build app web
sudo docker compose up -d db
sudo docker compose run --rm migrate
sudo docker compose up -d app web
sudo docker compose exec -it app python manage.py bootstrap_admin admin

sudo install -d -m 0755 /etc/nexora-reseller
printf '/opt/nexora-reseller-platform\n' | sudo tee /etc/nexora-reseller/project-dir >/dev/null
sudo install -m 0755 scripts/nexora /usr/local/bin/nexora-reseller
sudo nexora-reseller status
```

<br />

## Features

- **15 Independent Reseller Permissions** + customer quotas + full PostgreSQL 18 RLS isolation
- **Immutable Double-Entry Wallet Ledger** with pre-dispatch credit reservations and no overdrafts
- **Controlled Manual Recharges** requiring explicit atomic administrator approval
- **Optional Dedicated Telegram Bots** with Fernet-encrypted token custody and QR generation

<br />

## Architecture

<p align="center">
  <img src="docs/assets/architecture-diagram.png" width="100%" alt="Nexora Reseller Platform Architecture" />
</p>

<br />

## Management CLI

| Command | Action |
|---|---|
| `sudo nexora-reseller` | Interactive management menu |
| `sudo nexora-reseller status` | Container status + verified HTTPS `/health/ready` |
| `sudo nexora-reseller url` | Print panel HTTPS URL |
| `sudo nexora-reseller logs [app\|web\|db]` | View service logs |
| `sudo nexora-reseller restart` | Restart `app` and `web` |
| `sudo nexora-reseller backup` | Create and validate (`pg_restore --list`) restricted DB dump |
| `sudo nexora-reseller restore <file>` | Confirmed restore with automatic pre-restore safety backup |
| `sudo nexora-reseller doctor` | Sanitized diagnostics without exposing secrets |
| `sudo bash scripts/configure-api-token.sh` | Safely rotate upstream API token or base URL |

<br />

## Support

[Telegram Support](https://t.me/crm_nexoravpn) · [Telegram Channel](https://t.me/yanexoravpn) · [GitHub Issues](https://github.com/NexoraImen/nexora-reseller-platform/issues)

<br />

<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&amp;color=0:040710,50:0088FF,100:38BDF8&amp;height=72&amp;section=footer" width="100%" alt="" />

</div>
