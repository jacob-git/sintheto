FROM node:22-alpine

WORKDIR /app

COPY server.mjs ./

# Install the released Sintheto runtime (pin a specific version in production).
RUN npm install --no-save --no-audit --no-fund @pallattu/sintheto@latest \
  && mkdir -p /data/releases /data/records /data/audit \
  && chown -R node:node /app /data

USER node

ENV NODE_ENV=production \
    PORT=3000 \
    HOST=0.0.0.0 \
    SINTHETO_RELEASE_DIR=/data/releases \
    SINTHETO_DATA_DIR=/data/records \
    SINTHETO_AUDIT_DIR=/data/audit

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 3000) + '/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.mjs"]
