# Testing

Every number here comes from a run. What was not tried is listed at the end.

## Automatic checks

| Check | Result | Date |
|---|---|---|
| Types, lint, build | clean | 31 December 2026 |
| Unit and server tests | 195 passed. One more asks the real AI, costs money and is run by hand | 31 December 2026 |
| Browser tests | 126 passed, 1 skipped by design, on GitHub | 31 December 2026 |
| AI guide | 60 of 60 questions answered as required, English and French | 29 December 2026 |
| Scanners for keys, code patterns and Python scripts | no finding, whole history | 31 December 2026 |
| Known faults in packages | 0 | 31 December 2026 |

GitHub runs all of this for every pull request, except the AI questions and the scan of the whole history.

## What the tests prove

| Area | Examples |
|---|---|
| Prices | a table of carts calculated by hand: offer, code, fee and both taxes to the cent. The browser cannot send a price at all |
| Stock | 20 buyers at the same moment for the last piece; two goggles that need the same last part; payment and timer arriving in either order |
| Payment | same message twice, wrong signature, wrong amount, late payment, lost answer, no answer from Stripe |
| Refunds | a refund whose answer gets lost is not paid twice; never more than was paid |
| Accounts | locked after wrong tries, used and expired links, stolen session after a password change, two steps, last owner stays |
| Roles | every list of the panel is asked for as nobody, customer and staff, and a selection of the owner's changes is tried as staff |
| Database | migrations from an empty and from a filled older database; forbidden changes of state |
| 3D | photo and model match (about 0.6% of the pixels differ for the product that is measured; the limit for all six is 1.5%), broken file, slow file, no WebGL, lost graphics memory, 50 openings one after the other |
| Pages | keyboard only, small phones, links, both languages, automatic accessibility check for WCAG 2.2 AA, no request to other companies |
| Words | no public page contains typical claims such as CE, ANSI, UV 400 or 100% UV |

The server tests use Cloudflare's own server program and database engine on the computer. Stripe and the email service are replaced by stand-ins there.

## Tried online

| Who | Test copy of the shop, with real Stripe test payments | Live shop |
|---|---|---|
| Visitor | browsing, 3D, builder, French on a phone size, purchase, declined card, message | the same up to the payment page, in Chromium, Firefox and WebKit; before the last update also paid with a test card |
| Customer | account, codes, payment, message, review, return with refund, pickup, password, two steps, second device, copy and deletion of data | address, codes, checkout, order from the email, message, review, return with refund, saved products, copy of data |
| Staff | invitation, prepare, send, stock, returns, reviews, customers, refused owner pages | the same without invitation |
| Owner | prices, codes, own products, refunds, roles, reports, settings, pause | the same without roles |

On the live shop, 26 steps with these sign-ins all passed. On the test copy, 24 steps cover every section with every role. They passed too, but in two parts and never in one single run: the shop's own limit of 15 account changes a day stopped the test.

Eleven emails of ten kinds arrived in one real mailbox. After each release every file on the live site is compared with the build; all of them were identical.

These online tests were done with a scripted browser.

## Speed

| What | Measured | Limit |
|---|---|---|
| Code of the first page | 161 KB | 170 KB |
| First 3D opening | 507 KB | 600 KB |
| Largest model | 262 KB | 300 KB |
| Largest picture or text visible, slow phone simulated | 2.4 s home, 1.8 s product | 2.5 s |
| Jumping of the page (CLS) | 0.001 or less | 0.1 |
| First movement after a click on a frame | 60 to 140 ms | goal 100 ms, not reached every time |

The first three stop the build when they are exceeded. Answer times of the server are in [scale and uptime](scale-and-uptime.md#measured).

## Repeat it

```bash
npm run check                                        # types, lint, tests, build, sizes
npm run test:browser                                 # all browser tests, about 20 minutes
npx playwright test journeys --project=desktop       # owner, staff, customer, visitor
npm run guide:check                                  # real AI, costs money
```

## Not tried yet

| What | Planned in |
|---|---|
| Real iPhones and Android phones, a screen reader, people who see the shop for the first time, a French-speaking reader | [roadmap](roadmap.md), step 2 |
| Restore of the database, return to an older version | step 1 |
| More than 20 people at the same moment | step 3 |
| A security test by an outside company | step 4 |
| Emails to several large mail providers | step 2 |
