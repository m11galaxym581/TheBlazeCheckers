# WS Checker — Standalone WhatsApp Number Checker & Verification API

[![WS Checker — standalone WhatsApp number checker and verification API](https://raw.githubusercontent.com/m11galaxym581/TheBlazeCheckers/ws-checker/assets/seo/theblaze-checkers-social.png)](https://ws-checker.richxguyy.com)

[![Version](https://img.shields.io/badge/version-v2.0.0-10b981)](https://github.com/m11galaxym581/TheBlazeCheckers/releases)
[![Node.js](https://img.shields.io/badge/node.js-20%2B-339933)](https://nodejs.org/)
[![Docker](https://img.shields.io/badge/docker-ready-2496ed)](https://www.docker.com/)
[![PostgreSQL](https://img.shields.io/badge/postgresql-supported-4169E1)](https://www.postgresql.org/)
[![License](https://img.shields.io/badge/license-see%20COPYRIGHT-lightgrey)](COPYRIGHT.txt)

**Version:** `v2.0.0`

**Branch:** `ws-checker`

**Host:** [ws-checker.richxguyy.com](https://ws-checker.richxguyy.com)

This branch is the self-contained **WhatsApp number checker** and phone number
verification application. It includes the account dashboard, WhatsApp node
management, bulk checker engine, REST API, signed webhooks, proxy pool,
administration tools, and the public status API consumed by the separate status
portal.

Deploy this branch when you need a standalone WhatsApp checking platform for
`ws-checker.richxguyy.com`. Hub pages and the rendered status portal are
intentionally excluded. `/status` and `/status.rss` redirect to
`https://status.richxguyy.com`.

## Related branches

- [`main`](https://github.com/m11galaxym581/TheBlazeCheckers/tree/main) — complete
  multi-host project
- [`api`](https://github.com/m11galaxym581/TheBlazeCheckers/tree/api) — standalone
  API-only service
- [`status`](https://github.com/m11galaxym581/TheBlazeCheckers/tree/status) —
  standalone public status portal

## Requirements

- Node.js 20+ (22 recommended)
- Docker for the complete Nginx + PHP + Node deployment
- Public HTTPS domain
- Persistent disk for WhatsApp sessions, jobs, backups, and file storage
- Optional PostgreSQL for durable application data

## Docker deployment

```bash
git clone --branch ws-checker https://github.com/m11galaxym581/TheBlazeCheckers.git
cd TheBlazeCheckers
cp .env.example .env
```

Configure `.env`:

```env
NODE_ENV=production
ADMIN_USERNAME=admin
ADMIN_PASSWORD=replace-with-a-long-unique-password
OWNER_ID=1
DATA_DIR=/data
TRUST_PROXY=true
```

Build and run:

```bash
docker build -t wschecker:ws-checker .
docker run --rm -p 10000:10000 \
  --env-file .env \
  -v wschecker-data:/data \
  wschecker:ws-checker
```

For local API development:

```bash
npm ci
npm start
```

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `ADMIN_USERNAME` | Yes | Initial owner login username |
| `ADMIN_PASSWORD` | First boot | Initial owner password; minimum 8 characters |
| `OWNER_ID` | Yes | Numeric root-owner user ID |
| `NODE_ENV` | Production | Set to `production` |
| `PORT` | Host-set | Public Nginx port; Render injects it |
| `DATA_DIR` | Recommended | Persistent data directory |
| `DATABASE_URL` | Recommended | PostgreSQL connection string |
| `TRUST_PROXY` | Behind proxy | Set to `true` for Nginx/Render |
| `WEB_SECRET` | Recommended | Long random backup-encryption secret |
| `DASHBOARD_URL` | Optional | Public dashboard URL |
| `PROXY_FILE` | Optional | Proxy list path |
| `PROXY_URL` | Optional | Single proxy URL |
| `CUSTOM_PAIRING_CODE` | Optional | Eight-character pairing code |
| `PAIRING_BRAND` | Optional | Pairing brand label |
| `OWNER_EMAILS` | Optional | Comma-separated owner addresses |

Generate `WEB_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## Main routes

```text
/
/login
/signup
/dashboard
/checker
/sessions
/history
/lists
/profile
/docs
/tickets
/admin
/admin-user
/vouchers
/proxies
/audit
```

Legacy paths:

```text
/jobs       -> /history
/webhooks   -> /profile#webhooks
/settings   -> /profile#security
/plans      -> /profile
/status     -> https://status.richxguyy.com/
/status.rss -> https://status.richxguyy.com/status.rss
```

## API subdomain

All endpoints keep the `/api` prefix and are available through:

```text
https://api.richxguyy.com/api/*
```

The `/api` prefix is intentionally retained, so existing integrations only need
to change the hostname. The API host is supported in two deployment modes:

- **Same-service host alias:** add `api.richxguyy.com` as a custom domain on the
  existing WS Checker service. The included Nginx API server block routes only
  `/api/*` and `/healthz` to Node.
- **Standalone API deployment:** deploy the [`api` branch](https://github.com/m11galaxym581/TheBlazeCheckers/tree/api)
  as a separate API-only service and point `api.richxguyy.com` to it.

Browser pages use the same origin automatically. PHP pages expose it as
`window.WS_API_BASE_URL`, and the legacy single-page app uses the equivalent
`WS_API_BASE_URL` constant. Credentialed cross-origin requests are limited to
the project web, status, API, and Render hosts. Additional trusted origins can
be added with the comma-separated `CORS_ALLOWED_ORIGINS` environment variable;
do not use `*` in production.

Examples:

```text
https://api.richxguyy.com/api/ws/v1/check
https://api.richxguyy.com/api/ws/v1/batch-check
https://api.richxguyy.com/api/public-status
https://api.richxguyy.com/healthz
```

## API

Send API keys only in headers:

```http
Authorization: Bearer YOUR_API_KEY
```

or:

```http
X-API-Key: YOUR_API_KEY
```

Single check:

```bash
curl "https://api.richxguyy.com/api/ws/v1/check?number=919999999999" \
  -H "Authorization: Bearer YOUR_API_KEY"
```

Batch check:

```bash
curl -X POST "https://api.richxguyy.com/api/ws/v1/batch-check" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -d '{"numbers":["919999999999","918888888888"]}'
```

The API requires PRO/VIP and at least one connected WhatsApp node. Query-string
API keys are rejected before proxying.

The standalone status portal reads:

```text
GET https://api.richxguyy.com/api/public-status
```

## WhatsApp nodes

1. Sign in and open `/sessions`.
2. Add a node and request a pairing code.
3. Link the code from WhatsApp.
4. Wait for the node to report `Connected`.
5. Run a small verification batch.

Keep `DATA_DIR` on persistent storage. Without it, session files may be lost on
redeploy.

## Storage

- With `DATABASE_URL`: application state is stored in PostgreSQL.
- Without it: application state uses `users.json` under `DATA_DIR`.
- WhatsApp sessions, job state, temporary results, and encrypted backups remain
  files and require a persistent disk.

## Security

- scrypt password hashing
- HTTP-only SameSite sessions and CSRF protection
- Independent persisted authentication secret
- Server-side device-session revocation that survives restarts
- Owner/admin authorization enforced in the backend
- Admin responses redact password hashes, API keys, and webhook secrets
- Header-only API authentication
- Query-free access logs and early rejection of query credentials
- SSRF/DNS-rebinding-safe signed webhooks
- No authenticated page or API caching in the service worker
- Production security headers from Nginx

## Validation

```bash
npm test
node --check web_server.js
node --check database.js
node --check index.js
node --check sw.js
php -l php/router.php
```

Health check:

```bash
curl --fail https://api.richxguyy.com/api/public-status
```

## Upgrade notes

- Existing sessions are invalidated once when the independent auth secret is
  introduced; users must sign in again.
- Rotate API keys that were previously sent in URL query strings.
- Re-pair WhatsApp nodes from `/sessions` if they report logged out.
- Keep the same `WEB_SECRET` when restoring older encrypted backups.

## Frequently asked questions

### What does this branch include?

The standalone WhatsApp number checker, bulk verification workflow, private
WhatsApp nodes, REST API, webhooks, proxy pool, administration tools, and the
public status API.

### What is intentionally excluded?

The hub landing pages and rendered public status portal. Those are available in
the `main` and `status` branches.

### Does the WhatsApp API require a PRO/VIP plan?

Yes. The `/api/ws/v1/check` and `/api/ws/v1/batch-check` endpoints require an active
PRO/VIP subscription and at least one connected WhatsApp node.

### How are API keys authenticated?

API keys are accepted only through `Authorization: Bearer` or `X-API-Key`
headers. Query-string credentials are rejected.

### Can this branch be deployed independently?

Yes. It has its own Docker image, environment configuration, database, WhatsApp
sessions, and custom domain.

## Repository SEO and discoverability

The keyword and search-intent map for this branch is documented in
[`docs/SEO.md`](docs/SEO.md). The complete project overview is available on the
[`main` branch](https://github.com/m11galaxym581/TheBlazeCheckers/tree/main).

## License

See [COPYRIGHT.txt](COPYRIGHT.txt).
