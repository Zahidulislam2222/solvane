# Server addresses

For developers. All addresses start with `/api` and answer with JSON, except files and photos. They serve the shop's own pages and are not a public interface: they can change with any release.

## Rules for every request

- Changes (`POST`) are accepted only from the shop's own address, except Stripe's signed messages.
- Input is checked against a strict schema. Unknown fields are refused. At most 64 KB, for photos 1 MB.
- Money is in whole cents, times are milliseconds in UTC.
- Answers are never cached, except product photos.
- Errors look like `{ "error": "sold-out" }`.

| Status | Meaning |
|---|---|
| 400 | input not understood |
| 401, 403 | not signed in; not allowed for this role or from this address |
| 404 | does not exist, or the key is wrong |
| 409 | the situation changed: sold out, price changed, already done |
| 413, 422, 429 | too large; not possible for this cart or postal code; too many requests |
| 502, 503, 504 | payment refused; closed at the moment; Stripe gave no clear answer |

## For everybody

| Address | What it does |
|---|---|
| `GET /health` | `{ "ok": true }` when the server and the database work |
| `GET /shop` | today's prices, rules, own products and how many of each part are left, up to 10 |
| `POST /quote` | price of a cart with offer, code, fee and taxes |
| `POST /checkout` | makes the order and gives the address of the payment page |
| `GET /reviews/:product` | reviews that a person has released |
| `POST /alerts` | "tell me when it is back" |
| `POST /messages` | starts a conversation with the shop |
| `POST /guide` | one question to the AI guide |
| `GET /photo/:id/:width` | photo of a product that the owner added |
| `POST /count/:reason` | counts why 3D did not work, without anything about the visitor |

## With the key of an order or conversation

The key is sent in the `Authorization` header.

| Address | What it does |
|---|---|
| `GET /orders/:id` | the order and what can be done with it |
| `POST /orders/:id/release` | gives up an unpaid order and returns the stock |
| `POST /orders/:id/cancel` | cancels until it is prepared, with refund |
| `POST /orders/:id/return` | asks to send something back |
| `POST /orders/:id/review` | writes a review after the order is finished |
| `POST /orders/:id/keep` | adds the order to the signed-in account |
| `GET`, `POST /messages/:id` | reads and answers a conversation |

## Accounts: `/account`

| Address | What it does |
|---|---|
| `GET /` | who is signed in |
| `POST /salt`, `/sign-up`, `/sign-in`, `/sign-out` | sign-up and sign-in |
| `GET /salt` | needed before changing the password |
| `POST /forgot`, `/ticket`, `/new-password`, `/confirm`, `/confirm-again` | links by email, each works once |
| `POST /details`, `/password`, `/email` | own details |
| `GET /sessions`, `POST /sign-out-others` | devices |
| `POST /two-step/start`, `/two-step/on`, `/two-step/off` | second step with an authenticator app |
| `GET /orders`, `/messages`, `GET`, `POST /saved` | own orders, conversations and saved products |
| `GET /export`, `POST /delete` | copy of all data; deletion |

## Team panel: `/team`

Everybody needs a staff or owner account. **Owner** marks what staff cannot do; the server decides, not the screen.

| Address | What it does | Who |
|---|---|---|
| `GET /shop` | names and prices, also of hidden products | team |
| `GET /today`, `POST /notices/:id/done` | what waits for someone; sales only for owners | team |
| `GET /orders`, `/orders/:id`, `POST /orders/:id/:step` | `prepare`, `finish`, `send`, `note`, `address`; `refund` and `cancel` for staff only if the owner allows it | team |
| `GET /returns`, `POST /returns/:id` | answers and receives returns | team |
| `GET`, `POST /stock` | counts, and corrections with a reason | team |
| `GET /messages`, `GET`, `POST /messages/:id` | conversations | team |
| `GET /reviews`, `POST /reviews/:id`, `/reviews/:id/delete` | releases, hides, answers and deletes reviews | team |
| `GET /customers`, `/customers/:id`, `POST …/password-link`, `…/active` | helps customers, locks an account | team |
| `POST /customers/:id/erase`, `…/two-step-off`, `/forget` | deletes personal data; removes a lost second step | owner |
| `GET`, `POST /rules`, `/codes`, `POST /codes/:code` | prices, offers, fees, texts, pause, discount codes | owner |
| `GET`, `POST /products`, `POST /products/:id/delete`, `/photos/:id/:width` | own products and their photos | owner |
| `GET`, `POST /people`, `POST /people/:id` | invites, roles, access | owner |
| `GET /reports`, `/reports/orders.csv`, `/activity` | figures, bookkeeping file, who changed what | owner |

## Messages from Stripe: `POST /stripe`

Signature first, then the number of the message, then amount, currency and test mode. The shop answers in the same request and keeps the number, so a repeated message changes nothing.
