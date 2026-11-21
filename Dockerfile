FROM node:22-alpine
# Thai + Latin fonts used when generating PDF reports
RUN apk add --no-cache font-noto font-noto-thai
ENV NODE_ENV=production
WORKDIR /app
COPY backend/package*.json ./backend/
RUN cd backend && npm ci --omit=dev
COPY backend/ ./backend/
COPY frontend/ ./frontend/
WORKDIR /app/backend
RUN mkdir -p uploads
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=40s --retries=3 \
  CMD wget -qO- "http://127.0.0.1:${PORT:-3000}/api/health" >/dev/null || exit 1
# Run node directly (not via npm) so SIGTERM from `docker stop` reaches the app and it can shut down cleanly
CMD ["node", "server.js"]
