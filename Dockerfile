# Multi-stage production Dockerfile for MandiPulse (Google Cloud Run)
# Stage 1: Build Vite frontend & resolve dependencies
FROM node:22-bookworm-slim AS builder

WORKDIR /app

COPY package.json ./
RUN npm install --no-audit --no-fund

COPY . .
RUN npm run build

# Stage 2: Lightweight production runtime (no devDependencies, no raw datasets)
FROM node:22-bookworm-slim AS runner

WORKDIR /app

ENV NODE_ENV=production \
    PORT=8080 \
    MANDIPULSE_DATA_ROOT=/mnt/mandipulse-data \
    GCS_BUCKET_NAME=mandipulse-data \
    MANDIPULSE_DUCKDB_THREADS=4 \
    MANDIPULSE_DUCKDB_MEMORY_LIMIT=1536MB

COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund && npm cache clean --force

# Copy only built frontend bundle and server runtime files
COPY --from=builder /app/dist ./dist
COPY server.ts metadata.json ./
COPY server ./server
COPY src/utils ./src/utils

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 8080) + '/api/health').then((r)=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.ts"]
