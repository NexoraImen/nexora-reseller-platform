"""Customer installer regressions using temporary projects and inert commands."""

from __future__ import annotations

import ast
import os
import re
import shutil
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]


def _bash() -> str:
    if os.name == "nt":
        executable = Path("C:/Program Files/Git/bin/bash.exe")
        if not executable.is_file():
            pytest.skip("Git Bash is unavailable; never use the Windows WSL launcher implicitly")
        return str(executable)
    executable = shutil.which("bash")
    if not executable:
        pytest.skip("Bash is unavailable")
    return executable


def _write(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(content, encoding="utf-8", newline="\n")
    path.chmod(0o755)


@pytest.fixture
def project(tmp_path: Path) -> Path:
    destination = tmp_path / "reseller project"
    (destination / "scripts").mkdir(parents=True)
    shutil.copy2(ROOT / "scripts/nexora", destination / "scripts/nexora")
    shutil.copy2(ROOT / "scripts/write-installer-env.py", destination / "scripts/write-installer-env.py")
    shutil.copy2(ROOT / "scripts/diagnose-https.py", destination / "scripts/diagnose-https.py")
    if (ROOT / "scripts/lib").exists():
        shutil.copytree(ROOT / "scripts/lib", destination / "scripts/lib")
    shutil.copy2(ROOT / "compose.yaml", destination / "compose.yaml")
    _write(destination / "backend/manage.py", "# test fixture for positive application identity\n")
    _write(destination / "VERSION", "9.8.7-test\n")
    _write(
        destination / ".env",
        "NEXORA_DOMAIN=panel.example.org\nNEXORA_DB_NAME=nexora\n"
        "DJANGO_SECRET_KEY=do-not-print-this-fixture-secret\n",
    )
    return destination


@pytest.fixture
def mocked_commands(tmp_path: Path) -> tuple[Path, Path]:
    directory = tmp_path / "commands"
    log = tmp_path / "docker-arguments.log"
    _write(
        directory / "docker",
        "#!/usr/bin/env bash\nset -eu\n"
        'printf "%s\\n" "$*" >> "$MOCK_DOCKER_LOG"\n'
        '[[ "${MOCK_DOCKER_EXIT:-0}" == 0 ]] || exit "$MOCK_DOCKER_EXIT"\n'
        'if [[ "$*" == *pg_dump* ]]; then printf "%s\\n" "${MOCK_DUMP_CONTENT:-mock-custom-dump}"; fi\n'
        'if [[ "$*" == *pg_restore* ]]; then cat >/dev/null; exit "${MOCK_RESTORE_EXIT:-0}"; fi\n'
        "exit 0\n",
    )
    _write(
        directory / "curl",
        "#!/usr/bin/env bash\n"
        'if [[ -n "$MOCK_CURL_EXIT" ]]; then exit "$MOCK_CURL_EXIT"; fi\n'
        'body=\'{"status":"ok"}\'\n'
        'if [[ -n "$MOCK_CURL_BODY" ]]; then body="$MOCK_CURL_BODY"; fi\n'
        'printf "%s\\n" "$body"\n',
    )
    python_executable = sys.executable.replace("\\", "/")
    _write(directory / "python3", f'#!/usr/bin/env bash\nexec "{python_executable}" "$@"\n')
    _write(directory / "date", '#!/usr/bin/env bash\nprintf "20261203T120000Z\\n"\n')
    # Git Bash cannot reliably chmod NTFS temp paths; keep permission operations
    # inert while still exercising the shell's backup lifecycle and collisions.
    _write(directory / "install", '#!/usr/bin/env bash\nmkdir -p -- "${@: -1}"\n')
    _write(directory / "chmod", "#!/usr/bin/env bash\nexit 0\n")
    return directory, log


def _cli(
    project: Path,
    commands: tuple[Path, Path],
    *args: str,
    environment: dict[str, str] | None = None,
    legacy_home: bool = False,
) -> subprocess.CompletedProcess[str]:
    directory, log = commands
    env = os.environ.copy()
    for key in ("NEXORA_HOME", "NEXORA_RESELLER_HOME", "NEXORA_BACKUP_DIR"):
        env.pop(key, None)
    env.update(
        PATH=str(directory) + os.pathsep + env.get("PATH", ""),
        MOCK_DOCKER_LOG=log.as_posix(),
        NO_COLOR="1",
        TERM="dumb",
        PYTHONIOENCODING="utf-8",
        NEXORA_TEST_BIN=(
            f"/{directory.drive[0].lower()}{directory.as_posix()[2:]}"
            if os.name == "nt"
            else directory.as_posix()
        ),
    )
    if legacy_home:
        env["NEXORA_HOME"] = project.as_posix()
    if environment:
        env.update(environment)
    return subprocess.run(
        [
            _bash(),
            "--noprofile",
            "--norc",
            "-c",
            'export PATH="$NEXORA_TEST_BIN:$PATH"; exec bash "$@"',
            "fixture-cli",
            (project / "scripts/nexora").as_posix(),
            *args,
        ],
        cwd=project.parent,
        env=env,
        shell=False,
        check=False,
        text=True,
        encoding="utf-8",
        capture_output=True,
        timeout=20,
    )


def test_bootstrap_has_dedicated_directory_and_non_destructive_legacy_detection():
    bootstrap = (ROOT / "install.sh").read_text(encoding="utf-8")
    installer = (ROOT / "scripts/install-server.sh").read_text(encoding="utf-8")
    assert re.search(r'install_dir=["\']?/opt/nexora-reseller-platform["\']?', bootstrap)
    assert "/opt/nexora-panel" in bootstrap, "An existing legacy install needs explicit detection"
    assert "nexora-reseller-platform-v2" in bootstrap
    assert not re.search(r"(?:mv|rm)\s+[^\n]*\$\{?legacy", bootstrap)
    assert "/usr/local/bin/nexora-reseller" in installer
    assert not re.search(r"install\s+[^\n]*/usr/local/bin/nexora(?:[\s;]|$)", installer)


def test_cli_finds_its_own_fingerprinted_project(project, mocked_commands):
    result = _cli(project, mocked_commands, "version")
    assert result.returncode == 0, result.stderr
    assert "9.8.7-test" in result.stdout


def test_cli_project_dir_is_explicit_and_compose_is_scoped(project, mocked_commands):
    result = _cli(project, mocked_commands, "--project-dir", project.as_posix(), "status")
    assert result.returncode == 0, result.stderr
    commands = mocked_commands[1].read_text(encoding="utf-8")
    assert "--project-directory " + project.as_posix() in commands
    assert "--env-file " + (project / ".env").as_posix() in commands
    assert "-f " + (project / "compose.yaml").as_posix() in commands
    assert "do-not-print-this-fixture-secret" not in result.stdout + result.stderr


def test_cli_accepts_namespaced_home_without_sourcing_env(project, mocked_commands):
    marker = project / "env-was-executed"
    with (project / ".env").open("a", encoding="utf-8") as stream:
        stream.write(f"UNTRUSTED_ENV=$(printf executed > '{marker.as_posix()}')\n")
    result = _cli(
        project,
        mocked_commands,
        "url",
        environment={"NEXORA_RESELLER_HOME": project.as_posix()},
    )
    assert result.returncode == 0, result.stderr
    assert "https://panel.example.org/" in result.stdout
    assert not marker.exists(), "The .env file must be parsed as data, never executed"
    assert "do-not-print-this-fixture-secret" not in result.stdout + result.stderr


def test_cli_rejects_another_product_even_with_env_and_compose(project, mocked_commands):
    (project / "backend/manage.py").unlink()
    result = _cli(
        project,
        mocked_commands,
        "version",
        environment={"NEXORA_RESELLER_HOME": project.as_posix()},
        legacy_home=True,
    )
    assert result.returncode != 0
    assert "9.8.7-test" not in result.stdout
    assert not mocked_commands[1].exists(), "Reject a foreign project before invoking Docker"


def test_cli_help_needs_no_install_and_has_clean_english_output(project, mocked_commands):
    (project / ".env").unlink()
    result = _cli(project, mocked_commands, "--help")
    assert result.returncode == 0, result.stderr
    assert "Nexora Reseller Platform" in result.stdout
    assert "nexora-reseller" in result.stdout
    assert "token" in result.stdout
    assert "update" in result.stdout
    assert "restore" in result.stdout
    assert "\x1b[" not in result.stdout + result.stderr
    assert not mocked_commands[1].exists()


@pytest.mark.parametrize("args", [("--unknown",), ("--project-dir",), ("status", "unexpected")])
def test_cli_usage_errors_exit_two(project, mocked_commands, args):
    (project / ".env").unlink()
    result = _cli(project, mocked_commands, *args, legacy_home=True)
    assert result.returncode == 2, result.stdout + result.stderr


@pytest.mark.parametrize("command", ["doctor", "check"])
@pytest.mark.parametrize(
    "failure",
    [
        {"MOCK_DOCKER_EXIT": "7"},
        {"MOCK_CURL_EXIT": "22"},
        {"MOCK_CURL_BODY": '{"status":"unavailable"}'},
    ],
)
def test_diagnostics_exit_nonzero_when_a_required_check_fails(project, mocked_commands, command, failure):
    result = _cli(project, mocked_commands, command, environment=failure, legacy_home=True)
    assert result.returncode != 0, result.stdout + result.stderr
    assert "do-not-print-this-fixture-secret" not in result.stdout + result.stderr


def test_backup_never_overwrites_a_previous_dump(project, mocked_commands, tmp_path):
    backup_dir = tmp_path / "backup"
    first = _cli(
        project,
        mocked_commands,
        "backup",
        environment={"NEXORA_BACKUP_DIR": backup_dir.as_posix()},
        legacy_home=True,
    )
    assert first.returncode == 0, first.stdout + first.stderr
    previous = list(backup_dir.glob("*.dump"))
    assert len(previous) == 1
    existing = previous[0]
    original = existing.read_bytes()
    result = _cli(
        project,
        mocked_commands,
        "backup",
        environment={
            "NEXORA_BACKUP_DIR": backup_dir.as_posix(),
            "MOCK_DUMP_CONTENT": "different-second-dump",
        },
        legacy_home=True,
    )
    assert existing.read_bytes() == original, result.stdout + result.stderr
    assert not list(backup_dir.glob("*.tmp"))


def test_backup_success_runs_dump_and_archive_validation(project, mocked_commands, tmp_path):
    backup_dir = tmp_path / "successful-backup"
    result = _cli(
        project,
        mocked_commands,
        "backup",
        environment={"NEXORA_BACKUP_DIR": backup_dir.as_posix()},
        legacy_home=True,
    )
    assert result.returncode == 0, result.stdout + result.stderr
    dumps = list(backup_dir.glob("*.dump"))
    assert len(dumps) == 1
    assert dumps[0].read_bytes() == b"mock-custom-dump\n"
    commands = mocked_commands[1].read_text(encoding="utf-8")
    assert "pg_dump" in commands and "pg_restore --list" in commands
    assert not list(backup_dir.glob("*.tmp"))


def test_backup_failure_removes_partial_file(project, mocked_commands, tmp_path):
    backup_dir = tmp_path / "failed-backup"
    result = _cli(
        project,
        mocked_commands,
        "backup",
        environment={"NEXORA_BACKUP_DIR": backup_dir.as_posix(), "MOCK_RESTORE_EXIT": "9"},
        legacy_home=True,
    )
    assert result.returncode != 0, result.stdout + result.stderr
    assert not list(backup_dir.glob("*.tmp"))
    assert not list(backup_dir.glob("*.dump"))
    assert "pg_restore --list" in mocked_commands[1].read_text(encoding="utf-8")


@pytest.mark.parametrize(
    "filename", ["check-installer-domain.py", "write-installer-env.py", "diagnose-https.py"]
)
def test_host_python_helpers_parse_with_ubuntu_2404_python_312_grammar(filename):
    path = ROOT / "scripts" / filename
    ast.parse(path.read_text(encoding="utf-8"), filename=str(path), feature_version=(3, 12))


@pytest.mark.parametrize(
    "domain",
    ["https://panel.example.org", "panel.example.org/path", "panel.example.org:443", "bad_domain.org"],
)
def test_environment_helper_rejects_invalid_domain_without_writing_env(tmp_path, domain):
    env = os.environ.copy()
    env["NEXORA_INSTALLER_API_TOKEN"] = "fixture-token-never-print"
    result = subprocess.run(
        [sys.executable, str(ROOT / "scripts/write-installer-env.py"), "--initialize", domain],
        cwd=tmp_path,
        env=env,
        shell=False,
        check=False,
        text=True,
        encoding="utf-8",
        capture_output=True,
        timeout=20,
    )
    assert result.returncode != 0
    assert not (tmp_path / ".env").exists()
    assert env["NEXORA_INSTALLER_API_TOKEN"] not in result.stdout + result.stderr


def test_status_rejects_a_success_http_code_with_unready_health_body(project, mocked_commands):
    result = _cli(
        project,
        mocked_commands,
        "status",
        environment={"MOCK_CURL_BODY": '{"status":"unavailable"}'},
    )
    assert result.returncode != 0
    assert "HTTPS readiness check failed" in result.stderr


def test_installer_never_silently_mutates_ufw_and_has_sequential_steps():
    installer = (ROOT / "scripts/install-server.sh").read_text(encoding="utf-8")
    assert not re.search(r"^\s*ufw\s+allow\b", installer, flags=re.MULTILINE)
    assert "DEBIAN_FRONTEND=noninteractive NEEDRESTART_MODE=l apt-get" in installer
    steps = [int(m) for m in re.findall(r"^step\s+(\d+)\s+", installer, flags=re.MULTILINE)]
    assert steps == [1, 2, 3, 4, 5, 6, 7, 8]


def test_cli_domain_updates_env_atomically_and_preserves_sub_domain(project, mocked_commands):
    with (project / ".env").open("a", encoding="utf-8") as stream:
        stream.write(
            "NEXORA_SUB_DOMAIN=sub.example.org\nNEXORA_CADDY_SITES=panel.example.org, sub.example.org\n"
        )
    res = _cli(project, mocked_commands, "domain", "https://NewPanel.Example.Org/login")
    assert res.returncode == 0, res.stdout + res.stderr
    env_text = (project / ".env").read_text(encoding="utf-8")
    assert "NEXORA_DOMAIN=newpanel.example.org" in env_text
    assert "NEXORA_CADDY_SITES=newpanel.example.org, sub.example.org" in env_text
    assert "DJANGO_SECRET_KEY=do-not-print-this-fixture-secret" in env_text
    assert "do-not-print-this-fixture-secret" not in res.stdout + res.stderr
    commands = mocked_commands[1].read_text(encoding="utf-8")
    assert "up -d --force-recreate app web" in commands


def test_cli_ssl_diagnoses_failure_without_leaking_secrets(project, mocked_commands):
    res = _cli(
        project,
        mocked_commands,
        "ssl",
        environment={"MOCK_CURL_EXIT": "7", "NEXORA_SKIP_NETWORK_DIAG": "1"},
    )
    assert res.returncode != 0
    assert "HTTPS Diagnosis" in res.stdout
    assert "do-not-print-this-fixture-secret" not in res.stdout + res.stderr


def test_cli_ssl_renew_force_flushes_caddy_state_and_restarts(project, mocked_commands):
    res = _cli(
        project,
        mocked_commands,
        "ssl",
        "renew",
        "--force",
        environment={"NEXORA_SKIP_NETWORK_DIAG": "1"},
    )
    assert res.returncode == 0, res.stdout + res.stderr
    commands = mocked_commands[1].read_text(encoding="utf-8")
    assert "exec -T web sh -c" in commands
    assert "restart web" in commands
    assert "do-not-print-this-fixture-secret" not in res.stdout + res.stderr


def test_cli_ssl_ca_zerossl_internal_and_auto_update_env_safely(project, mocked_commands):
    res_ca = _cli(
        project,
        mocked_commands,
        "ssl",
        "ca",
        "zerossl",
        "ops@example.org",
        environment={"NEXORA_SKIP_NETWORK_DIAG": "1"},
    )
    assert res_ca.returncode == 0, res_ca.stdout + res_ca.stderr
    env_text = (project / ".env").read_text(encoding="utf-8")
    assert "NEXORA_TLS_MODE=auto" in env_text
    assert "NEXORA_ACME_CA=zerossl" in env_text
    assert "NEXORA_ACME_EMAIL=ops@example.org" in env_text

    res_int = _cli(project, mocked_commands, "ssl", "internal", environment={"NEXORA_SKIP_NETWORK_DIAG": "1"})
    assert res_int.returncode == 0, res_int.stdout + res_int.stderr
    assert "NEXORA_TLS_MODE=internal" in (project / ".env").read_text(encoding="utf-8")

    res_auto = _cli(project, mocked_commands, "ssl", "auto", environment={"NEXORA_SKIP_NETWORK_DIAG": "1"})
    assert res_auto.returncode == 0, res_auto.stdout + res_auto.stderr
    env_after = (project / ".env").read_text(encoding="utf-8")
    assert "NEXORA_TLS_MODE=auto" in env_after
    assert "NEXORA_ACME_CA=auto" in env_after
    assert "DJANGO_SECRET_KEY=do-not-print-this-fixture-secret" in env_after


def test_cli_ssl_custom_rejects_invalid_cert_without_mutating_env(project, mocked_commands, tmp_path):
    bad_cert = tmp_path / "bad.pem"
    bad_key = tmp_path / "bad.key"
    bad_cert.write_text("not-a-cert", encoding="utf-8")
    bad_key.write_text("not-a-key", encoding="utf-8")
    original_env = (project / ".env").read_text(encoding="utf-8")
    res = _cli(project, mocked_commands, "ssl", "custom", bad_cert.as_posix(), bad_key.as_posix())
    assert res.returncode != 0
    assert (project / ".env").read_text(encoding="utf-8") == original_env
    assert not mocked_commands[1].exists(), "Reject invalid cert pair before touching Docker"


def test_restore_requires_explicit_confirmation_and_leaves_db_untouched(project, mocked_commands, tmp_path):
    dump_file = tmp_path / "valid.dump"
    dump_file.write_bytes(b"mock-custom-dump\n")
    result = _cli(project, mocked_commands, "restore", dump_file.as_posix())
    assert result.returncode != 0
    assert "--confirm-restore" in result.stderr
    commands = mocked_commands[1].read_text(encoding="utf-8")
    assert "pg_restore --list" in commands
    assert "stop app" not in commands
    assert "--clean" not in commands


def test_restore_rejects_corrupt_dump_before_mutating_db(project, mocked_commands, tmp_path):
    dump_file = tmp_path / "corrupt.dump"
    dump_file.write_bytes(b"not-a-dump\n")
    result = _cli(
        project,
        mocked_commands,
        "restore",
        dump_file.as_posix(),
        "--confirm-restore",
        environment={"MOCK_RESTORE_EXIT": "1"},
    )
    assert result.returncode != 0
    commands = mocked_commands[1].read_text(encoding="utf-8")
    assert "pg_restore --list" in commands
    assert "stop app" not in commands


def test_restore_with_confirmation_takes_safety_backup_and_restores(project, mocked_commands, tmp_path):
    dump_file = tmp_path / "valid.dump"
    dump_file.write_bytes(b"mock-custom-dump\n")
    backup_dir = tmp_path / "restore-safety"
    result = _cli(
        project,
        mocked_commands,
        "restore",
        dump_file.as_posix(),
        "--confirm-restore",
        environment={"NEXORA_BACKUP_DIR": backup_dir.as_posix()},
    )
    assert result.returncode == 0, result.stdout + result.stderr
    safety_dumps = list(backup_dir.glob("nexora-pre-restore-*.dump"))
    assert len(safety_dumps) == 1
    commands = mocked_commands[1].read_text(encoding="utf-8")
    assert "pg_dump" in commands
    assert "stop app" in commands
    assert "DROP SCHEMA IF EXISTS public CASCADE" in commands
    assert "--single-transaction --exit-on-error --no-owner --role=nexora_owner" in commands
    assert "run --rm migrate" in commands
    assert "up -d app" in commands


def test_cli_multi_installation_isolation_targets_only_selected_project(project, mocked_commands, tmp_path):
    second = tmp_path / "second reseller"
    shutil.copytree(project, second)
    _write(
        second / ".env",
        "NEXORA_DOMAIN=second.example.org\nCOMPOSE_PROJECT_NAME=nexora-second\n"
        "NEXORA_DB_NAME=nexora_second\nDJANGO_SECRET_KEY=second-fixture-secret\n",
    )

    res_first = _cli(project, mocked_commands, "--project-dir", project.as_posix(), "url")
    res_second = _cli(project, mocked_commands, "--project-dir", second.as_posix(), "url")
    assert res_first.returncode == 0, res_first.stderr
    assert res_second.returncode == 0, res_second.stderr
    assert "https://panel.example.org/" in res_first.stdout
    assert "https://second.example.org/" in res_second.stdout

    backup_second = tmp_path / "backup-second"
    res_backup = _cli(
        project,
        mocked_commands,
        "--project-dir",
        second.as_posix(),
        "backup",
        environment={"NEXORA_BACKUP_DIR": backup_second.as_posix()},
    )
    assert res_backup.returncode == 0, res_backup.stderr
    commands = mocked_commands[1].read_text(encoding="utf-8")
    assert "--project-directory " + second.as_posix() in commands
    assert "-d nexora_second" in commands
    assert "second-fixture-secret" not in res_backup.stdout + res_backup.stderr


def test_cli_menu_requires_interactive_tty_and_is_listed_in_help(project, mocked_commands):
    help_res = _cli(project, mocked_commands, "--help")
    assert help_res.returncode == 0, help_res.stderr
    assert "menu" in help_res.stdout

    menu_res = _cli(project, mocked_commands, "menu")
    assert menu_res.returncode != 0
    assert "active terminal" in menu_res.stderr


def test_readme_and_english_readme_reference_existing_visual_assets():
    for doc_name in ("README.md", "README_EN.md"):
        content = (ROOT / doc_name).read_text(encoding="utf-8")
        for asset in (
            "docs/assets/hero-banner.png",
            "docs/assets/dashboard-showcase.png",
            "docs/assets/architecture-diagram.png",
        ):
            assert asset in content, f"{doc_name} must reference {asset}"
            assert (ROOT / asset).is_file(), f"Missing visual asset: {asset}"


def test_cli_reads_recorded_project_dir_config_for_git_clone_installs(project, mocked_commands, tmp_path):
    cfg = tmp_path / "project-dir"
    cfg.write_text(project.as_posix() + "\n", encoding="utf-8")
    standalone_cli = tmp_path / "standalone-bin" / "nexora-reseller"
    standalone_cli.parent.mkdir(parents=True)
    shutil.copy2(ROOT / "scripts/nexora", standalone_cli)

    directory, log = mocked_commands
    env = os.environ.copy()
    for key in ("NEXORA_HOME", "NEXORA_RESELLER_HOME", "NEXORA_BACKUP_DIR"):
        env.pop(key, None)
    env.update(
        PATH=str(directory) + os.pathsep + env.get("PATH", ""),
        MOCK_DOCKER_LOG=log.as_posix(),
        NO_COLOR="1",
        TERM="dumb",
        PYTHONIOENCODING="utf-8",
        NEXORA_PROJECT_CONFIG=cfg.as_posix(),
        NEXORA_TEST_BIN=(
            f"/{directory.drive[0].lower()}{directory.as_posix()[2:]}"
            if os.name == "nt"
            else directory.as_posix()
        ),
    )
    res = subprocess.run(
        [
            _bash(),
            "--noprofile",
            "--norc",
            "-c",
            'export PATH="$NEXORA_TEST_BIN:$PATH"; exec bash "$@"',
            "fixture-cli",
            standalone_cli.as_posix(),
            "url",
        ],
        cwd=tmp_path,
        env=env,
        check=False,
        text=True,
        encoding="utf-8",
        capture_output=True,
        timeout=20,
    )
    assert res.returncode == 0, res.stderr
    assert "https://panel.example.org/" in res.stdout


def test_compose_app_healthcheck_sends_allowed_host_header_and_checks_json_ok():
    compose_text = (ROOT / "compose.yaml").read_text(encoding="utf-8")
    assert "NEXORA_DOMAIN" in compose_text
    assert "'Host': os.environ['NEXORA_DOMAIN']" in compose_text
    assert "'X-Forwarded-Proto': 'https'" in compose_text
    assert "json.load(r).get('status') == 'ok'" in compose_text
