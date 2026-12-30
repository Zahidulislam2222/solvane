# For developers

## Start

Follow "Run it" in the [README](README.md), then read the [architecture](docs/architecture.md). A good first path through the code is one purchase: `app/routes/checkout.tsx`, `shared/pricing.ts`, `checkout` in `worker/src/orders.ts`, `migrations/0001_shop.sql`, `/api/stripe` in `worker/src/app.ts`, `tests/worker/orders.test.ts`.

## Rules that hold

1. Photos must be enough to buy. 3D may fail at any time without harm.
2. The photo is hidden only after a real 3D frame was drawn, never because a file was loaded.
3. three.js stays inside `app/three` and loads only when a visitor shows interest.
4. The server decides every price, offer, fee and stock change. The browser may show a price from the same rule in `shared/pricing.ts`.
5. Money is in whole cents. Times are in UTC.
6. Stock changes only through an order's state, or as a row in `stock_change` with a name and a reason.
7. A check and the change it protects belong in one database statement.
8. Every refund and stock change carries a number made by the browser, so a repeated request does nothing twice.
9. An applied migration is never edited. A change is a new file.
10. Numbers, words and colors have one home each: `config/`, `content/`, `catalogue/`, `design/tokens.json`.
11. English and French have the same entries, or the type check fails.
12. Dragging is never the only way to do something.
13. No claim about UV, safety or standards. The products are untested.
14. A new package needs a reason, its size and no existing equivalent.

## Before a pull request

```bash
npm run check          # types, lint, unit and server tests, build, size limits
npm run test:browser   # about 20 minutes: one browser at a time, 3D drawn by software
```

A new rule comes with a test that fails when the rule is removed. Findings of the scanners are fixed, not silenced. The hooks in `.pre-commit-config.yaml` are optional and need the tools named there; GitHub runs the same scanners.

Please open an issue before a larger change. The [license](LICENSE) lets you read, run and evaluate the code on your own computer and propose changes here; it does not grant other uses. By sending a change you agree that it may be used in this project.

Security problems: see [SECURITY.md](SECURITY.md), not a public issue.
