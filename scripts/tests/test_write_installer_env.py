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
