import os
from pathlib import Path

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
SECURE_HSTS_SECONDS = int(os.environ.get("NEXORA_HSTS_SECONDS", "0"))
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
    "SERVE_PERMISSIONS": ["rest_framework.permissions.IsAuthenticated"],
    "ENUM_NAME_OVERRIDES": {
        "SubscriptionTemplateEnum": "core.models.Reseller.SubscriptionTemplate",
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
CONNECTIX_TIMEOUT_SECONDS = float(os.environ.get("CONNECTIX_TIMEOUT_SECONDS", "10"))
