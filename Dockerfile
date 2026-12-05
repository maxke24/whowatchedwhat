FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    WW_IMAGE_CACHE_DIR=/cache/img \
    WW_PORT=8090

WORKDIR /app
COPY pyproject.toml README.md LICENSE ./
COPY whowatched ./whowatched
RUN pip install --no-cache-dir ".[server]" \
 && useradd --system --uid 1000 --home /app whowatched \
 && mkdir -p /cache && chown whowatched /cache

USER whowatched
VOLUME /cache
EXPOSE 8090

HEALTHCHECK --interval=60s --timeout=10s --start-period=20s \
  CMD python -c "import urllib.request,os; urllib.request.urlopen(f'http://127.0.0.1:{os.environ.get(\"WW_PORT\",\"8090\")}/healthz', timeout=8)"

# one worker: the report cache lives in process memory; threads handle concurrency
CMD ["sh", "-c", "exec gunicorn --workers 1 --threads 8 --timeout 120 --bind 0.0.0.0:${WW_PORT} whowatched.wsgi:app"]
