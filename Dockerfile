# AutoMind Studio / Autoassembler — Self-Hosted Production Image
# Node 22+ is required for native TypeScript ESM execution (`node server.ts`).
FROM node:22-slim

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3000 \
    AUTOMIND_DATA_DIR=/data \
    MCP_ENABLED=true \
    TRUST_PROXY=1

WORKDIR /app

# Install dependencies first for optimal Docker layer caching.
# Note: devDependencies include typescript, tsx, and @types/node used by the isolated Assignment Sandbox.
COPY package.json bun.lock* package-lock.json* ./
RUN npm install --no-audit --no-fund

# Copy application source and build the frontend production bundle (dist/)
COPY . .
ARG VITE_DISABLE_GOOGLE_DRIVE=false
ARG VITE_FIREBASE_API_KEY
ARG VITE_FIREBASE_PROJECT_ID
ARG VITE_FIREBASE_AUTH_DOMAIN
ARG VITE_FIREBASE_APP_ID
RUN npm run build

# Create non-root runtime user and persistent data volume directory
RUN groupadd --gid 1001 automind \
  && useradd --uid 1001 --gid 1001 --create-home --shell /usr/sbin/nologin automind \
  && mkdir -p /data \
  && chown -R automind:automind /app /data

USER automind

EXPOSE 3000
VOLUME ["/data"]

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.ts"]
