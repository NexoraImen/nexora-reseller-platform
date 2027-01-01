import logging
import math
import os
import re
from pathlib import Path

from django.core.exceptions import ImproperlyConfigured

_TG_LOG_TOKEN_RE = re.compile(r"bot\d+(:|%3A)[A-Za-z0-9_-]+", re.IGNORECASE)


def _scrub_log_secrets(text: str) -> str:
    out = _TG_LOG_TOKEN_RE.sub("bot[redacted]", str(text or ""))
    cx_token = os.environ.get("CONNECTIX_API_TOKEN", "").strip()
    if cx_token and len(cx_token) >= 8:
        out = out.replace(cx_token, "[redacted]")
    return out


class SecretRedactionFormatter(logging.Formatter):
    """Scrub Telegram bot tokens and Connectix API tokens from formatted messages and tracebacks."""

    def format(self, record: logging.LogRecord) -> str:
        return _scrub_log_secrets(super().format(record))


class TelegramTokenRedactionFilter(logging.Filter):
    """Scrub Telegram bot tokens and Connectix API tokens from log messages and args."""

    def filter(self, record: logging.LogRecord) -> bool:
        try:
            if isinstance(record.msg, str):
                record.msg = _scrub_log_secrets(record.msg)
            if record.args:
                if isinstance(record.args, dict):
                    record.args = {
                        k: _scrub_log_secrets(str(v))
                        if not isinstance(v, (int, float, bool, type(None)))
                        else v
                        for k, v in record.args.items()
                    }
                elif isinstance(record.args, tuple):
                    record.args = tuple(
                        _scrub_log_secrets(str(a)) if not isinstance(a, (int, float, bool, type(None))) else a
                        for a in record.args
                    )
            if isinstance(record.exc_text, str):
                record.exc_text = _scrub_log_secrets(record.exc_text)
        except Exception:
            pass
        return True


def _parse_nonneg_int_env(name: str, default: int) -> int:
    raw = os.environ.get(name, "").strip()
    if not raw:
        return default
    try:
        val = int(raw)
    except ValueError as exc:
        raise ImproperlyConfigured(f"{name} must be an integer.") from exc
    if val < 0:
        raise ImproperlyConfigured(f"{name} cannot be negative.")
    return val


def _parse_positive_float_env(name: str, default: float) -> float:
    raw = os.environ.get(name, "").strip()
    if not raw:
        return default
    try:
        val = float(raw)
    except ValueError as exc:
        raise ImproperlyConfigured(f"{name} must be a positive number.") from exc
    if not math.isfinite(val) or val <= 0:
        raise ImproperlyConfigured(f"{name} must be a finite positive number.")
    return val


BASE_DIR = Path(__file__).resolve().parent.parent
SECRET_KEY = os.environ["DJANGO_SECRET_KEY"]
DEBUG = os.environ.get("NEXORA_DEBUG") == "1"
NEXORA_DOMAIN = os.environ.get("NEXORA_DOMAIN", "").strip().lower()
NEXORA_SUB_DOMAIN = os.environ.get("NEXORA_SUB_DOMAIN", "").strip().lower()
NEXORA_SUB_STRIP_TERMS = os.environ.get("NEXORA_SUB_STRIP_TERMS", "nexora,connectix").strip()
ALLOWED_HOSTS = [
    h.strip()
    for h in os.environ.get("NEXORA_ALLOWED_HOSTS", "localhost,127.0.0.1,testserver").split(",")
    if h.strip()
]
if NEXORA_SUB_DOMAIN and NEXORA_SUB_DOMAIN not in ALLOWED_HOSTS:
    ALLOWED_HOSTS.append(NEXORA_SUB_DOMAIN)
INSTALLED_APPS = [
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "rest_framework",
    "drf_spectacular",
    "core",
]
MIDDLEWARE = [
    "django.middleware.security.SecurityMiddleware",
    "core.middleware.PrivateApiHeadersMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "core.middleware.TenantMiddleware",
]
ROOT_URLCONF = "config.urls"
WSGI_APPLICATION = "config.wsgi.application"
AUTH_USER_MODEL = "core.User"
USE_TZ = True
TIME_ZONE = "UTC"
LANGUAGE_CODE = "fa-ir"
DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"


def database(role):
    return {
        "ENGINE": "django.db.backends.postgresql",
        "HOST": os.environ.get("NEXORA_DB_HOST", "127.0.0.1"),
        "PORT": os.environ.get("NEXORA_DB_PORT", "55432"),
        "NAME": os.environ.get("NEXORA_DB_NAME", "nexora"),
        "USER": f"nexora_{role}",
        "PASSWORD": os.environ[f"NEXORA_DB_{role.upper()}_PASSWORD"],
        "CONN_MAX_AGE": 0,
        "OPTIONS": {"options": "-c statement_timeout=15000"},
    }


DATABASES = {"default": database("runtime"), "control": database("control")}
if os.environ.get("NEXORA_ENABLE_MIGRATIONS") == "1":
    DATABASES["migration"] = database("owner")
    DATABASES["default"]["TEST"] = {"MIRROR": "migration"}
    DATABASES["control"]["TEST"] = {"MIRROR": "migration"}
    DATABASES["migration"]["TEST"] = {"NAME": "test_nexora"}
