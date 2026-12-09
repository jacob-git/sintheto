# Production self-hosting starter kit

Deploy one hardened Sintheto runtime serving managed JSON releases behind a TLS reverse proxy with `/healthz` checks, hash-chained production audit logs, and read-only preflight upgrade checks.

## Files

- `server.mjs`: Minimal Node.js 22 host runner that mounts Sintheto with `publicOrigin`, `createIncidentMonitor` (`GET /healthz`), `createProductionAudit`, and `releaseDefinitions`.
- `Dockerfile`: Non-root Alpine Node 22 container image with `/healthz` health check.
- `compose.yaml`: Docker Compose stack running Sintheto (read-only root filesystem, bounded memory/CPU, persistent release/record/audit volumes) behind Caddy for automatic HTTPS.
- `Caddyfile`: Reverse proxy configuration forwarding `{$SINTHETO_DOMAIN}` to Sintheto.
- `upgrade.sh`: Safe upgrade helper that runs `sintheto check-upgrade` before rolling the container.

## Quick start

1. Publish your app blueprints into `./data/releases` (and create `./data/records` and `./data/audit`):

   ```sh
   mkdir -p ./data/releases ./data/records ./data/audit
   npx @pallattu/sintheto publish ../../apps --release-dir ./data/releases --data-dir ./data/records
   ```

2. Set your domain and launch the stack:

   ```sh
   SINTHETO_DOMAIN=ops.example.com docker compose up -d --build
   ```

3. For zero-surprise upgrades when updating Sintheto versions, run:

   ```sh
   ./upgrade.sh
   ```

## Authentication note

This starter kit enforces `Host` and `Origin` boundaries (`publicOrigin`), incident health monitoring, and release integrity. Before exposing confidential internal workflows on a shared network, plug in your organization's identity provider via `authenticate` using [host sessions](../../docs/host-sessions.md).
