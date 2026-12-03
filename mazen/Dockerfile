FROM python:3.12-slim
COPY --from=ghcr.io/astral-sh/uv:0.12.23 /uv /bin/uv

WORKDIR /service
COPY pyproject.toml uv.lock ./
RUN uv sync --frozen --no-dev
ENV PATH="/service/.venv/bin:$PATH"

COPY app ./app
COPY gateway_stub ./gateway_stub
# Loaded into its own schema when the service shares a database (DATABASE_SCHEMA).
COPY sql ./sql

# ONE worker: the scheduled jobs run inside the service and must not run twice.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8100", "--workers", "1"]
