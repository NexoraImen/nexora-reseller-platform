"""Strict settings for the public, TLS-terminated deployment."""

import os
import re

from django.core.exceptions import ImproperlyConfigured

from .settings import *  # noqa: F403

DOMAIN_PATTERN = re.compile(
    r"(?=^.{1,253}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,63}$"
)

DOMAIN = os.environ.get("NEXORA_DOMAIN", "").strip().lower()
if not DOMAIN_PATTERN.fullmatch(DOMAIN):
    raise ImproperlyConfigured("NEXORA_DOMAIN must be a public DNS name without scheme or path.")
SUB_DOMAIN = os.environ.get("NEXORA_SUB_DOMAIN", "").strip().lower()
if SUB_DOMAIN and not DOMAIN_PATTERN.fullmatch(SUB_DOMAIN):
    raise ImproperlyConfigured("NEXORA_SUB_DOMAIN must be a public DNS name without scheme or path.")
NEXORA_DOMAIN = DOMAIN
NEXORA_SUB_DOMAIN = SUB_DOMAIN
NEXORA_SUB_STRIP_TERMS = os.environ.get("NEXORA_SUB_STRIP_TERMS", "nexora,connectix").strip()
if len(SECRET_KEY) < 50:  # noqa: F405
    raise ImproperlyConfigured("DJANGO_SECRET_KEY must contain at least 50 characters.")

DEBUG = False
ALLOWED_HOSTS = [DOMAIN]
if SUB_DOMAIN and SUB_DOMAIN not in ALLOWED_HOSTS:
    ALLOWED_HOSTS.append(SUB_DOMAIN)
CSRF_TRUSTED_ORIGINS = [f"https://{DOMAIN}"]

SESSION_COOKIE_NAME = "nexora_session"
CSRF_COOKIE_NAME = "nexora_csrf"
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
SECURE_SSL_REDIRECT = True
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")
SECURE_HSTS_SECONDS = int(os.environ.get("NEXORA_HSTS_SECONDS", "86400"))
if SECURE_HSTS_SECONDS < 0:
    raise ImproperlyConfigured("NEXORA_HSTS_SECONDS cannot be negative.")
SECURE_HSTS_INCLUDE_SUBDOMAINS = False
SECURE_HSTS_PRELOAD = False
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_REFERRER_POLICY = "same-origin"
X_FRAME_OPTIONS = "DENY"
