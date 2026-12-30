# Changes

Newest first. The live shop is updated from `main`.

## 31 December 2026: public documents

| | Before | Now |
|---|---|---|
| Documents | README, design rules and a note on the models | also architecture, server addresses, team guide, security, law and privacy, scale and uptime, operations, tests, roadmap, third-party licenses |
| Terms of use | not stated | [license](LICENSE) for reading and evaluating |

Also: names of team members are removed from the lists of stock corrections and saved settings after 180 days, as the privacy page says. The license texts of the packages in the pages are now part of the site.

## 31 December 2026: real emails, returns

| | Before | Now |
|---|---|---|
| Emails | waited in the queue | sent through Resend from the shop's own domain, in English and French |
| Return form | offered pieces that were already back, and the server then refused | offers only what can still come back |
| Panel | kept warning about a missing email service after it was connected | the warning goes away |

## 30 December 2026: every role walked through online

| | Before | Now |
|---|---|---|
| Product page on a computer | the large photo covered sizes and reviews while scrolling | the photo stops above them |
| Recovery codes when the owner requires two steps | could vanish within a minute | stay until the person has saved them |
| Sign out | could fail when the page was left at once | finishes, and says so if it could not |
| Lists on narrow phones | cut off | every column is readable from 320 pixels |

## 30 December 2026: accounts and team panel

| | Before | Now |
|---|---|---|
| Customers | bought without an account only | can also have one: orders, saved products, messages, two steps, copy and deletion of their data |
| Team | one plain list of orders | panel with 13 areas for staff and owners |
| Returns and refunds | by hand | asked for on the order page, answered in the panel, paid back through Stripe |
| Products | fixed in the code | owners can add their own with photos |
| Database | [`0001_shop.sql`](migrations/0001_shop.sql) | [`0002_accounts.sql`](migrations/0002_accounts.sql) keeps orders, stock and waiting emails |

## 29 December 2026: the shop

First version: wall of framed products, 3D view, goggle builder, sizes, cart, checkout with Stripe in test mode, free guide and AI guide, English and French.
