FROM node:22-bookworm-slim AS build
WORKDIR /app
ENV ELECTRON_SKIP_BINARY_DOWNLOAD=1
COPY package.json package-lock.json ./
# Coolify builds can lose a registry connection partway through a large install.
# Retry individual downloads, then retry the clean install with a short backoff.
RUN for attempt in 1 2 3; do \
      npm ci --no-audit --no-fund \
        --fetch-retries=5 \
        --fetch-retry-mintimeout=10000 \
        --fetch-retry-maxtimeout=60000 \
        --fetch-timeout=300000 && break; \
      if [ "$attempt" -eq 3 ]; then exit 1; fi; \
      sleep $((attempt * 10)); \
    done
COPY tsconfig.json tsconfig.client.json ./
COPY src ./src
COPY scripts/build-astryx-ui.mjs scripts/build-ui-assets.mjs ./scripts/
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

FROM node:22-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
    nginx tini git curl ca-certificates python3 \
    xvfb x11vnc openbox xdotool x11-utils dbus-x11 fonts-dejavu-core fonts-liberation \
    && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production AGENT_GITU_HOME=/data AGENT_GITU_TRUST_LOCAL_PROXY=1 CODEX_HOME=/data/.codex
WORKDIR /app
COPY --from=build /app/package.json /app/package-lock.json ./
COPY --from=build /app/dist ./dist
COPY --from=build /app/node_modules ./node_modules
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
# Install real Google Chrome on amd64; fall back to Playwright Chromium on arm64.
# Remove APT lists in the same layer so they are not exported and unpacked on every deployment.
RUN if [ "$(dpkg --print-architecture)" = amd64 ]; then \
      curl -fsSL --retry 3 --retry-delay 5 --max-time 180 \
        https://dl.google.com/linux/direct/google-chrome-stable_current_amd64.deb -o /tmp/gitu-chrome.deb \
      && apt-get update && apt-get install -y --no-install-recommends /tmp/gitu-chrome.deb \
      && rm -f /tmp/gitu-chrome.deb; \
    else \
      ./node_modules/.bin/playwright install --with-deps chromium \
      && chmod -R a+rX /ms-playwright; \
    fi \
    && rm -rf /var/lib/apt/lists/*
COPY assets ./assets
COPY voice-worker/agent.mjs voice-worker/package.json voice-worker/package-lock.json voice-worker/Dockerfile ./voice-worker/
COPY deploy/nginx.conf /etc/nginx/nginx.conf
COPY deploy/start.sh /usr/local/bin/start-gitu
COPY deploy/verify-hosted-runtime.mjs ./deploy/verify-hosted-runtime.mjs
COPY deploy/verify-contabo-connection.mjs ./deploy/verify-contabo-connection.mjs
COPY deploy/company-container-smoke.mjs ./deploy/company-container-smoke.mjs
RUN sed -i 's/\r$//' /usr/local/bin/start-gitu \
    && chmod +x /usr/local/bin/start-gitu \
    && mkdir -p /tmp/.X11-unix /tmp/.ICE-unix /data \
    && chmod 1777 /tmp/.X11-unix /tmp/.ICE-unix \
    && chown node:node /data
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=5 CMD curl -fsS http://127.0.0.1:8080/healthz || exit 1
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["/usr/local/bin/start-gitu"]
