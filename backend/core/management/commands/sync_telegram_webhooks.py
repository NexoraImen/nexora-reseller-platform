"""Re-register Telegram webhooks for all active bots (e.g. after setting TELEGRAM_WEBHOOK_IP)."""

from __future__ import annotations

from django.core.management.base import BaseCommand

from core import services


class Command(BaseCommand):
    help = "Re-register Telegram webhooks for all active bots using NEXORA_DOMAIN and TELEGRAM_WEBHOOK_IP."

    def handle(self, *args, **options):
        results = services.sync_all_telegram_webhooks()
        if not results:
            self.stdout.write("No active Telegram bots configured.")
            return
        failures = 0
        for row in results:
            name = f"@{row['username']}" if row.get("username") else row["bot_id"]
            if row["ok"]:
                ip_note = f" (ip_address={row['ip_address']})" if row.get("ip_address") else ""
                self.stdout.write(self.style.SUCCESS(f"OK: {name}{ip_note}"))
            else:
                failures += 1
                self.stderr.write(self.style.ERROR(f"FAILED: {name}: {row.get('error') or 'unknown'}"))
        if failures:
            raise SystemExit(1)