DATABASE_ROUTERS = ["core.db.MigrationRouter"]
PASSWORD_HASHERS = ["django.contrib.auth.hashers.Argon2PasswordHasher"]
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator", "OPTIONS": {"min_length": 12}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]
LOGIN_ATTEMPT_LIMITS = {
    "username": int(os.environ.get("NEXORA_LOGIN_USERNAME_ATTEMPT_LIMIT", "10")),
    "ip": int(os.environ.get("NEXORA_LOGIN_IP_ATTEMPT_LIMIT", "30")),
}
SESSION_COOKIE_HTTPONLY = True
SESSION_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SECURE = not DEBUG
CSRF_COOKIE_SAMESITE = "Lax"
SESSION_COOKIE_AGE = 8 * 60 * 60
CSRF_TRUSTED_ORIGINS = os.environ.get(
    "NEXORA_CSRF_ORIGINS", "http://127.0.0.1:5173,http://localhost:5173"
).split(",")
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "same-origin"
SECURE_SSL_REDIRECT = not DEBUG
SECURE_HSTS_SECONDS = _parse_nonneg_int_env("NEXORA_HSTS_SECONDS", 0)
X_FRAME_OPTIONS = "DENY"
CSRF_FAILURE_VIEW = "core.api.csrf_failure"
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": ["core.api.SessionAuthentication"],
    "DEFAULT_PERMISSION_CLASSES": ["rest_framework.permissions.IsAuthenticated"],
    "DEFAULT_PAGINATION_CLASS": "core.api.Pagination",
    "PAGE_SIZE": 25,
    "EXCEPTION_HANDLER": "core.api.exception_handler",
    "DEFAULT_SCHEMA_CLASS": "drf_spectacular.openapi.AutoSchema",
    "DEFAULT_RENDERER_CLASSES": ["rest_framework.renderers.JSONRenderer"],
}
SPECTACULAR_SETTINGS = {
    "TITLE": "Nexora Local API",
    "VERSION": "0.1.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "SERVE_PERMISSIONS": ["rest_framework.permissions.IsAdminUser"],
    "ENUM_NAME_OVERRIDES": {
        "SubscriptionTemplateEnum": "core.models.Reseller.SubscriptionTemplate",
    },
}

# Trusted reverse-proxy CIDRs for client IP resolution (right-to-left X-Forwarded-For).
# Default covers loopback and Docker/RFC1918 reverse-proxy bridges (e.g. Caddy).
NEXORA_TRUSTED_PROXIES = [
    cidr.strip()
    for cidr in os.environ.get(
        "NEXORA_TRUSTED_PROXIES",
        "127.0.0.1/32,::1/128,10.0.0.0/8,172.16.0.0/12,192.168.0.0/16",
    ).split(",")
    if cidr.strip()
]
# Only trust CF-Connecting-IP when explicitly deployed behind Cloudflare proxy.
NEXORA_TRUST_CF_HEADER = os.environ.get("NEXORA_TRUST_CF_HEADER", "0") == "1"
if os.environ.get("NEXORA_CF_IP_RANGES", "").strip():
    NEXORA_CF_IP_RANGES = [
        cidr.strip() for cidr in os.environ["NEXORA_CF_IP_RANGES"].split(",") if cidr.strip()
    ]

LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "redacted": {
            "()": SecretRedactionFormatter,
            "format": "%(levelname)s %(name)s %(message)s",
        },
    },
    "filters": {
        "redact_telegram_tokens": {
            "()": TelegramTokenRedactionFilter,
        },
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": "redacted",
            "filters": ["redact_telegram_tokens"],
        },
    },
    "root": {
        "handlers": ["console"],
        "level": "WARNING",
    },
    "loggers": {
        "httpx": {"level": "WARNING", "propagate": True},
        "httpcore": {"level": "WARNING", "propagate": True},
        "core": {"level": "INFO", "propagate": True},
    },
}

# Connectix External API (Phase 1: read-only)
# Token MUST only be stored in env vars or .local/development.json — never in
# chat, docs, or frontend code.
CONNECTIX_API_BASE_URL = os.environ.get(
    "CONNECTIX_API_BASE_URL",
    "https://seller-api.connectix.vip/externel/v1",
)
CONNECTIX_API_TOKEN = os.environ.get("CONNECTIX_API_TOKEN", "")
CONNECTIX_TIMEOUT_SECONDS = _parse_positive_float_env("CONNECTIX_TIMEOUT_SECONDS", 10.0)

# Optional Telegram Bot API base URL (e.g. Cloudflare Worker relay for filtered VPS networks)
# and optional outbound proxy URL (never logged or returned to clients).
TELEGRAM_API_BASE_URL = (
    os.environ.get("TELEGRAM_API_BASE_URL", "https://api.telegram.org").strip().rstrip("/")
)
TELEGRAM_PROXY_URL = os.environ.get("TELEGRAM_PROXY_URL", "").strip()
TELEGRAM_TIMEOUT_SECONDS = _parse_positive_float_env("TELEGRAM_TIMEOUT_SECONDS", 6.0)
# Optional fixed public IPv4 address passed to Telegram setWebhook(ip_address=...) so
# Telegram sends webhooks directly to the origin VPS even when DNS points to an Iran relay.
TELEGRAM_WEBHOOK_IP = os.environ.get("TELEGRAM_WEBHOOK_IP", "").strip()
