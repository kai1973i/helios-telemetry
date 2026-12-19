FROM node:24-alpine
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json ./
COPY src ./src
COPY scripts ./scripts
COPY docs ./docs
COPY data/replay.jsonl ./data/replay.jsonl
ENV HELIOS_HOST=0.0.0.0
ENV HELIOS_PORT=8787
EXPOSE 8787
VOLUME ["/app/data"]
HEALTHCHECK --interval=30s --timeout=3s --start-period=20s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1:8787/health || exit 1
CMD ["npx", "tsx", "src/server.ts"]
