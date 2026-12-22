# ---------- byg: afhængigheder i et virtualenv ----------
FROM python:3.12-slim AS build
ENV PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1
RUN python -m venv /venv
COPY requirements.txt .
RUN /venv/bin/pip install -r requirements.txt \
 && find /venv -name "*.pyc" -delete && find /venv -name "__pycache__" -type d -prune -exec rm -r {} + \
 && rm -rf /venv/lib/python*/site-packages/pip* /venv/lib/python*/site-packages/setuptools*

# ---------- kør: kun Python, venv og appen ----------
FROM python:3.12-slim
ENV PATH=/venv/bin:$PATH PYTHONUNBUFFERED=1 PYTHONDONTWRITEBYTECODE=1 \
    DB_PATH=/data/stabbur.db TZ=Europe/Copenhagen \
    MALLOC_ARENA_MAX=2
RUN apt-get update && apt-get install -y --no-install-recommends tzdata && rm -rf /var/lib/apt/lists/* \
 && useradd -r -u 1000 -M -d /nonexistent app && mkdir /data && chown app /data
COPY --from=build /venv /venv
WORKDIR /srv
COPY app ./app
# Forudkompilér, så containeren kan køre med skrivebeskyttet filsystem og starter hurtigere
RUN python -m compileall -q /venv /srv/app
USER app
EXPOSE 8080
HEALTHCHECK --interval=5m --timeout=5s --start-period=20s CMD ["python", "-c", "import urllib.request as u; u.urlopen('http://127.0.0.1:8080/api/health', timeout=4)"]
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8080", "--proxy-headers", "--workers", "1", \
     "--no-access-log", "--timeout-keep-alive", "5", "--limit-concurrency", "64", "--backlog", "128"]
