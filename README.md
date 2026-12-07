# The Blaze Checkers — Public Service Status & Uptime Portal

[![The Blaze Checkers public service status and uptime portal](https://raw.githubusercontent.com/m11galaxym581/TheBlazeCheckers/status/assets/seo/theblaze-checkers-social.png)](https://status.richxguyy.com)

[![Version](https://img.shields.io/badge/version-v2.0.0-10b981)](https://github.com/m11galaxym581/TheBlazeCheckers/releases)
[![Node.js](https://img.shields.io/badge/node.js-20%2B-339933)](https://nodejs.org/)
[![Docker](https://img.shields.io/badge/docker-ready-2496ed)](https://www.docker.com/)
[![RSS](https://img.shields.io/badge/rss-f26522)](https://status.richxguyy.com/status.rss)
[![License](https://img.shields.io/badge/license-see%20COPYRIGHT-lightgrey)](COPYRIGHT.txt)

**Version:** `v2.0.0`

**Branch:** `status`

**Host:** [status.richxguyy.com](https://status.richxguyy.com)

This branch is the standalone **public service status portal** for The Blaze
Checkers. It renders live platform health, sampled uptime, daily history,
incident updates, and an RSS feed for the WhatsApp checker API, web application,
database, and execution nodes.

The status portal is a lightweight PHP and Node.js service. It does not contain
the WhatsApp checker engine, user database, WhatsApp sessions, or persistent
storage requirements.

The portal reads live data from the WS Checker API:

```text
https://api.richxguyy.com/api/public-status
```

## Related branches

- [`main`](https://github.com/m11galaxym581/TheBlazeCheckers/tree/main) — complete
  multi-host project
- [`ws-checker`](https://github.com/m11galaxym581/TheBlazeCheckers/tree/ws-checker) —
  standalone WhatsApp checker application
- [`api`](https://github.com/m11galaxym581/TheBlazeCheckers/tree/api) — standalone
  API gateway

## Architecture

```text
Browser
   |
   v
Nginx + PHP status page
   |
   +-- /api/* -> local Node proxy -> WS Checker API
   `-- /status.rss -> PHP RSS renderer
```

The Node proxy forwards only `/api/*` requests to the configured API gateway.
The upstream host is fixed by `WS_STATUS_UPSTREAM`; request input cannot change
the destination.

## Requirements

- Docker
- Node.js 20+ for local development
- Public HTTPS domain
- Network access to the WS Checker API

No PostgreSQL database, WhatsApp session, or persistent disk is required.

## Local run

```bash
git clone --branch status https://github.com/m11galaxym581/TheBlazeCheckers.git
cd TheBlazeCheckers
cp .env.example .env
npm start
```

The API proxy listens on `127.0.0.1:3001`. Use the Docker image below for the full
Nginx + PHP portal.

## Docker deployment

```bash
docker build -t theblaze-status .
docker run --rm -p 10000:10000 \
  --env-file .env \
  theblaze-status
```

Open `http://localhost:10000`.

## Environment variables

| Variable | Default | Description |
| --- | --- | --- |
| `PORT` | `10000` in Docker | Public Nginx port |
| `NODE_ENV` | `production` | Runtime mode |
| `TRUST_PROXY` | `true` | Trust Render/Nginx proxy headers |
| `WS_STATUS_UPSTREAM` | `https://api.richxguyy.com` | Fixed status/API upstream |

The internal Node proxy uses `NODE_API_HOST=127.0.0.1` and `NODE_API_PORT=3001`,
set automatically by the container entrypoint.

## Routes

| Route | Purpose |
| --- | --- |
| `/` | Public status dashboard |
| `/status` | Redirects to `/` |
| `/status.rss` | RSS feed generated from current incidents |
| `/api/public-status` | Proxied live status payload |
| `/api/*` | Authenticated/admin API proxy for incident controls |
| `/healthz` | Internal proxy health check |

WS Checker links such as `/login`, `/sessions`, and `/tickets` redirect to
`https://ws-checker.richxguyy.com`.

## Status data

The upstream payload provides:

- Overall platform status
- Web, API, database, and WhatsApp-node component states
- Sampled uptime observations and daily history
- Active and recent incidents
- Storage durability information
- Last backup timestamp

The page refreshes live data every 15 seconds while visible. API and HTML
responses are not cached.

## Security

- Fixed upstream prevents arbitrary proxy destinations
- Request body limit of 1 MB
- 20-second upstream timeout
- Query strings and referrers are omitted from access logs
- Legacy query-key parameters are rejected before proxying
- Production security headers are applied by Nginx
- The service worker does not cache authenticated pages or API responses

## Validation

```bash
npm test
node --check index.js
php -l php/router.php
php -l php/pages/status.php
php -l php/pages/status_rss.php
```

Health check:

```bash
curl --fail http://localhost:10000/healthz
curl --fail http://localhost:10000/api/public-status
```

## Deployment notes

1. Deploy this branch as a separate Render service.
2. Add the custom domain `status.richxguyy.com`.
3. Keep `WS_STATUS_UPSTREAM` pointed at the WS Checker API.
4. Verify `/`, `/status.rss`, and `/api/public-status`.
5. Purge the CDN cache after deployment if old assets remain visible.

## Frequently asked questions

### What does this status portal monitor?

The web application, verification API, database/persistence layer, and WhatsApp
execution nodes used by The Blaze Checkers.

### Does this branch need a database?

No. It reads live status data from the WS Checker API and does not require
PostgreSQL, WhatsApp sessions, or a persistent disk.

### How often does the page refresh?

The dashboard refreshes visible status data every 15 seconds and also supports a
manual refresh. Uptime observations are sampled and stored by the WS Checker
backend.

### Is an RSS feed available?

Yes. The feed is available at `https://status.richxguyy.com/status.rss`.

### Can the status portal change the upstream API destination?

No. The upstream is fixed by `WS_STATUS_UPSTREAM`. Request parameters cannot
select an arbitrary proxy destination.

## Repository SEO and discoverability

The keyword and search-intent map for this branch is documented in
[`docs/SEO.md`](docs/SEO.md). For the complete WhatsApp checker project, see the
[`main` branch](https://github.com/m11galaxym581/TheBlazeCheckers/tree/main) or the
standalone [`ws-checker` branch](https://github.com/m11galaxym581/TheBlazeCheckers/tree/ws-checker).

## License

See [COPYRIGHT.txt](COPYRIGHT.txt).
