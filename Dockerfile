# ---- Build stage ----
FROM node:24-alpine AS build
WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund

COPY tsconfig.json vite.config.ts index.html ./
COPY src ./src

# Base path for assets. Keep "/" behind the Nginx Proxy Manager.
ARG VITE_BASE=/
# Leave empty to use the same-origin /api/v1 path, which this image proxies
# to the helios-backend container. Set an absolute URL to point elsewhere.
ARG VITE_API_BASE=
ENV VITE_BASE=${VITE_BASE}
ENV VITE_API_BASE=${VITE_API_BASE}

RUN npm run build

# ---- Runtime stage: static files + reverse proxy for /api and /ws ----
FROM nginx:alpine
COPY docker/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/dist /usr/share/nginx/html

EXPOSE 80
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null http://127.0.0.1/healthz || exit 1
