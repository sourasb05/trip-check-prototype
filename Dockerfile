# Iceland Trip Check — static prototype served by unprivileged nginx

# Stage 1: run the offline checks; the build fails if they fail
FROM node:22-alpine AS test
WORKDIR /src
COPY check.cjs check-live.cjs ./
COPY dist ./dist
RUN node check.cjs && node check-live.cjs

# Stage 2: serve dist/ only
FROM nginxinc/nginx-unprivileged:1.27-alpine
COPY nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=test /src/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=5s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/healthz >/dev/null || exit 1
