"""Regression tests for operational scripts, Caddy entrypoint, Docker Compose, and CI gates."""

from __future__ import annotations

from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def test_caddy_entrypoint_adds_newlines_after_global_email_block():
    text = (ROOT / "deploy" / "caddy-entrypoint.sh").read_text(encoding="utf-8")
    assert "printf '%s\\n\\n' \"$global_block\"" in text
    assert "printf '%s' \"$global_block\"" not in text


def test_install_sh_supports_piped_tty_prompts_and_cleans_up_before_exec():
    text = (ROOT / "install.sh").read_text(encoding="utf-8")
    assert "[[ -r /dev/tty ]] && (: </dev/tty) 2>/dev/null" in text
    assert "[[ -t 0 ]] && (: </dev/tty) 2>/dev/null" not in text
    cleanup_idx = text.rfind("cleanup\ntrap - EXIT")
    exec_idx = text.rfind('exec bash "$install_dir/scripts/install-server.sh"')
    assert cleanup_idx != -1 and exec_idx != -1 and cleanup_idx < exec_idx


def test_nexora_cli_has_clean_update_rollback_and_schema_reset_restore():
    text = (ROOT / "scripts" / "nexora").read_text(encoding="utf-8")
    assert "DROP SCHEMA IF EXISTS public CASCADE; CREATE SCHEMA public AUTHORIZATION nexora_owner" in text
    assert "automatically recovering pre-restore safety backup" in text
    assert "App has been kept STOPPED to protect data" in text
    assert "restore_prev_release_files()" in text
    assert "mktemp -d -p /opt nexora-update.XXXXXX" in text
    # Binary install must happen AFTER compose build & migrate succeed
    mig_idx = text.index("if ! compose run --rm migrate; then")
    bin_idx = text.index(
        'install -m 0755 "$project_root/scripts/nexora" /usr/local/bin/nexora-reseller', mig_idx
    )
    assert bin_idx > mig_idx


def test_compose_forwards_security_and_timeout_env_and_grace_period():
    text = (ROOT / "compose.yaml").read_text(encoding="utf-8")
    assert "stop_grace_period: 25s" in text
    for var in (
        "CONNECTIX_TIMEOUT_SECONDS",
        "TELEGRAM_API_BASE_URL",
        "TELEGRAM_PROXY_URL",
        "TELEGRAM_TIMEOUT_SECONDS",
        "TELEGRAM_WEBHOOK_IP",
        "NEXORA_TRUSTED_PROXIES",
        "NEXORA_TRUST_CF_HEADER",
        "NEXORA_CF_IP_RANGES",
        "NEXORA_BOT_ENCRYPTION_KEYS",
    ):
        assert var in text


def test_ci_includes_pip_audit_deploy_check_and_deploy_shell_syntax():
    text = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert "sh -n deploy/caddy-entrypoint.sh deploy/postgres/01-create-roles.sh" in text
    assert "pytest -p no:django -q scripts/tests" in text
    assert "pip_audit --local" in text
    assert "config.production_settings" in text
    assert "check --deploy" in text


def test_dockerfile_gunicorn_forwarded_allow_ips_compatible_with_gunicorn_23():
    text = (ROOT / "Dockerfile").read_text(encoding="utf-8")
    assert "--forwarded-allow-ips=*" in text
    assert "--forwarded-allow-ips=127.0.0.1,10.0.0.0/8" not in text


def test_dockerfile_and_updater_preserve_nonroot_readable_permissions():
    dockerfile = (ROOT / "Dockerfile").read_text(encoding="utf-8")
    chmod_idx = dockerfile.index("RUN chmod -R a+rX /app")
    user_idx = dockerfile.index("USER 10001:10001")
    assert chmod_idx < user_idx
    assert "RUN chmod -R a+rX /srv" in dockerfile
    cli = (ROOT / "scripts" / "nexora").read_text(encoding="utf-8")
    assert "(umask 022 && tar --no-same-owner --no-same-permissions -xzf" in cli


def test_iran_relay_agent_script_and_cli_integration():
    agent = (ROOT / "scripts" / "iran-relay.sh").read_text(encoding="utf-8")
    assert "# Managed by Nexora Iran Relay Agent" in agent
    assert "bind *:80" in agent and "bind *:443" in agent
    assert "haproxy -c -f" in agent
    assert "--status" in agent and "--uninstall" in agent and "--stop-conflicts" in agent
    cli = (ROOT / "scripts" / "nexora").read_text(encoding="utf-8")
    assert "relay)" in cli
    assert "TELEGRAM_WEBHOOK_IP=" in cli
    assert "sync_telegram_webhooks" in cli
    assert "scripts/iran-relay.sh" in cli
    ci = (ROOT / ".github" / "workflows" / "ci.yml").read_text(encoding="utf-8")
    assert "scripts/iran-relay.sh" in ci
