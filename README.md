# Solvane

A shop for sunglasses and snow goggles where a product comes out of its picture frame and can be turned in 3D. One goggle can be built from 4 lenses, 3 frames and 4 straps.

**Independent project. Test payments only, nothing is shipped.** The products are illustrative and untested.

## What it does

- A wall of six framed products. Open one: the picture flies out of its frame (about 0.3 s) and a real 3D model takes over at the same place.
- Photos are enough to buy. Without WebGL, with data saver, with a broken file or a slow line, the photos stay and everything else works.
- A goggle builder: 48 goggles, each with its own address, picture, 3D view and price.
- Sizes in millimetres and a comparison with a pair the visitor owns.
- Cart, pickup or delivery in Quebec, taxes, an offer for two pairs, Stripe Checkout in test mode, order page.
- Customer accounts, optional: orders, saved products, messages, password and email address, two-step sign-in, a copy of all data, deletion. Buying works without one.
- A panel for the team at `/staff`. Staff prepare and send orders, handle returns, stock, messages and reviews. Owners also set prices, offers, discount codes and delivery fees, add products with photos, invite people, and see sales and who changed what.
- A guide with four questions, and an optional AI guide with a fixed monthly spending limit.
- English and French.

## How it is built

| Part | Choice |
|---|---|
| Pages | React 19 and React Router, made into plain HTML at build time |
| 3D | three.js without a wrapper, loaded only on interest; models made by a Blender script |
| Photos | taken from the same 3D scene, so photo and model match |
| Server | one Cloudflare Worker (Hono), D1 database, a timer every five minutes |
| Sign-in | the browser does the slow password rounds, the server keeps only a keyed fingerprint; sessions and links are stored as fingerprints too |
| Payments | Stripe Checkout, test mode only: the Worker refuses to start with a live key |

Prices, stock and offers are decided by the server. Stock changes only through database triggers that follow the state of an order, or through a written stock change by the team.

```
app/         pages; app/three is the only place that knows three.js
catalogue/   products, lenses, colours, stock, generated file lists
config/      every number that can change
content/     every word, English and French
design/      design tokens
migrations/  database
models/      Blender script and sizes
shared/      rules used by pages and server: price, names, guide
tools/       build steps
worker/      server
tests/       unit, worker (real workerd and D1), browser
```

## Run it

Needs Node 24. Blender 5.2 only to change the models.

```bash
npm ci
npm run setup     # secrets file with made-up values, local database, stock
npm start         # builds and serves on http://localhost:8787
```

Make the first owner, then open the link that the command writes into `CREDENTIALS.md` (never in Git). Everyone else is invited in the panel.

```bash
OWNER_EMAIL=you@example.com OWNER_NAME="Your name" node tools/first-owner.mjs --local
```

The server needs two secrets of its own besides Stripe's: `ORDER_TOKEN_SECRET` and `ACCOUNT_SECRET`. `npm run setup` makes both. Changing `ACCOUNT_SECRET` later ends every password and two-step setup.

Put a Stripe **test** key into `.dev.vars` to reach the payment page. All settings are described in `.env.example`.

## Check it

```bash
npm run check                    # types, lint, unit and worker tests, build, size limits
npx playwright install chromium firefox webkit
npm run test:browser             # browser tests, including faults and accessibility
npm run guide:check              # asks the real AI 60 questions, costs money
```

After changing a model, colour, lens or the light: `npm run models`, then `npm run photos`.

## Limits

This is a portfolio project, not a business. Nobody has made, worn or tested the products. The shop makes no statement about UV or safety.
