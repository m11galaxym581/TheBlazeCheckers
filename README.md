# The Blaze Checkers — WhatsApp Verification API Gateway

[![The Blaze Checkers WhatsApp verification API](https://raw.githubusercontent.com/m11galaxym581/TheBlazeCheckers/api/assets/seo/theblaze-checkers-social.png)](https://api.richxguyy.com)

[![Version](https://img.shields.io/badge/version-v2.0.0-10b981)](https://github.com/m11galaxym581/TheBlazeCheckers/releases)
[![Node.js](https://img.shields.io/badge/node.js-20%2B-339933)](https://nodejs.org/)
[![Docker](https://img.shields.io/badge/docker-ready-2496ed)](https://www.docker.com/)
[![REST API](https://img.shields.io/badge/rest-api-10b981)](https://api.richxguyy.com/api/public-status)
[![License](https://img.shields.io/badge/license-see%20COPYRIGHT-lightgrey)](COPYRIGHT.txt)

**Version:** `v2.0.0`

**Branch:** `api`

**Host:** [api.richxguyy.com](https://api.richxguyy.com)

This branch is the standalone **WhatsApp verification API gateway** for The Blaze
Checkers. It exposes every existing WS Checker endpoint through a clean API
subdomain while keeping the `/api` path prefix.

```text
https://api.richxguyy.com/api/ws/v1/check
https://api.richxguyy.com/api/ws/v1/batch-check
https://api.richxguyy.com/api/public-status
https://api.richxguyy.com/healthz
```

The gateway forwards requests to the WS Checker application, so API keys, users,
WhatsApp nodes, jobs, webhooks, and status data remain in one shared system. It
does not run a second checker engine or maintain a separate database.

## Related branches

- [`main`](https://github.com/m11galaxym581/TheBlazeCheckers/tree/main) — complete
  multi-host project
- [`ws-checker`](https://github.com/m11galaxym581/TheBlazeCheckers/tree/ws-checker) —
  standalone WhatsApp checker application
- [`status`](https://github.com/m11galaxym581/TheBlazeCheckers/tree/status) —
  standalone public status portal

## Architecture

```text
API client
   |
   v
api.richxguyy.com
   |
   v
Nginx -> Node.js API gateway
   |
   v
https://ws-checker.richxguyy.com/api/*
```

The upstream is fixed by `WS_API_UPSTREAM`. Request parameters cannot select an
arbitrary destination.

## Requirements

- Docker
- Node.js 20+ for local development
- Public HTTPS domain
- Network access to the WS Checker application

No PostgreSQL database, WhatsApp session, or persistent disk is required for the
gateway itself.

## Local run

```bash
git clone --branch api https://github.com/m11galaxym581/TheBlazeCheckers.git
cd TheBlazeCheckers
cp .env.example .env
npm start
```

The gateway listens on `127.0.0.1:3001`. Use Docker for the complete Nginx + Node
deployment.

## Docker deployment

```bash
docker build -t theblaze-checkers-api .
docker run --rm -p 10000:10000 \
  --env-file .env \
  theblaze-checkers-api
```

Open `http://localhost:10000`.

## Environment variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `10000` in Docker | Public Nginx port |
| `NODE_ENV` | `production` | Runtime mode |
| `TRUST_PROXY` | `true` | Trust Render/Nginx proxy headers |
| `WS_API_UPSTREAM` | `https://ws-checker.richxguyy.com` | Fixed WS Checker upstream |

The internal gateway uses `NODE_API_HOST=127.0.0.1` and `NODE_API_PORT=3001`, set
automatically by the container entrypoint.

## Authentication

API keys are accepted only in headers:

```http
Authorization: Bearer YOUR_API_KEY
```

or:

```http
X-API-Key: YOUR_API_KEY
```

Do not place API keys in URL query strings. Requests containing `key`, `token`, or
`api_key` query parameters are rejected before proxying.

## Single WhatsApp number check

```bash
curl "https://api.richxguyy.com/api/ws/v1/check?number=919999999999" \
  -H "Authorization: Bearer YOUR_API_KEY"
```

Example response:

```json
{
  "ok": true,
  "number": "919999999999",
  "exists": true,
  "isBusiness": false,
  "category": "N/A",
  "about": "N/A",
  "dp": "No DP"
}
```

## Batch WhatsApp number check

```bash
curl -X POST "https://api.richxguyy.com/api/ws/v1/batch-check" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -d '{"numbers":["919999999999","918888888888"]}'
```

Batch requests accept up to 100 numbers and require an active PRO/VIP
subscription plus at least one connected WhatsApp node.

## Public status endpoint

```bash
curl --fail https://api.richxguyy.com/api/public-status
```

The response includes platform status, component health, sampled uptime, incident
history, storage durability, and the last backup timestamp.

## Other endpoints

All existing `/api/*` routes are forwarded, including authentication, account,
session, job, list, admin, webhook, backup, and status endpoints. Browser sessions
and CSRF headers are preserved for same-site requests.

## Same-service alternative

If you do not want a separate gateway deployment, add `api.richxguyy.com` as a
custom domain on the existing WS Checker service. The `main` and `ws-checker`
branches include an Nginx API host block that routes `/api/*` directly to Node.

## Security

- Fixed upstream prevents arbitrary proxy destinations
- Header-only API-key authentication
- Early rejection of query-string credentials
- Query-free and referrer-free access logs
- 15 MB request-body limit
- 30-second gateway timeout and 240-second Nginx timeout
- Production security headers from Nginx
- No caching of API responses

## Validation

```bash
npm test
node --check index.js
bash -n docker/entrypoint.sh
```

Health check:

```bash
curl --fail https://api.richxguyy.com/healthz
curl --fail https://api.richxguyy.com/api/public-status
```

## Deployment notes

1. Deploy this branch as a separate Render service.
2. Add the custom domain `api.richxguyy.com`.
3. Keep `WS_API_UPSTREAM` pointed at the WS Checker application.
4. Verify `/healthz`, `/api/public-status`, and an authenticated v1 request.
5. Purge the CDN cache after deployment if old responses remain visible.

## Repository SEO

The keyword and search-intent map is documented in [`docs/SEO.md`](docs/SEO.md).

## License

See [COPYRIGHT.txt](COPYRIGHT.txt).
