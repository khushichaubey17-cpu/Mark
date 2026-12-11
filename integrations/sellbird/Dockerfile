# Sellbird (AGPL-3.0, github.com/ethanplusai/sellbird), built from its own
# source unchanged, plus the LeadOS bridge extension in ./bridge.
#
# Self-contained: the pinned Sellbird commit is fetched during the build, so
# Coolify can build this from the repo alone. Differences from Sellbird's own
# Dockerfile: libatomic1 before Playwright (its bundled node needs it), socat
# for the dashboard forwarder, and the home on /data/sellbird (a volume),
# seeded from the defaults copied to <prefix>/share/sellbird.
FROM python:3.12-slim

# PYTHONPATH: the code lives in /app, not site-packages. The dashboard starts
# the heartbeat as `python -m sellbird run` from the home folder, which only
# finds the package if /app is on the path.
ENV PYTHONUNBUFFERED=1 \
    PYTHONDONTWRITEBYTECODE=1 \
    PIP_NO_CACHE_DIR=1 \
    PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    SELLBIRD_HOME=/data/sellbird \
    PYTHONPATH=/app

RUN apt-get update && apt-get install -y --no-install-recommends \
        curl ca-certificates git libatomic1 socat \
    && rm -rf /var/lib/apt/lists/*

ARG SELLBIRD_REPO=https://github.com/ethanplusai/sellbird.git
ARG SELLBIRD_REF=25ec83978b21d16ae20779d09bfea113f37f0ef8
RUN git init -q /src/sellbird \
    && git -C /src/sellbird remote add origin "$SELLBIRD_REPO" \
    && git -C /src/sellbird fetch -q --depth 1 origin "$SELLBIRD_REF" \
    && git -C /src/sellbird checkout -q FETCH_HEAD \
    && rm -rf /src/sellbird/.git

WORKDIR /app

RUN cp /src/sellbird/requirements.txt . \
    && pip install -r requirements.txt \
    && playwright install --with-deps chromium \
    && rm -rf /var/lib/apt/lists/* /root/.cache

ARG SELLBIRD_UID=1000
ARG SELLBIRD_GID=1000
RUN groupadd --gid "$SELLBIRD_GID" sellbird \
    && useradd --create-home --uid "$SELLBIRD_UID" --gid "$SELLBIRD_GID" sellbird \
    && mkdir -p /data/sellbird /usr/local/share/sellbird /home/sellbird/.claude \
    && cp -r /src/sellbird/sellbird /app/sellbird \
    && cp -r /src/sellbird/prompts /src/sellbird/skills /src/sellbird/sellbird.yaml /usr/local/share/sellbird/ \
    && chown -R sellbird:sellbird /app /ms-playwright /data/sellbird /home/sellbird/.claude \
    # config.load_env() calls load_dotenv() with no path, which walks up from
    # /app/sellbird and would never see the home's .env. The dashboard edits
    # the real file in the home; this link lets every process read it.
    && ln -s /data/sellbird/.env /app/.env

COPY bridge/ /opt/sellbird-leados/
RUN pip install /opt/sellbird-leados
COPY entrypoint.py /usr/local/bin/sellbird-entrypoint.py

USER sellbird
ENV PATH="/home/sellbird/.local/bin:${PATH}"

RUN installer="$(mktemp)" \
    && curl -fsSL https://claude.ai/install.sh -o "$installer" \
    && bash "$installer" \
    && rm "$installer" \
    && python -c "from sellbird.claude_runtime import check_cli; print(check_cli())"

EXPOSE 5556
HEALTHCHECK --interval=1m --timeout=10s --start-period=1m --retries=3 \
  CMD python -c "import socket; [socket.create_connection(('127.0.0.1', p), timeout=5).close() for p in (5555, 5556)]"

ENTRYPOINT ["python", "/usr/local/bin/sellbird-entrypoint.py"]
CMD ["dashboard"]
