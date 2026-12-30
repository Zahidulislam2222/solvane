# Scale and uptime

Three words are used strictly here. **Measured**: a run described below. **Target**: a goal. **Planned**: designed, not built.

## Where it stands

| | Today | Goal | State |
|---|---|---|---|
| People at the same time | small: free hosting plan, about 20,000 visits a day at most | 1,000,000+ | planned, in the [stages](#stages-and-what-must-be-proven-at-each) below |
| Uptime | not measured from outside yet | 99% a month | target; a percentage needs an outside check and 30 full days |
| Pages, photos, 3D models | already on Cloudflare's worldwide network, [free and without a request limit](https://developers.cloudflare.com/workers/platform/pricing/) | the same | in use |
| Orders and stock | one database | several, split by purpose | planned |

## Measured

| What | Result | How |
|---|---|---|
| Last pieces, 20 buyers at the same moment | nothing sold twice, nothing lost | automatic test with the real server program and database engine on a PC |
| The same on Cloudflare, 5 buyers, 2 pieces | 2 sold, 2 refused, 1 stopped by the request limit | test copy of the shop, 29 December 2026 |
| Page from the network | middle 38 ms (home) and 34 ms (product) | live site from one PC in South Asia, 40 calls one after the other, 31 December 2026; the slowest of the home page took over 1.5 s |
| Server and database, `/api/health` | middle 175 ms, 95 of 100 within 183 ms | same run |
| Prices and stock, `/api/shop` | middle 327 ms, 95 of 100 within 342 ms | same run |
| Largest picture or text on screen, slow phone simulated | home 2.4 s, product 1.8 s (limit 2.5 s) | live site, median of 5, 30 December 2026 |
| First 3D opening | 507 KB of 600 KB allowed | added up from the files at every build |

More than 20 people at the same moment have not been tried. There is no load test yet; it is the first proof on the list below.

## The goal in numbers

Assumptions for planning: a visit lasts 5 minutes and asks the server 5 times; each request needs 3 database queries; 1 visit of 100 ends in an order; the peak is twice the average; for the cost, a request needs 7 ms of processor time. These are assumptions, not measurements.

| People at the same time | Visits starting each second | Requests each second | Database queries each second | Orders each second | Planned peak of requests |
|---|---|---|---|---|---|
| 1,000 | 3 | 17 | 50 | 0.03 | 33 |
| 10,000 | 33 | 167 | 500 | 0.3 | 333 |
| 100,000 | 333 | 1,667 | 5,000 | 3 | 3,333 |
| 1,000,000 | 3,333 | 16,667 | 50,000 | 33 | 33,333 |

At about 1 MB per visit, a million people at once move about 27 gigabits each second. Pages, photos and models are files on Cloudflare's network, so this part needs no change in the design.

What decides whether the rest works:

| Outside limit | Number | Consequence |
|---|---|---|
| Free plan of [Workers](https://developers.cloudflare.com/workers/platform/limits/) | 100,000 requests a day | about 70 people at once around the clock. A million people would use it up in 6 seconds. The paid plan has no such limit |
| One [D1 database](https://developers.cloudflare.com/d1/platform/limits/) | one query at a time; Cloudflare's own example is about 1,000 a second at 1 ms each; 10 GB at most | the first real wall: today's design ends at about 20,000 people at once, and should be planned for half of that |
| [Stripe](https://docs.stripe.com/rate-limits) | 100 requests a second, 25 for one kind of request, unless agreed otherwise | the second wall: a million people mean 33 to 67 orders a second, so a higher limit must be agreed before |
| [Resend](https://resend.com/docs/api-reference/introduction) | 10 requests a second, 100 emails a day on the free plan | emails need a paid plan and a queue that sends them in groups |
| AI guide | fixed limit of 5 USD a month | when it is reached, the free guide answers. A million visitors cannot make it expensive |

## Planned design for that size

```mermaid
flowchart TB
  people[Visitors] --> edge[Cloudflare network: pages, photos, models, attack protection]
  edge --> snap[Snapshot of prices and stock, renewed every few seconds]
  edge --> room[Waiting room for the checkout]
  room --> api[Server program, started as often as needed]
  api --> stock[Stock keepers: one small object for each part, split for bestsellers]
  api --> orders[(Order databases, split by order number)]
  api --> people2[(Account database with read copies)]
  api --> queue[Queues: payment messages, emails, clean-up]
  queue --> workers[Workers: repeat safely, keep the speed the partner allows]
  workers --> stripe[Stripe]
  workers --> mail[Email service]
```

| Today | Change needed to grow |
|---|---|
| Pages, photos and models are files | already fits |
| The server program keeps nothing in memory between requests that must survive | already fits: Cloudflare can start it as often as needed |
| Orders have their own random id, and every order is handled alone | already fits splitting orders over several databases |
| Refunds, stock changes, checkouts and Stripe's messages have numbers and can be repeated | already fits queues, which may deliver twice |
| Every visit asks the database for prices and stock | a snapshot file, renewed when something changes. Most requests then never reach the database; the checkout still checks the real numbers |
| Stock and orders move in one database transaction | the hardest change: a stock keeper for each part holds pieces for a few minutes, the order database confirms or gives back, and a check compares both |
| Payment messages are handled at once | written down, answered, then handled from a queue |
| One timer does one small job every 5 minutes | queues with their own workers |
| Reports read the last 30 days of orders | sums for each day, made in the background |
| Photos added by the owner are in the database | file storage |

## Stages, and what must be proven at each

No date is promised. A stage counts only when its proof exists.

| Stage | People at once | Design | Proof |
|---|---|---|---|
| 0, today | tens | free plan, one database | what is listed under "Measured" |
| 1 | 1,000 | paid plan, outside checks, practised restore | one hour at full load on a copy, 95 of 100 requests under 500 ms, less than 1 error in 1,000, restore within the target time |
| 2 | 10,000 | snapshot of prices and stock, [read copies](https://developers.cloudflare.com/d1/best-practices/read-replication/) of the database, queues for emails and payment messages | the same, plus Stripe and email slowed down on purpose without harm to orders |
| 3 | 100,000 | stock keepers, order databases split, waiting room | the same, plus a sale of one product to 10,000 people at once without one piece too many |
| 4 | 1,000,000+ | more order databases, agreed limits with Stripe and the email service, second region for the data | full load for an hour, loss of one database, and a known cost for each 1,000 people |

Load tests run only against a copy of the shop, with Stripe replaced by a stand-in, and only after their price is known.

## What it costs

List prices of 31 December 2026, in US dollars. The last column is an estimate from the assumptions above, without snapshot, payment fees, emails or work.

| Size | Hosting |
|---|---|
| Today | 0 |
| Paid plan | [5 a month](https://developers.cloudflare.com/workers/platform/pricing/) with 10 million requests, then 0.30 for each further million, plus processor time |
| 1,000 people at once, all month | about 20 a month |
| 1,000,000 people at once, one hour | about 28 |
| 1,000,000 people at once, all month | about 19,000 a month. This is why the snapshot comes before the servers |

## Uptime

**Target: 99% a month.** In 30 days that allows 7 hours and 12 minutes in which the shop does not work. A shop with real sales should aim for 99.9%, which is 43 minutes.

"Works" means all three from outside, checked every few minutes: a product page opens, `/api/health` answers, and the certificate is valid for 14 more days. The checkout is counted separately, because it also depends on Stripe.

| If this stops | What still works |
|---|---|
| 3D, or an old phone | photos, sizes, cart, payment |
| The server or the database | pages, photos, 3D and the free guide; the checkout says that it is closed at the moment |
| Stripe | everything until the payment; the order waits and is checked again |
| Email service | the order page shows the same; emails wait and are tried 5 times |
| AI guide | the free guide |

| Target | Today's shop | Shop with real sales |
|---|---|---|
| Works, each month | 99% | 99.9% |
| Server answer, 95 of 100, without Stripe's own time | 500 ms | 300 ms |
| Data that may be lost | 24 hours | 5 minutes |
| Time until it works again | 8 hours | 1 hour |

All four are targets. What exists towards them: files served from many places, one release for pages and server, a byte-by-byte check after each release, database copies kept by Cloudflare for [7 days](https://developers.cloudflare.com/d1/platform/limits/), notices in the panel when something waits for a person. What is missing: an outside check with an alarm, a practised restore and a practised return to an older version. They are the [first step of the roadmap](roadmap.md).

When a month misses its target, new features wait until the cause is fixed.
