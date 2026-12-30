# Solvane

An online shop for sunglasses and snow goggles in which a product comes out of its picture frame and turns in 3D. One goggle can be built from 4 lenses, 3 frames and 4 straps. English and French.

**[Open the shop](https://solvane.zahidul-islam.com)** &nbsp; | &nbsp; [Documents](docs/README.md) &nbsp; | &nbsp; [Changes](CHANGELOG.md)

Independent project by Zahidul Islam. Test payments only, nothing is shipped. The products are illustrative and untested.

![The wall of framed products. Snow goggles stand slightly over the lower edge of their frame.](docs/img/wall.webp)

## What it does

| For visitors | |
|---|---|
| ![Sunglasses turned to the side in 3D, with buttons to turn and three colors](docs/img/product-3d.webp) | **Look at it from every side.** Click a frame: the picture flies out and a real 3D model takes over at the same place. Turn it by hand, with buttons or with keys. Without 3D, the photos are enough to buy. |
| ![Goggle builder with a blue lens, green frame and white strap](docs/img/builder.webp) | **Build your own goggle.** 48 combinations, each with its own address, picture, 3D view and price. |
| ![Order page with the steps paid, prepared, sent and finished](docs/img/order.webp) | **Buy without an account.** Pickup or delivery in Quebec, taxes, discount codes, payment page of Stripe, then one page that shows the order, cancels it or sends something back. |

- Sizes in millimetres, and a comparison with a pair the visitor owns.
- An optional account: orders, saved products, messages, two-step sign-in, a copy of all data, deletion.
- A free guide with four questions, and an AI guide that says it is one and has a fixed monthly spending limit.

| For the shop team | |
|---|---|
| ![Order in the team panel, ready to send](docs/img/panel-order.webp) | **One panel for the day's work** at `/staff`: orders, returns, stock, messages, reviews and customers. Owners also set prices, offers, codes and delivery fees, add products with photos, invite people, and see sales and who changed what. The [team guide](docs/panel.md) explains it. |

## How it is built

| Part | Choice |
|---|---|
| Pages | React 19 and React Router 8, finished as plain HTML at build time |
| 3D | three.js, loaded only on interest; models made by a Blender script from sizes in millimetres |
| Photos | taken in the same 3D scene, so photo and model match |
| Server | one Cloudflare Worker (Hono, TypeScript) with a D1 database and a timer |
| Payments | Stripe Checkout in test mode; the server refuses to start with a live key |
| Emails, AI | Resend; Anthropic, optional |

The server decides every price. Stock moves together with the state of an order, inside one database transaction, or by a written change of the team. More: [architecture](docs/architecture.md) and [server addresses](docs/api.md).

```
app/         pages of the shop and the panel; app/three is the only place that knows three.js
worker/      server
shared/      rules used by both: price, names, guide
migrations/  database
catalogue/   products, lenses, colors, stock
config/      every number that can change
content/     every word, English and French
design/      design tokens
models/      Blender script and sizes
tools/       build steps and checks
tests/       unit, server, browser and AI guide tests
docs/        documents
```

## Tested

| Check | Result on 31 December 2026 |
|---|---|
| Unit and server tests, with the real server program and database engine | 195 passed |
| Browser tests on desktop, phone, Firefox and WebKit, including faults and accessibility | 126 passed, 1 skipped by design, on GitHub |
| Live site compared with the build | every file identical |
| First 3D opening | 507 KB of 600 KB allowed |

What was tried as customer, staff and owner, and what is still open: [testing](docs/testing.md).

## Run it

Needs Node 24. Blender 5.2 only to change the models.

```bash
npm ci
npm run setup     # secrets file with generated values, local database, stock
npm start         # builds and serves on http://localhost:8787
```

Make the first owner, then open the link that the command writes into `CREDENTIALS.md`, a file that Git ignores. Everyone else is invited in the panel.

```bash
OWNER_EMAIL=you@example.com OWNER_NAME="Your name" node tools/first-owner.mjs --local
```

Put a Stripe **test** key into `.dev.vars` to reach the payment page. All settings are described in [`.env.example`](.env.example).

## Check it

```bash
npm run check                    # types, lint, unit and server tests, build, size limits
npx playwright install chromium firefox webkit
npm run test:browser             # browser tests, about 20 minutes
npm run guide:check              # asks the real AI 60 questions, costs money
```

After changing a model, color, lens or the light: `npm run models`, then `npm run photos`.

## Where it goes

| | Today | Goal |
|---|---|---|
| Size | free hosting plan, one database | 1,000,000+ people at the same time, in [four stages](docs/scale-and-uptime.md#stages-and-what-must-be-proven-at-each), each with its own proof |
| Uptime | files on a worldwide network; no outside measurement yet | [99% a month](docs/scale-and-uptime.md#uptime), then 99.9% |
| Sales | test payments | real sales with a real maker, after [law and privacy](docs/legal.md) and tested products |

The order of steps is on the [roadmap](docs/roadmap.md).

## License and security

The code may be read, run for evaluation and discussed; other uses need permission, see [LICENSE](LICENSE). Please report security problems [privately](SECURITY.md).
