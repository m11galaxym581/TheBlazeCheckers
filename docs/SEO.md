# Repository SEO and Discoverability Guide

This document defines the search and discoverability strategy for
[`m11galaxym581/TheBlazeCheckers`](https://github.com/m11galaxym581/TheBlazeCheckers).
It is intended for repository maintainers and covers GitHub search, README
semantics, branch positioning, and social sharing.

## Primary keywords

Use these naturally in the repository description, README introduction, and
relevant documentation:

- The Blaze Checkers
- WhatsApp number checker
- WhatsApp verification API
- phone number verification
- bulk WhatsApp checker
- self-hosted WhatsApp checker

## Secondary keywords

Use these in feature descriptions, deployment sections, and technical docs:

- WhatsApp REST API
- WhatsApp checker dashboard
- Node.js WhatsApp checker
- PHP web dashboard
- Docker self-hosted checker
- PostgreSQL application state
- WhatsApp node management
- signed webhooks
- proxy pool for WhatsApp
- public status page
- incident history and RSS
- header-based API keys

## Search-intent map

| Search intent | Recommended landing content | Repository location |
| --- | --- | --- |
| Learn what the project does | Clear H1 and two-paragraph summary | Root `README.md` |
| Verify one WhatsApp number | Single-check API example | `README.md` → REST API |
| Verify numbers in bulk | Batch API and saved-list workflow | `README.md` → REST API / Features |
| Self-host the checker | Docker and environment setup | `README.md` → Quick start |
| Deploy on Render | Blueprint and persistent-storage guidance | `README.md` → Deploy on Render |
| Integrate external systems | Webhook signature and SSRF documentation | `README.md` → Webhooks |
| Check service health | Status portal and RSS links | `README.md` → Status and incidents |
| Deploy only one subdomain | Standalone branch explanation | Branch READMEs |
| Evaluate security | Security model and upgrade notes | `README.md` → Security model |
| Troubleshoot deployment | Focused troubleshooting answers | `README.md` → Troubleshooting |

## GitHub repository metadata

Recommended repository description:

> Self-hosted WhatsApp number checker and verification API with dashboard, bulk checks, nodes, webhooks, proxies, PostgreSQL, and public status portal.

Recommended homepage:

> https://richxguyy.com

Recommended GitHub topics:

```text
whatsapp
whatsapp-checker
whatsapp-api
phone-number-verification
number-checker
bulk-whatsapp-checker
self-hosted
rest-api
nodejs
php
docker
postgresql
web-dashboard
webhooks
proxy-pool
pwa
```

Topics should be reviewed periodically and kept relevant. Avoid unrelated tags,
repeated phrases, or misleading claims.

## Branch positioning

| Branch | Primary search intent | Recommended title |
| --- | --- | --- |
| `main` | Complete project overview | The Blaze Checkers — WhatsApp Number Checker & Verification API |
| `ws-checker` | Standalone checker deployment | WS Checker — Standalone WhatsApp Number Checker |
| `api` | Standalone API deployment | The Blaze Checkers — WhatsApp Verification API |
| `status` | Public status and uptime | The Blaze Checkers — Public Service Status Portal |

Each branch README should link back to the default branch and to the other
standalone branch so visitors can navigate the full project.

## README structure

The default-branch README should maintain:

1. A descriptive H1 containing the project name and primary offering.
2. A social banner with alt text.
3. Technology/version badges.
4. Live production links.
5. A concise summary using natural primary keywords.
6. A branch/deployment table.
7. Feature and use-case sections.
8. Architecture, requirements, and setup instructions.
9. API and webhook examples.
10. Security, status, troubleshooting, FAQ, and license sections.

Use semantic headings, short paragraphs, tables, and code examples. Do not repeat
keywords unnaturally or add hidden text.

## Social sharing

The repository includes a 1280×640 social banner:

```text
assets/seo/theblaze-checkers-social.png
```

Recommended raw image URL:

```text
https://raw.githubusercontent.com/m11galaxym581/TheBlazeCheckers/main/assets/seo/theblaze-checkers-social.png
```

Recommended social copy:

> The Blaze Checkers is a self-hosted WhatsApp number checker and verification
> API with a web dashboard, bulk checks, private nodes, signed webhooks, proxy
> pooling, PostgreSQL persistence, and a public status portal.

## Internal linking

Keep links between:

- Default branch and standalone branches
- Live hub, checker, and status sites
- README and `docs/SEO.md`
- API examples and interactive docs
- Security documentation and troubleshooting

Use descriptive anchor text such as “WhatsApp verification API” rather than
“click here.”

## Maintenance checklist

- [ ] Repository description includes the primary offering.
- [ ] Homepage points to the live hub.
- [ ] GitHub topics are current and relevant.
- [ ] Default branch is `main`.
- [ ] README H1 and introduction match the project.
- [ ] Social banner exists and has descriptive alt text.
- [ ] Branch READMEs cross-link to the default branch.
- [ ] API examples use header authentication only.
- [ ] No secrets, tokens, or private user data appear in docs.
- [ ] Claims about features match the deployed code.
- [ ] Links to live hosts return successful responses.

## Measurement

Review GitHub repository traffic, referrers, clone activity, and search terms in
GitHub Insights. Track live-site organic search separately with the property owner’s
preferred analytics and search-console tools. Do not place private analytics
credentials in this repository.
