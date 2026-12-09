# syntax=docker/dockerfile:1.7
ARG NODE_IMAGE=platformatic/node-caged:26-slim
FROM --platform=$BUILDPLATFORM ${NODE_IMAGE} AS build
WORKDIR /app
RUN command -v corepack >/dev/null || npm install -g corepack; corepack enable
COPY . .
RUN pnpm install --frozen-lockfile --ignore-scripts && pnpm build \
    && mkdir /out \
    && tar cf - --exclude=node_modules --exclude=./docs --exclude=./tests \
      --exclude='./dist/client/assets/*.map' . | tar xf - -C /out

FROM ${NODE_IMAGE}
ARG CHROMIUM=false
RUN id node >/dev/null 2>&1 || useradd --create-home node
RUN if [ "$CHROMIUM" = "true" ]; then \
      apt-get update && apt-get install -y --no-install-recommends chromium && rm -rf /var/lib/apt/lists/*; \
    fi
WORKDIR /app
RUN command -v corepack >/dev/null || npm install -g corepack; corepack enable
COPY --from=build /out /app
RUN pnpm install --frozen-lockfile --prod --ignore-scripts --filter tiny-agents \
    && pnpm rebuild \
    && scripts/prune-runtime.sh \
    && pnpm store prune \
    && rm -rf /root/.cache /root/.local/share/pnpm \
    && mkdir -p /data /sandbox-keys && chown node:node /data /sandbox-keys
ENV NODE_ENV=production DATA_DIR=/data PORT=3000 HOME=/home/node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s \
  CMD node -e "fetch('http://127.0.0.1:' + process.env.PORT + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["sh", "-c", "if [ \"$(id -u)\" = 0 ]; then chown -R node:node /data || exit 1; exec setpriv --reuid=node --regid=node --init-groups node --max-semi-space-size=2 --optimize-for-size dist/server/bundle.js; fi; exec node --max-semi-space-size=2 --optimize-for-size dist/server/bundle.js"]
