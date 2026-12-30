# Architecture

```mermaid
flowchart LR
  subgraph build[Made before the visit]
    blender[Blender script + sizes in mm] --> models[3D models]
    models --> photos[Photos taken in the shop's own 3D scene]
    catalogue[Catalogue, words, prices] --> pages[Finished HTML pages]
  end
  subgraph edge[Cloudflare]
    files[Static files: pages, photos, models]
    worker[One Worker: prices, orders, accounts, panel]
    db[(D1 database)]
    timer[Timer, every 5 minutes]
  end
  models --> files
  photos --> files
  pages --> files
  browser[Visitor's browser] --> files
  browser --> worker
  timer --> worker
  worker --> db
  worker <--> stripe[Stripe Checkout, test mode]
  worker --> resend[Resend: emails]
  worker --> ai[Anthropic: AI guide]
```

The frontend and the server are one repository and one release: `wrangler deploy` uploads the finished pages and the Worker together, so they can never have different versions.

## Parts

| Part | Folder | What it does |
|---|---|---|
| Shop pages | `app/routes`, `app/features` | wall, product, builder, cart, checkout, order, account, help, in English and French |
| Team panel | `app/team` | the workplace at `/staff` |
| 3D | `app/three` | one scene, one view for the whole site; the only place that knows three.js |
| Shared rules | `shared` | price, names, product choice; used by the pages and by the server |
| Server | `worker/src` | checks every request, talks to the database, Stripe, Resend and Anthropic |
| Database | `migrations` | tables, limits and the triggers that move stock |
| Values | `config`, `catalogue`, `content`, `design/tokens.json` | numbers, products, words and colors, each with one home |
| Making things | `tools`, `models` | models, photos, build, checks, first owner, comparison with the live site |

## From frame to 3D

```mermaid
stateDiagram-v2
  [*] --> closed
  closed --> opening: tap on a frame
  opening --> photo: photo has left the frame
  photo --> drawn: first real 3D picture is on the screen
  drawn --> turning: drag, buttons or arrow keys
  turning --> closing: close, or Back
  photo --> closing: close, or Back
  closing --> closed
```

- **The photo moves first.** The product answers at once, at any network speed. The 3D model takes over at the same place, size and light, because the photos are taken in the same 3D scene.
- **Photos are enough to buy.** Without WebGL, with data saver, after a broken file or 8 seconds of waiting, the photo stays and everything else works.
- **3D costs nothing until it is wanted.** The first page holds no 3D code. The first opening is limited to 600 KB.
- **One view.** It draws only while something moves and is cleared after 60 seconds without use.

## One purchase

```mermaid
sequenceDiagram
  participant B as Browser
  participant W as Server
  participant D as Database
  participant S as Stripe
  B->>W: product and part ids, counts, mode, postal code, attempt number
  W->>W: check, calculate price, offer, code, fee and tax
  W->>D: order, lines and stock in one transaction
  Note over D: too little stock: nothing is saved
  W->>S: open a payment page (same key when repeated)
  W-->>B: address of the payment page
  B->>S: pays on Stripe's page
  S->>W: signed message "paid"
  W->>D: message number, amount check, order becomes paid
  W->>B: order page and email
```

| If this happens | Then |
|---|---|
| The visitor presses twice, or the answer is lost | same attempt number: same order, same payment page |
| Stripe says no | the order ends and the stock is back |
| Stripe does not answer | the order waits; nobody guesses. The timer asks Stripe again |
| The payment page runs out after 35 minutes | the order ends and the stock is back |
| The payment arrives late and the stock is gone | the order waits for a person, who sees it first in the panel |
| The same message arrives again | its number is known, nothing changes |

## Stock

Stock is counted per part or ready color. Two different goggles can need the same last frame, so a finished goggle has no stock of its own.

The **state of the order** moves the stock, through database triggers in the same transaction:

| Order goes from | to | Stock |
|---|---|---|
| new | waiting | taken; too little undoes everything |
| waiting | paid | unchanged |
| waiting | expired | given back once |
| expired | paid | taken again if there is enough |
| waiting or expired | needs a person | unchanged |
| paid | prepared, then closed | unchanged |
| needs a person | closed | unchanged |
| paid, prepared but not sent, or needs a person | cancelled | given back once, if the order still held it |

Any other change of state is refused by the database. People change stock only by a written row with a name and a reason.

## Data

| Group | Tables |
|---|---|
| Orders | `orders`, `order_line`, `order_line_part`, `refund`, `return_request`, `order_note` |
| Stock | `stock`, `stock_change`, `stock_alert` |
| People | `account`, `session`, `ticket`, `recovery_code`, `sign_in_try`, `saved_product` |
| Conversations | `thread`, `message`, `review`, `mail` |
| Shop | `shop_rules` (every saved version stays), `code`, `own_product`, `photo` |
| Watching | `stripe_event`, `notice`, `activity`, `counter`, `guide_spend` |

| Truth about | Lives in |
|---|---|
| products, sizes, first prices | `catalogue/`, checked at build time |
| prices, offers and fees changed by the owner | `shop_rules` |
| paid or not | Stripe; the shop compares amount, currency and mode before it believes a message |
| how long something is kept | `config/`, carried out by the timer, see [law and privacy](legal.md#what-is-stored-and-for-how-long) |

## Sign-in

The browser turns the password into another value with 600,000 rounds of PBKDF2. The server stores only a fingerprint of that value, keyed with its own secret. It never sees the password, and a stolen database alone cannot be used to guess it. A free Worker has 10 milliseconds of processor time per request, so the slow part has to be in the browser.

Customers, staff and owners share one account table. The role is read from the database on every request.

## Guides

The **free guide** asks four questions and answers from the catalogue. The **AI guide** answers typed questions with facts made from the same catalogue. It says that it is an AI before the first question, has no tools, keeps no history and has a monthly limit of 5 USD that is reserved in the database before each question. Sentences about UV, safety, health or standards are removed and replaced by one fixed note that nothing was tested. If it is off or fails, the free guide stays.

## Why it was built this way

| Decision | Reason | Price of it |
|---|---|---|
| Pages finished at build time | fast, readable for search engines, no page server that can fail | prices changed by the owner arrive a moment later from the server |
| three.js without a wrapper | one scene only; about 45 KB less | more own code for one scene |
| Photos from the same 3D scene | no visible jump when 3D takes over | simpler light than a film renderer |
| Builder pictures from stacked parts | 33 pictures instead of 144 for 48 goggles, and a new part needs only its own | parts must be cut exactly |
| Stock moved by database triggers | no code path can forget it | rules live in SQL and need tests on the real engine |
| Own sign-in instead of an outside service | one account system for customers and team, no extra company | more to test; an outside test is planned |
| One Worker and one database | the simplest thing that is right at today's size | the database is the first limit when growing, see [scale](scale-and-uptime.md) |
| Stripe's own payment page | card data never reaches the shop | less freedom in its design |
