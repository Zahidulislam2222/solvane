# Security

## Report a problem

Please report it privately: open the **Security** tab of this repository and choose **Report a vulnerability**, or write to the address on the shop's [help page](https://solvane.zahidul-islam.com/en/help). Do not open a public issue.

Say what you found, how to repeat it and what it allows. Please use only accounts and orders of your own, do not read or change other people's data, and do not run load or denial-of-service tests against the live site.

| Step | Target |
|---|---|
| We confirm that we received it | 3 working days |
| First assessment | 10 working days |
| Fix for a serious problem | 30 days, sooner if it is being used |
| Public note | together with you, after the fix |

Good-faith research inside these rules is welcome. Only the newest version is supported.

## What is protected

| Threat | Control |
|---|---|
| A changed price, offer, fee or product part | the browser sends only ids, counts, mode and postal code; the server calculates everything again and compares the amount once more when the payment arrives |
| Card data | never reaches the shop: it is typed on Stripe's own page |
| A real charge by accident | the server refuses to start with a live Stripe key |
| A forged or repeated payment message | signature checked, message number stored, each one counts once |
| A refund paid twice | the browser gives each refund a number, it is written down before Stripe is asked, and the database refuses more than was paid |
| The last piece sold twice | a sale moves stock only together with the state of its order, inside one database transaction |
| Guessing a password | 10 wrong tries for one address and connection lock for 15 minutes; 100 tries from all connections together |
| A stolen database | passwords are strengthened with 600,000 rounds of PBKDF2 in the browser and stored as a fingerprint keyed with a secret that is not in the database; sign-ins, links and recovery codes are stored as fingerprints; keys of authenticator apps are encrypted with AES-256-GCM |
| A stolen password | optional second step with an authenticator app; the owner can require it for the whole team |
| Taking over an account during a change | each change names the password that was checked, in the same database statement |
| Somebody else's order or conversation | needs a secret 256-bit key. In a link it stands after the `#`, so the browser does not send it to the shop with the page. Stripe holds it too, as part of the address it returns the buyer to |
| Staff doing what only an owner may | the server checks the role on every request; hiding a button is not a check |
| Another website sending our forms | origin checked on every change, cookie with `HttpOnly`, `Secure`, `SameSite=Lax` and the `__Host-` prefix |
| Foreign scripts in a page | each page allows only the shop's own files and its own small scripts by fingerprint (Content Security Policy); no analytics, no advertising |
| Oversized or malformed input | every request is checked against a strict schema and a size limit; database values are always bound, never written into the query |
| Floods | limits per connection for reading, checkout, sign-in and the AI guide, and per person in the team panel; daily limits for new accounts and emails |
| A tricked AI guide | it has no tools and cannot change anything; it knows only public facts of the shop; its answer is checked and shortened by the server; its cost is capped |
| Private data in logs | the shop's own log lines are written to hold event names, order ids and the first 200 characters of an error, and no email address, key or postal code |
| A leaked key in the code | new commits are scanned on every push and pull request; the whole history was scanned on 31 December 2026 |
| A bad package | exact versions in the lock file; a known fault of high or critical severity stops the checks |

## Limits of a connection

| What | Limit |
|---|---|
| Checkout | 5 a minute |
| Asking the price of a cart, opening orders, opening messages | 60 a minute for each kind |
| Writing a message; asking for a "back in stock" email | 5 a minute for each kind |
| Sign-in and account | 30 a minute |
| AI guide | 6 questions a minute |
| New accounts; account changes that send email | 15 a day each |
| Forgotten passwords | 5 a day |
| Team panel | 300 requests a minute for each person and connection |

Cloudflare counts the limits per minute separately in each of its locations, so they are approximate. They look at the full address; the daily limits treat the addresses of one IPv6 connection as one.

## Keys

Secrets live only in the secret store of the server and in files that Git ignores. [`.env.example`](.env.example) names each one. Changing `ACCOUNT_SECRET` ends every password and second step, so it is a last resort after a break-in; changing `ORDER_TOKEN_SECRET` ends links to conversations, but not links to orders that exist already: those stay valid until the order is deleted, at most 30 days, while newly sent links to these orders do not open.

## Known limits

- No security company has tested the shop yet. The reviews so far were made by a separate AI reviewer that did not write the code. An outside test is on the [roadmap](docs/roadmap.md).
- Password strength is judged in the browser, because the server never sees the password.
- Many connections used together can still block password emails or one person's sign-in for a while.
- Going back to a database copy has not been practised yet, see [operations](docs/operations.md).
