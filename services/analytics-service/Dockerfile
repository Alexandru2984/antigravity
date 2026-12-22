FROM python:3.12-alpine AS base
WORKDIR /app
RUN pip install --no-cache-dir poetry==2.5.3 && poetry config virtualenvs.in-project true \
    && poetry config virtualenvs.options.no-pip true
COPY pyproject.toml poetry.lock ./
RUN poetry install --only main --no-root --no-interaction

# ── Test stage ───────────────────────────────────────────────
FROM base AS test
RUN poetry install --no-root --no-interaction
COPY analytics_service/ ./analytics_service/
COPY tests/ ./tests/
RUN .venv/bin/ruff check . \
    && .venv/bin/mypy --ignore-missing-imports analytics_service tests \
    && .venv/bin/python -m pytest -q \
    && touch /tmp/tests-passed

# ── Runtime stage ────────────────────────────────────────────
FROM python:3.12-alpine
# Nothing is installed at run time, so pip stays out.
RUN apk upgrade --no-cache && pip uninstall -q -y pip && adduser -S -s /bin/false app
WORKDIR /app
COPY --from=base /app/.venv /app/.venv
COPY --from=test /tmp/tests-passed /tmp/tests-passed
COPY analytics_service/ ./analytics_service/
ENV PATH="/app/.venv/bin:$PATH" PYTHONDONTWRITEBYTECODE=1 PORT=4010
USER app
EXPOSE 4010
HEALTHCHECK --interval=30s --timeout=5s \
    CMD python -c "import os, urllib.request; urllib.request.urlopen('http://127.0.0.1:%s/health' % os.getenv('PORT', '4010'), timeout=2)"
CMD ["sh", "-c", "exec uvicorn analytics_service.main:app --host 0.0.0.0 --port ${PORT:-4010} --no-server-header"]
