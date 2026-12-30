# Operations

For the person who runs the shop. Everything runs on Cloudflare: files, server, database and timer. There is no server to maintain.

## Three places

| | Local | Test | Live |
|---|---|---|---|
| Use | development and automatic tests | every change is tried here first | the public shop |
| Database and secrets | own, made by `npm run setup` | own | own |
| Search engines | - | kept out | allowed |
| Stripe | test mode or a stand-in | test mode | test mode; a live key stops the server |

## Settings

Values that may be public are in `config/` and `wrangler.jsonc`. Secrets are set with `npx wrangler secret put NAME --env live` and are never in the code.

| Secret | For | Without it |
|---|---|---|
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | payments | the server refuses to start |
| `ORDER_TOKEN_SECRET`, `ACCOUNT_SECRET` | links and accounts | the server refuses to start |
| `RESEND_API_KEY`, `MAIL_FROM` | emails | the order page is the confirmation; emails wait |
| `ANTHROPIC_API_KEY` | AI guide | the free guide answers |

## Release

1. A pull request; GitHub runs all checks.
2. Test site: build with its address, `npx wrangler deploy --env test`, then `node tools/compare-live.mjs <address>`.
3. Try the change there like a customer and like the team.
4. The same for live, from `main`.

```bash
SITE_ENV=live SITE_URL=https://solvane.zahidul-islam.com npm run build
npx wrangler deploy --env live
node tools/compare-live.mjs https://solvane.zahidul-islam.com
```

The last command compares every file of the build with what visitors receive, and checks the security headers.

A database change is a new file in `migrations/`. It must also work with the version before it, and is applied before the release: `npx wrangler d1 migrations apply DB --env live --remote`.

**Going back:** `npx wrangler rollback --env live` puts the version before into use. It does not change the database. This has not been practised yet.

## Copies of the database

| Copy | Kept | State |
|---|---|---|
| Cloudflare's own, any minute | 7 days on the free plan, 30 on the paid one | always on; a restore has not been practised |
| Own encrypted copy, `node tools/backup.mjs export` | 4 weeks, then removed by `prune` | tool is written; not in use yet |

After a restore the tool deletes overdue orders and emails; other old rows go with the next clean-up of the timer. Whatever a person had deleted after the copy was made comes back with it and has to be deleted again by hand before the shop opens. Keep a list of such requests, without more data than needed.

## Every day and every week

| When | What |
|---|---|
| Every day | the first page of the panel: orders, returns, messages, notices |
| Every week | failed emails, low stock, the cost of the AI guide, use against the free limits |
| Every two weeks | orders file for bookkeeping, because each order is deleted 30 days after it was placed |
| Every month | package updates |

Notices appear by themselves when Stripe refuses a refund, a payment belongs to no order, a payment message was not handled, an order waits too long, an order ended without a decision, no email service is connected, or the emails of a day are used up. A payment that does not match its order puts that order first in the list. A single email that failed is shown on its order only.

## Incident

1. Is it the shop, Cloudflare, Stripe or the email service? `/api/health` and the status pages of the companies tell.
2. Is money or personal data involved? Pause the shop in the panel: Settings, "The shop takes orders". Visitors can still look around.
3. Go back to the version before, or fix and release.
4. Write to the people concerned. For personal data, follow [the steps](legal.md#if-data-is-lost-or-seen-by-a-stranger).
5. Write down the cause and add a test that would have caught it.

| Sign | First look |
|---|---|
| Paid orders stay "waiting" | Stripe's webhook page: are messages refused? The timer asks Stripe again after 45 minutes |
| No emails | panel notices, then Resend's list; 90 emails a day are the shop's own limit |
| "Too many tries" for a whole team | 15 account changes a day for one connection |
| Everything answers "closed" | a missing secret after a release, or the free plan's limit for today |

## Leaving

Orders can be downloaded as a file. The database can be exported with `npx wrangler d1 export`. What belongs to one shop (name, contact, tax rates, delivery areas, products and words) is in `config/`, `catalogue/` and `content/`.
