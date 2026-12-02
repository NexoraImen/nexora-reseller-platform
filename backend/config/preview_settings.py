"""Loopback preview only; scripts/preview.py always binds 127.0.0.1."""

from .settings import *  # noqa: F403

DEBUG = False
SECURE_SSL_REDIRECT = False
SESSION_COOKIE_SECURE = False
CSRF_COOKIE_SECURE = False
SECURE_HSTS_SECONDS = 0
SESSION_COOKIE_NAME = "nexora_preview_session"
CSRF_COOKIE_NAME = "nexora_preview_csrf"
