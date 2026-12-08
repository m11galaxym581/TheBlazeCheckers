# The Blaze Checkers — WhatsApp Number Checker & Verification API

[![The Blaze Checkers — WhatsApp Number Checker and Verification API](https://raw.githubusercontent.com/m11galaxym581/TheBlazeCheckers/main/assets/seo/theblaze-checkers-social.png)](https://richxguyy.com)

[![Version](https://img.shields.io/badge/version-v2.0.0-10b981)](https://github.com/m11galaxym581/TheBlazeCheckers/releases)
[![Node.js](https://img.shields.io/badge/node.js-20%2B-339933)](https://nodejs.org/)
[![Docker](https://img.shields.io/badge/docker-ready-2496ed)](https://www.docker.com/)
[![PostgreSQL](https://img.shields.io/badge/postgresql-supported-4169E1)](https://www.postgresql.org/)
[![License](https://img.shields.io/badge/license-see%20COPYRIGHT-lightgrey)](COPYRIGHT.txt)

**Version:** `v2.0.0`

**Default branch:** `main`

**Live hub:** [richxguyy.com](https://richxguyy.com)

**WhatsApp checker:** [ws-checker.richxguyy.com](https://ws-checker.richxguyy.com)

**Service status:** [status.richxguyy.com](https://status.richxguyy.com)

**The Blaze Checkers** is a self-hosted **WhatsApp number checker** and phone
number verification platform. It combines a web dashboard, bulk WhatsApp
checking, a REST API, private WhatsApp nodes, signed webhooks, proxy pooling,
PostgreSQL persistence, and a public service-status portal in one deployable
project.

Use it to verify WhatsApp registration status, automate number checks through a
secure API, manage isolated WhatsApp sessions, process saved lists, and monitor
platform uptime. The repository includes the complete multi-host application plus
standalone branches for each production subdomain.

This is a **web-only application**. It does not include the Telegram bot or
Telegram-specific commands.

## Repository layout

| Branch | Purpose | Primary host |
| --- | --- | --- |
| `main` | Complete shared project and all host integrations | `richxguyy.com` |
| `ws-checker` | Standalone WhatsApp checker application | `ws-checker.richxguyy.com` |
| `api` | Standalone API-only service | `api.richxguyy.com` |
| `status` | Standalone public status portal and API proxy | `status.richxguyy.com` |

Each subdomain branch is self-contained and can be deployed independently. The
`status` branch reads live data from the WS Checker API and does not require its
own database or WhatsApp sessions.

---

## Features

- Browser registration and login with one-time human verification
- Secure password hashing, HTTP-only sessions, CSRF protection, and device-session
  revocation
- WhatsApp node pairing, reconnection, health tracking, and per-user sessions
- Single and batch number checks with bounded queues and resumable jobs
- Saved number lists, scan templates, history, and TXT/CSV exports
- PRO/VIP plans, vouchers, expiry handling, and owner-controlled plan settings
- Primary and secondary API keys with expiry and revocation
- Signed outbound webhooks with SSRF and DNS-rebinding protection
- Private per-user proxy pools with encrypted credentials and sticky node assignment
- Admin console, audit logs, support tickets, maintenance mode, and incident
  management
- Public status page, sampled component uptime, incident history, and RSS feed
- PostgreSQL or file-backed persistence
- Installable PWA shell without caching authenticated pages or API responses

## Common use cases

- Check whether a phone number is registered on WhatsApp
- Verify WhatsApp numbers in bulk from saved lists or CSV/TXT uploads
- Automate WhatsApp number verification with a REST API
- Isolate WhatsApp nodes and sessions per user account
- Route WhatsApp traffic through sticky residential proxies
- Send signed webhook notifications to external systems
- Monitor API, database, web, and WhatsApp-node availability
- Deploy independent hub, checker, and status subdomains from one repository

---

## Architecture

The production Docker image runs three processes:

```text
Browser
   |
   v
Nginx :PORT
   |-- PHP 8.2 pages and routing
   `-- Node.js API on 127.0.0.1:3001
          |-- WhatsApp checker engine
          |-- PostgreSQL or file storage
          `-- WhatsApp session files
```

Nginx is the only public listener. The Node API, PHP-FPM, session files, and
internal health checks are not exposed directly.

---

## Requirements

- Node.js **20+** for local API use; Node.js **22** is recommended
- Docker for the complete Nginx + PHP + Node deployment
- A public HTTPS domain for production
- Optional persistent disk for WhatsApp sessions, jobs, backups, and file storage
- Optional PostgreSQL database for durable cloud storage

---

## Quick start with Docker

```bash
git clone --branch main https://github.com/m11galaxym581/TheBlazeCheckers.git
cd TheBlazeCheckers
cp .env.example .env
```

Edit `.env` and set at least:

```env
NODE_ENV=production
ADMIN_USERNAME=admin
ADMIN_PASSWORD=replace-with-a-long-unique-password
OWNER_ID=1
DATA_DIR=/data
```

Then build and run:

```bash
docker build -t wschecker:webonly .
docker run --rm -p 10000:10000 \
  --env-file .env \
  -v wschecker-data:/data \
  wschecker:webonly
```

Open `http://localhost:10000`.

> On a fresh installation, the owner account is initialized from `OWNER_ID`,
> `ADMIN_USERNAME`, and `ADMIN_PASSWORD`. `ADMIN_PASSWORD` must contain at least
> 8 characters when the owner account does not already exist. Existing owner
> passwords are never overwritten on restart.

For local API-only development:

```bash
npm ci
cp .env.example .env
npm start
```

The Node server defaults to port `9812`. Use the Docker deployment for the full
PHP dashboard and production proxy layer.

---

## Deploy on Render

The repository includes `render.yaml` and a production `Dockerfile`.

1. Create a new Render Blueprint from this repository and select `main`.
2. Set the required environment variables listed below.
3. Attach a persistent disk and set `DATA_DIR` to its mount path, or configure
   `DATABASE_URL` for PostgreSQL persistence.
4. Deploy and open the generated HTTPS URL.

Render supplies `PORT` automatically. Set `TRUST_PROXY=true` when running behind
Render, Nginx, or another trusted reverse proxy.

### Persistent storage

Render's local filesystem is ephemeral unless a disk is attached. Use one of the
following production setups:

| Setup | Application data | WhatsApp sessions and job files |
| --- | --- | --- |
| Persistent disk | File backend in `DATA_DIR` | Stored on the same disk |
| PostgreSQL + disk | PostgreSQL | Session/job files remain on the disk |
| PostgreSQL only | PostgreSQL | Session/job files may be lost on redeploy |

For reliable WhatsApp nodes, use a persistent disk even when PostgreSQL is
enabled.

---

## Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `ADMIN_USERNAME` | Yes | Initial owner login username |
| `ADMIN_PASSWORD` | Yes on first boot | Initial owner password; minimum 8 characters |
| `OWNER_ID` | Yes | Numeric user ID for the root owner account |
| `NODE_ENV` | Production | Set to `production` for Secure cookies and HTTPS-only webhooks |
| `PORT` | Host-set | Public Nginx port; Render injects this automatically |
| `DATA_DIR` | Recommended | Writable directory for sessions, jobs, backups, and file storage |
| `DATABASE_URL` | Recommended | PostgreSQL connection string for durable application data |
| `PGSSLMODE` | Optional | PostgreSQL TLS mode, commonly `require` |
| `TRUST_PROXY` | Behind a proxy | Set to `true` when Nginx/Render is the trusted ingress |
| `WEB_SECRET` | Recommended | Long random secret used for encrypted backups and private proxy credentials |
| `DASHBOARD_URL` | Optional | Public dashboard URL; auto-detected on Render |
| `PROXY_FILE` | Optional | Legacy admin-only file pool used for diagnostics; never assigned to user nodes |
| `PROXY_URL` | Optional | Legacy admin-only single proxy used for diagnostics |
| `CUSTOM_PAIRING_CODE` | Optional | Eight-character alphanumeric WhatsApp pairing code |
| `PAIRING_BRAND` | Optional | Brand label shown during pairing |
| `OWNER_EMAILS` | Optional | Comma-separated owner contact/access addresses |

Generate a strong `WEB_SECRET`:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

If `WEB_SECRET` is omitted, the application creates and persists `.web_secret`
under `DATA_DIR`. Backups encrypted with an old `WEB_SECRET` cannot be restored
after that secret is changed unless the old secret is retained.

### Private user proxies

Users add their own HTTP, HTTPS, SOCKS4, or SOCKS5 proxies from `/my-proxies`
individually, by pasting a bulk list, or by uploading a TXT, CSV, or JSON file.
Accepted string formats include standard URLs (with or without a trailing
slash), bracketed IPv6, `host:port`, `host:port:user:pass`,
`user:pass@host:port`, `host:port@user:pass`, and pipe/comma/semicolon/tab or
whitespace-separated rows. Quoted CSV fields are supported, including passwords
containing delimiters. Scheme-less entries default to HTTP; SOCKS proxies should
use an explicit `socks5://` URL (`socks5h` and `socks4a` aliases are normalized).
JSON files may contain an array of strings or objects with `url`, or
`host/port/username/password/protocol/label` fields.

Every proxy must pass a live HTTPS connectivity test to `web.whatsapp.com`
before it is added; failed proxies are never stored. Bulk requests test up to
50 entries with bounded concurrency, and only working proxies consume a pool
slot. The private pool UI includes search and pagination so large pools remain
readable.

Credentials are encrypted with AES-256-GCM using `WEB_SECRET` before they are
stored, and API responses only return masked endpoints. A WhatsApp node can
only use proxies belonging to its owner; there is no shared-pool fallback and
no cross-user proxy visibility.

Owner-controlled runtime settings in `dynamic_config.json`:

```json
{
  "USER_PROXY_POOL": true,
  "USER_PROXY_LIMIT": 3
}
```

`USER_PROXY_LIMIT` is configurable from 1 to 100. Assignments are sticky per
node and balanced across that user's available proxies. After changing a pool,
reconnect the node from `/sessions`. If a user's pool is empty or disabled, the
node connects directly.

The older `PROXY_FILE` / `PROXY_URL` pool remains available on the admin
`/proxies` page for diagnostics only and is never assigned to user nodes.

---

## First login and roles

1. Start the application with the owner environment variables configured.
2. Open `/login`.
3. Sign in with `ADMIN_USERNAME` and `ADMIN_PASSWORD`.
4. Add a WhatsApp node from `/sessions` and complete pairing from WhatsApp.
5. Create additional users through `/signup` or the admin console.

Roles:

| Role | Capabilities |
| --- | --- |
| User | Checks, sessions, lists, history, API keys, webhooks, tickets |
| PRO/VIP | Higher limits, batch API, secondary API keys |
| Admin | User support, audit, vouchers, proxy and node administration |
| Owner | Owner-only security, plans, backups, feature flags, and system controls |

Administrators cannot reset the root owner's password or perform owner-only
actions.

---

## Main routes

```text
/                Landing page
/login           Sign in
/signup          Create account
/dashboard       Account overview
/checker         Number checker
/sessions        WhatsApp nodes and pairing
/my-proxies      Private WhatsApp proxy pool
/history         Jobs, results, and exports
/lists           Saved number lists
/profile         Profile, API keys, webhooks, and security
/docs            Interactive API documentation
/tickets         Support tickets
/admin           Admin console
/admin-user      User management
/vouchers        Voucher manager
/proxies         Proxy administration and private-pool limits
/audit           Audit logs
/status          Public service status
/status.rss      Status RSS feed
```

Legacy routes are consolidated automatically:

```text
/jobs       -> /history
/webhooks   -> /profile#webhooks
/settings   -> /profile#security
/plans      -> /profile
```

---

## API subdomain

All API endpoints are available through:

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

## REST API

API credentials must be sent in a request header:

```http
Authorization: Bearer YOUR_API_KEY
```

Alternatively:

```http
X-API-Key: YOUR_API_KEY
```

API keys in URL query strings are rejected. Do not append `key`, `token`, or
`api_key` parameters to requests.

### Check one number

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
  "name": "Alice",
  "nameSource": "profile_push_name",
  "username": "alice",
  "about": "Available",
  "statusSetAt": "2026-01-01T00:00:00.000Z",
  "dp": "https://pps.whatsapp.net/...",
  "dpStatus": "available",
  "isBusiness": false,
  "businessStatus": "not_business",
  "businessName": "",
  "verifiedName": "",
  "verifiedLevel": "",
  "category": "",
  "email": "",
  "website": "",
  "websites": [],
  "address": "",
  "description": "",
  "businessHours": { "timezone": "", "config": [] },
  "profileEnriched": true,
  "enrichmentStatus": "attempted",
  "enrichedAt": "2026-12-08T03:30:00.000Z"
}
```

Profile enrichment is enabled by default. WhatsApp does not expose a personal
display name, bio, or DP for every number; unavailable fields are returned as
empty strings/arrays plus an explicit status instead of being fabricated.
```

### Batch check

```bash
curl -X POST "https://api.richxguyy.com/api/ws/v1/batch-check" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer YOUR_API_KEY" \
  -d '{"numbers":["919999999999","918888888888"]}'
```

Batch requests accept up to 100 numbers and enrich profiles by default. Send
`"enrich": false` for registration-only validation when throughput matters more
than metadata. The API requires an active PRO/VIP subscription and at least one
connected WhatsApp node.

The interactive `/docs` page provides live examples for cURL, Node.js, Python,
and PHP.

### Public status API

```bash
curl https://api.richxguyy.com/api/public-status
```

The response includes:

- Overall platform status and maintenance state
- Web, API, database, and WhatsApp-node component states
- Sampled uptime observations and daily history
- Active and recent incidents
- Storage backend and durability information
- Last backup timestamp

Status responses are dynamic and served with `Cache-Control: no-store`.

---

## Webhooks

Configure a webhook URL from `/profile`. Deliveries are JSON `POST` requests with
the following headers:

```http
Content-Type: application/json
X-Blaze-Timestamp: 1700000000
X-Blaze-Signature: sha256=HEX_HMAC_SHA256
```

The signature is calculated over the timestamp and raw request body:

```javascript
const signature = crypto
  .createHmac("sha256", webhookSecret)
  .update(`${timestamp}.${rawBody}`)
  .digest("hex");
```

Webhook protections include:

- HTTPS required in production
- Public IPv4/IPv6 destinations only
- Private, loopback, link-local, reserved, and mapped addresses blocked
- DNS answers revalidated at connection time
- Redirects are not followed
- Request timeout and response-size limits
- Optional timestamped HMAC signature

---

## Storage and backups

### PostgreSQL

When `DATABASE_URL` is configured, application state is stored in the `app_state`
table as JSONB. The table is created automatically. Existing file data is imported
once when PostgreSQL is first initialized.

If PostgreSQL is unavailable, the application falls back to file storage and logs
a warning. Check the startup logs and `/api/public-status` storage fields after
deployment.

### File backend

Without `DATABASE_URL`, application data is stored in `DATA_DIR` (or the project
directory for local development).

Important files and directories:

```text
users.json              Application database for the file backend
.web_secret             Persisted web/backup secret when WEB_SECRET is unset
dynamic_config.json     Runtime limits, proxy, webhook, and checker settings
job_state/              Resumable job state
tmp_results/            Temporary export files
session_*/              WhatsApp session data
backups/                Encrypted backup files
```

### Encrypted backups

Owners can create, schedule, list, and restore encrypted backups from the admin
console. Backup encryption uses `WEB_SECRET`; restore verifies database integrity
and preserves the active authentication secret.

---

## Security model

- Passwords are hashed with scrypt and unique salts.
- Authentication uses signed, HTTP-only, SameSite cookies with an independent
  persisted authentication secret.
- Browser mutations require CSRF protection.
- Login and registration are rate-limited and require human verification.
- Device sessions are persisted and can be revoked server-side; revocation
  survives restarts.
- Owner and admin permissions are enforced on the server, not only in the UI.
- Admin API responses redact password hashes, API keys, and webhook secrets.
- API keys are accepted only through headers.
- Nginx never logs query strings or referrers and rejects legacy query-key
  parameters before proxying.
- Webhooks use DNS/IP validation, pinned connection checks, HTTPS, signatures,
  and hard timeouts.
- The service worker does not cache authenticated HTML, API responses, or user
  data.
- Production responses include CSP, HSTS, frame protection, MIME-sniffing
  protection, permissions policy, and a restrictive referrer policy.

---

## Status and incidents

`/status` displays live component health, sampled uptime, daily history, and
incident updates. Health is sampled every 60 seconds when the public status
endpoint is requested and periodically by the server.

When no WhatsApp node is connected after startup warm-up, the application can
open an automatic node incident. The incident resolves when a node reconnects.
Users can reconnect their node from `/sessions`.

RSS feed:

```text
/status.rss
```

---

## Upgrading from an older build

1. Back up the database and WhatsApp session directory.
2. Deploy the new image with the same `DATA_DIR` and/or `DATABASE_URL`.
3. Keep the existing `WEB_SECRET` if you need to restore older encrypted backups.
4. Expect existing browser sessions to be invalidated once when the independent
   authentication secret is introduced; sign in again.
5. Rotate any API keys that were previously sent in URL query strings.
6. Re-pair WhatsApp nodes from `/sessions` if they report logged out.
7. Purge any CDN cache and verify `/api/public-status`, `/status.rss`, and the
   login page.

---

## Validation

Run the complete local test suite:

```bash
npm test
```

The suite covers:

- PostgreSQL bridge and file fallback
- Authentication and authorization remediation
- Persisted sessions and logout revocation
- Admin response redaction
- Webhook SSRF/DNS/IPv6 protections
- Service-worker cache safety
- Query-secret and proxy-log protections

Syntax checks:

```bash
node --check web_server.js
node --check database.js
node --check index.js
node --check sw.js
```

Production health check:

```bash
curl --fail https://api.richxguyy.com/api/public-status
```

---

## Troubleshooting

### Login fails after upgrading

Clear cookies for the dashboard domain and sign in again. The security upgrade
intentionally invalidates old sessions. Confirm server time is correct and that
the configured owner/user password is unchanged.

### No WhatsApp nodes available

Open `/sessions`, reconnect the node, and complete WhatsApp pairing. Confirm the
session directory is on persistent storage. Check `/status` for the node component
state and any automatic incident.

### PostgreSQL is not being used

Confirm `DATABASE_URL` is set and reachable. Check startup logs for
`Storage backend: postgres` and inspect the `storage` object returned by
`/api/public-status`. If PostgreSQL initialization fails, the app falls back to
file storage.

### API returns HTTP 400 for a query key

This is expected. Move the key from the URL into `Authorization: Bearer ...` or
`X-API-Key`. Rotate any key that has already appeared in a URL or log.

### Webhook test is rejected

Use a public HTTPS URL in production. Private, loopback, link-local, reserved,
and IPv4-mapped private destinations are intentionally blocked.

### Proxy is not used

Add a proxy from `/my-proxies`, make sure the owner has enabled
`USER_PROXY_POOL`, and reconnect the WhatsApp node from `/sessions`. Single,
bulk, and file additions all run a WhatsApp connectivity test first; a failed
test means the proxy is not added. If the user has no proxy, the node connects
directly. The legacy admin file pool is not used as a fallback.

---

## Frequently asked questions

### Is The Blaze Checkers a WhatsApp number checker?

Yes. It checks WhatsApp registration status for individual numbers and bulk
lists, with optional business-profile, status, and profile-picture data when
available.

### Does the project include a WhatsApp verification API?

Yes. The `/api/ws/v1/check` and `/api/ws/v1/batch-check` endpoints provide REST access
with header-based API-key authentication. The batch endpoint accepts up to 100
numbers per request.

### Can each subdomain be deployed separately?

Yes. The `ws-checker` branch is a standalone checker application, while the
`status` branch is a standalone public status portal. The `main` branch contains
the complete multi-host project.

### Does the status portal need PostgreSQL or WhatsApp sessions?

No. The status branch renders data from the WS Checker API and does not require
its own database, WhatsApp node, or persistent disk.

### Are API keys accepted in URL query strings?

No. API keys must be sent in the `Authorization: Bearer` or `X-API-Key` header.
Legacy query-string credentials are rejected before proxying and are omitted from
logs.

### Is this a Telegram bot?

No. This repository is the web-only application. It does not include Telegram bot
commands or Telegram-specific authentication flows.

### What security controls are included?

scrypt password hashing, HTTP-only sessions, CSRF protection, persisted session
revocation, owner/admin authorization, secret-safe admin responses, SSRF-safe
webhooks, header-only API keys, query-free logs, and production security headers.

## Repository SEO and discoverability

Repository metadata, GitHub topics, semantic README structure, branch documentation,
and the social sharing banner are maintained for discoverability. The keyword and
search-intent map is documented in [`docs/SEO.md`](docs/SEO.md).

## License

See [COPYRIGHT.txt](COPYRIGHT.txt).
