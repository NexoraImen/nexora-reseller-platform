FROM node:24-alpine AS frontend-build
WORKDIR /src/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.14-slim AS app
ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DJANGO_SETTINGS_MODULE=config.production_settings
WORKDIR /app/backend
COPY backend/requirements-prod.lock /tmp/requirements-prod.lock
RUN python -m pip install --no-cache-dir --disable-pip-version-check -r /tmp/requirements-prod.lock \
    && useradd --system --create-home --uid 10001 nexora
COPY VERSION /app/VERSION
COPY backend/ ./
COPY --from=frontend-build /src/frontend/dist /app/frontend/dist
RUN chmod -R a+rX /app
USER 10001:10001
EXPOSE 8000
CMD ["gunicorn", "config.wsgi:application", "--bind", "0.0.0.0:8000", "--worker-class", "gthread", "--workers", "3", "--threads", "4", "--timeout", "45", "--graceful-timeout", "20", "--max-requests", "1000", "--max-requests-jitter", "100", "--forwarded-allow-ips=*", "--access-logfile", "-", "--error-logfile", "-"]

FROM caddy:2-alpine AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile.template
COPY deploy/caddy-entrypoint.sh /usr/local/bin/caddy-entrypoint.sh
RUN sed -i 's/\r$//' /usr/local/bin/caddy-entrypoint.sh /etc/caddy/Caddyfile.template \
    && chmod 0644 /etc/caddy/Caddyfile.template \
    && chmod 0755 /usr/local/bin/caddy-entrypoint.sh
COPY --from=frontend-build /src/frontend/dist /srv
RUN chmod -R a+rX /srv
ENTRYPOINT ["/usr/local/bin/caddy-entrypoint.sh"]
