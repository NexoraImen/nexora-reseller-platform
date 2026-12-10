<div align="center">

<img src="docs/assets/reseller-banner.svg" width="100%" alt="Nexora Reseller Platform" />

<br />

<a href="https://github.com/NexoraImen/nexora-reseller-platform/releases/latest"><img src="https://img.shields.io/github/v/release/NexoraImen/nexora-reseller-platform?style=for-the-badge&amp;label=Release&amp;color=7C6CF0&amp;labelColor=0B1020" alt="Latest Release" /></a>
<a href="https://github.com/NexoraImen/nexora-reseller-platform/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/NexoraImen/nexora-reseller-platform/ci.yml?branch=main&amp;style=for-the-badge&amp;label=CI&amp;labelColor=0B1020" alt="CI Status" /></a>
<img src="https://img.shields.io/badge/Stack-Django%20%2B%20React%20%2B%20PG18-38BDF8?style=for-the-badge&amp;labelColor=0B1020" alt="Tech Stack" />
<a href="https://t.me/yanexoravpn"><img src="https://img.shields.io/badge/Channel-yanexoravpn-229ED9?style=for-the-badge&amp;logo=telegram&amp;logoColor=white&amp;labelColor=0B1020" alt="Telegram Channel" /></a>
<a href="https://t.me/crm_nexoravpn"><img src="https://img.shields.io/badge/Support-crm__nexoravpn-E879A9?style=for-the-badge&amp;logo=telegram&amp;logoColor=white&amp;labelColor=0B1020" alt="Telegram Support" /></a>

<br /><br />

**[🇮🇷 فارسی (Persian)](README.md)** ·
**[🚀 Quick Install](#quick-install)** ·
**[✨ Features](#key-features)** ·
**[⚙️ CLI & Menu](#management-cli)** ·
**[📚 Docs](docs/INSTALLATION.md)**

<br />

<img src="docs/assets/reseller-showcase.svg" width="100%" alt="Nexora Reseller Platform Dashboard, Wallet, Permissions and Telegram Showcase" />

</div>

---

## Overview

**Nexora Reseller Platform** is a self-hosted, Persian RTL multi-reseller management platform built with **Django REST Framework**, **React + TypeScript**, **PostgreSQL 18 (Row-Level Security)**, **Docker Compose**, and **Caddy (automatic HTTPS)**.

Every independent operator can deploy the platform on their own VPS, domain, database, and authorized upstream API credentials — with zero hidden dependency on the original developer's server or secrets.

## Quick Install

On a fresh **Ubuntu (22.04 / 24.04)** or **Debian (11 / 12)** VPS (`amd64` / `arm64`, 2 GB+ RAM, 5 GB+ free disk, public DNS pointing to the server, TCP ports `80` and `443` open):

```bash
curl --proto '=https' --tlsv1.2 -fsSL https://raw.githubusercontent.com/NexoraImen/nexora-reseller-platform/main/install.sh | sudo bash
```

The guided installer asks only for:
1. Your public panel domain (DNS and port checks run automatically)
2. Initial administrator username (default `admin`) and hidden password (12+ chars)
3. Your authorized upstream API token (hidden input, stored server-side in `.env` with mode `0600`)

Docker/Compose, random application/database secrets, migrations, read-only API verification, and Caddy HTTPS certificates are provisioned automatically.

> **Release note:** The latest public release `v0.1.2` still uses `/opt/nexora-panel` and `nexora`. The isolated `/opt/nexora-reseller-platform` layout, `nexora-reseller` CLI, interactive menu, and safe `restore` command are prepared on this branch and will become available via the `main` one-liner once the next release is published. See [docs/LEGACY_INSTALLATIONS.md](docs/LEGACY_INSTALLATIONS.md) if `/opt/nexora-panel` already exists on your server.

## Key Features

- **Administrator Control:** Create/manage resellers with **15 independent permissions**, customer quotas, wholesale pricing, central account inspection, and audit logs.
- **Isolated Reseller Portals:** Persian RTL light/dark mobile-friendly UI backed by PostgreSQL 18 RLS isolation.
- **Double-Entry Financial Ledger:** Immutable postings, no overdrafts, pre-dispatch credit reservations, automatic release on definitive failures, and admin review queue for uncertain upstream outcomes.
- **Controlled Manual Recharges:** Submitting a recharge request never credits a wallet; credits happen atomically only upon explicit administrator approval.
- **Optional Telegram Bots:** Fernet-encrypted server-side bot token custody, QR generation, and secret-verified HTTPS webhooks.

## Architecture

<p align="center">
  <img src="docs/assets/architecture-flow.svg" width="100%" alt="Docker Compose, Caddy Auto-HTTPS, Django DRF, React and Private PostgreSQL 18 RLS Architecture" />
</p>

## Management CLI

Run `sudo nexora-reseller` in SSH to open the interactive Persian menu, or call commands directly:

| Command | Purpose |
|---|---|
| `sudo nexora-reseller` | Open the interactive management menu (or print help non-interactively) |
| `sudo nexora-reseller status` | Container status + verified HTTPS `/health/ready` check |
| `sudo nexora-reseller url` | Print configured panel HTTPS URL |
| `sudo nexora-reseller logs [app\|web\|db]` | View recent container logs |
| `sudo nexora-reseller restart` | Restart `app` and `web` services |
| `sudo nexora-reseller backup` | Create and validate (`pg_restore --list`) a restricted PostgreSQL dump |
| `sudo nexora-reseller restore <file>` | Validated DB restore with explicit confirmation + automatic pre-restore safety backup |
| `sudo nexora-reseller doctor` | Sanitized read-only diagnostics (never prints `.env` or secrets) |
| `sudo bash scripts/configure-api-token.sh` | Safely rotate upstream API token or base URL without touching other secrets |

## Security & Support

- Keep an encrypted off-server backup of both your PostgreSQL dumps and `/opt/nexora-reseller-platform/.env`.
- Never share `.env`, API tokens, private keys, or raw database dumps in issues or support chats.
- Support: [Telegram Support](https://t.me/crm_nexoravpn) · [Telegram Channel](https://t.me/yanexoravpn) · [GitHub Issues](https://github.com/NexoraImen/nexora-reseller-platform/issues)

<div align="center">

<img src="https://capsule-render.vercel.app/api?type=waving&amp;color=0:38BDF8,50:7C6CF0,100:070A14&amp;height=72&amp;section=footer" width="100%" alt="" />

</div>
