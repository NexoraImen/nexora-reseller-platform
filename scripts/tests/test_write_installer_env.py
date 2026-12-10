import os
import subprocess
import sys
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[1] / "write-installer-env.py"


def _run(tmp_path: Path, *args: str, token: str) -> subprocess.CompletedProcess[str]:
    env = os.environ.copy()
    env["NEXORA_INSTALLER_API_TOKEN"] = token
    return subprocess.run(
        [sys.executable, str(SCRIPT), *args],
        cwd=tmp_path,
        env=env,
        check=False,
        text=True,
        capture_output=True,
    )


def test_initialize_writes_private_env_and_keeps_token_out_of_output(tmp_path: Path) -> None:
    token = "token-$with-'quotes'"
    result = _run(tmp_path, "--initialize", "panel.example.org", token=token)

    assert result.returncode == 0, result.stderr
    assert token not in result.stdout + result.stderr
    env_file = tmp_path / ".env"
    assert env_file.exists()
    content = env_file.read_text(encoding="utf-8")
    assert "NEXORA_DOMAIN=panel.example.org\n" in content
    assert "COMPOSE_PROJECT_NAME=nexora-reseller\n" in content
    assert "NEXORA_POSTGRES_VOLUME_TARGET=/var/lib/postgresql\n" in content
    assert "CONNECTIX_API_BASE_URL=https://seller-api.connectix.vip/externel/v1\n" in content
    assert "CONNECTIX_API_TOKEN='token-$with-\\'quotes\\''\n" in content
    if os.name == "posix":
        assert env_file.stat().st_mode & 0o777 == 0o600


def test_token_update_preserves_generated_secrets(tmp_path: Path) -> None:
    initial = _run(tmp_path, "--initialize", "panel.example.org", token="first-token")
    assert initial.returncode == 0, initial.stderr
    env_file = tmp_path / ".env"
    before = env_file.read_text(encoding="utf-8")
    secret_lines = [
        line
        for line in before.splitlines()
        if line.startswith("DJANGO_SECRET_KEY=") or line.startswith("NEXORA_DB_")
    ]

    updated = _run(tmp_path, "--set-api-token", token="replacement-token")

    assert updated.returncode == 0, updated.stderr
    after = env_file.read_text(encoding="utf-8")
    assert all(line in after for line in secret_lines)
    assert after.count("CONNECTIX_API_TOKEN=") == 1
    assert "CONNECTIX_API_TOKEN='replacement-token'\n" in after
    if os.name == "posix":
        assert env_file.stat().st_mode & 0o777 == 0o600


def test_initialize_refuses_to_replace_existing_secrets(tmp_path: Path) -> None:
    env_file = tmp_path / ".env"
    env_file.write_text("KEEP=existing\n", encoding="utf-8")

    result = _run(tmp_path, "--initialize", "panel.example.org", token="new-token")

    assert result.returncode != 0
    assert env_file.read_text(encoding="utf-8") == "KEEP=existing\n"


def test_two_independent_installations_generate_isolated_configs_and_secrets(tmp_path: Path) -> None:
    op_a = tmp_path / "operator-a"
    op_b = tmp_path / "operator-b"
    op_a.mkdir()
    op_b.mkdir()

    res_a = _run(
        op_a,
        "--initialize",
        "panel-a.example.org",
        "--project-name",
        "nexora-op-a",
        "--db-name",
        "nexora_a",
        "--api-base-url",
        "https://api-a.example.org/externel/v1",
        token="secret-token-alpha",
    )
    res_b = _run(
        op_b,
        "--initialize",
        "panel-b.example.org",
        "--project-name",
        "nexora-op-b",
        "--db-name",
        "nexora_b",
        "--api-base-url",
        "https://api-b.example.org/externel/v1",
        token="secret-token-beta",
    )
    assert res_a.returncode == 0, res_a.stderr
    assert res_b.returncode == 0, res_b.stderr

    env_a = dict(line.split("=", 1) for line in (op_a / ".env").read_text(encoding="utf-8").splitlines())
    env_b = dict(line.split("=", 1) for line in (op_b / ".env").read_text(encoding="utf-8").splitlines())

    assert env_a["NEXORA_DOMAIN"] == "panel-a.example.org"
    assert env_b["NEXORA_DOMAIN"] == "panel-b.example.org"
    assert env_a["COMPOSE_PROJECT_NAME"] == "nexora-op-a"
    assert env_b["COMPOSE_PROJECT_NAME"] == "nexora-op-b"
    assert env_a["NEXORA_DB_NAME"] == "nexora_a"
    assert env_b["NEXORA_DB_NAME"] == "nexora_b"
    assert env_a["CONNECTIX_API_BASE_URL"] == "https://api-a.example.org/externel/v1"
    assert env_b["CONNECTIX_API_BASE_URL"] == "https://api-b.example.org/externel/v1"
    for secret_key in (
        "DJANGO_SECRET_KEY",
        "NEXORA_DB_BOOTSTRAP_PASSWORD",
        "NEXORA_DB_OWNER_PASSWORD",
        "NEXORA_DB_RUNTIME_PASSWORD",
        "NEXORA_DB_CONTROL_PASSWORD",
        "CONNECTIX_API_TOKEN",
    ):
        assert env_a[secret_key] != env_b[secret_key]


def test_initialize_rejects_insecure_api_url_and_bad_project_name(tmp_path: Path) -> None:
    bad_url = _run(
        tmp_path,
        "--initialize",
        "panel.example.org",
        "--api-base-url",
        "http://insecure.example.org/v1",
        token="secret-token",
    )
    assert bad_url.returncode != 0
    assert not (tmp_path / ".env").exists()

    bad_project = _run(
        tmp_path,
        "--initialize",
        "panel.example.org",
        "--project-name",
        "INVALID SPACE!",
        token="secret-token",
    )
    assert bad_project.returncode != 0
    assert not (tmp_path / ".env").exists()
