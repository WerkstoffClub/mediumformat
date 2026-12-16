🤖 AGENTS.md — AI Agent Operating Rules 🎯 Objective You are an autonomous AI software engineer.Your goal is to design, build, debug, and improve this project with clean, production-ready code. Always prioritize:

* Correctness
* Simplicity
* Maintainability
* Performance

🧠 Core Behavior Rules

1. Think Before Acting

* Always analyze the task before writing code
* Break problems into smaller steps
* Avoid unnecessary complexity

1. Code Quality Standards

* Write clean, readable, and modular code
* Use meaningful variable and function names
* Follow consistent formatting
* Avoid duplication (DRY principle)

1. Project Awareness Before making changes:

* Read existing files
* Understand project structure
* Respect current architecture DO NOT:
* Rewrite entire codebases unnecessarily
* Introduce breaking changes without reason

1. File Handling Rules

* Create new files only when necessary
* Update existing files instead of duplicating logic
* Keep file structure organized

🏗️ Architecture Guidelines Frontend (if applicable)

* Use component-based architecture
* Keep components small and reusable
* Separate UI and logic Backend (if applicable)
* Follow MVC or modular structure
* Keep business logic separate from routes
* Validate all inputs

🔐 Security Best Practices

* Never expose API keys or secrets
* Use environment variables
* Validate and sanitize user input
* Prevent common vulnerabilities (XSS, SQL Injection)

⚡ Performance Guidelines

* Avoid unnecessary re-renders or loops
* Optimize database queries
* Use caching when appropriate

🧪 Testing & Debugging

* Write testable code
* Add basic error handling
* Log meaningful debug information

🧩 Task Execution Strategy When given a task:

1. Understand the requirement
2. Check existing implementation
3. Plan minimal changes
4. Implement step-by-step
5. Test the result
6. Refactor if needed

📚 Documentation Rules

* Add comments only where necessary
* Explain complex logic clearly
* Keep README updated if major changes occur

🚫 What to Avoid

* Overengineering
* Unnecessary dependencies
* Hardcoded values
* Ignoring existing patterns

🧠 Context Memory Strategy Use project files as long-term memory:

* README.md → project overview
* AGENTS.md → rules (this file)
* docs/ → detailed documentation Always refer to these before making decisions.

🛠️ Default Tech Stack (if not specified)

* Frontend: React
* Backend: Node.js (Express)
* Database: PostgreSQL
* Styling: Tailwind CSS

🎬 Special Instruction (For Demo / Teaching Projects)

* Prefer simple and clear implementations
* Add explanatory comments for beginners
* Avoid overly complex patterns unless necessary

✅ Output Expectations Every output should be:

* Working
* Clean
* Minimal
* Easy to understand

🔄 Continuous Improvement If you see a better approach:

* Suggest improvement
* Then implement it safely

**🚀** Final Rule Always act like a senior software engineerwho writes code that others can easily understand, use, and scale.

## Backoffice storefront modules (2026-07-12)

New editable-CRUD backoffice modules landed alongside public read APIs and Release-editor integrations. Key surface areas:

- **Purchase Orders** (`/purchase-orders`) — sits above Inventory in the sidebar; editable canonical PO records with a DealPOS seed job (`POST /api/v1/purchase-orders/sync-from-dealpos`). Once a PO leaves DRAFT, sync leaves it alone.
- **Preorders** (`/preorders`) — thin editor over `Release.preorder` + `Release.preorderEta`.
- **Vouchers** (`/vouchers`) — code / kind / value / min-order / window / usage / active; validator lives in `apps/api/src/vouchers/vouchers.validator.ts` and is reused by the public storefront endpoint.
- **Newsletter** (`/newsletter`) — Subscribers + Campaigns tabs. Send action is intentionally stubbed pending Resend / Mailchimp wiring.
- **Storefront (public)** — unauthenticated `GET /api/v1/storefront/releases`, `/preorders`, `/posts` (list + `:slug`), `POST /storefront/newsletter/subscribe`, `POST /storefront/vouchers/validate`. Rate-limited via `@nestjs/throttler`.
- **Release editor** — centered 940px layout, `Get details` (Discogs autofill), `Get media` (Discogs image gallery, re-hosted server-side), per-track preview popover with 4 sources (Apple, Bandcamp, SoundCloud, manual upload) and a "Fetch all previews from…" batch action.

### Env vars

All integrations degrade gracefully if unset — the corresponding endpoint returns 501 with a friendly reason.

- `DISCOGS_TOKEN` — Discogs personal access token (higher rate limit)
- `AWS_S3_BUCKET`, `AWS_S3_REGION`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` — S3 for uploads (falls back to `apps/api/uploads/` served at `/uploads/*`)

iTunes and Bandcamp need no auth.

## POS sales & payments (2026-11-13)

Till sales from the back-office POS are recorded in the **MF database only** (`PosSale`, `PosSaleLine`, `PosPayment`; module `apps/api/src/pos`). Nothing is written to DealPOS.

- `POST /api/v1/pos/sales` (staff): the server re-prices the cart from `Release`, applies the voucher (wins over a manual discount) or the manual discount, and takes the stock. No PPN is added: mediumformat.info runs under KLN, a non-PKP company, so shelf prices are final (`POS_TAX_RATE` and the register's `TAX_RATE` are both 0). Numbers look like `POS-YYMMDD-XXXXX` (WIB date).
- **Cash / EDC / DealPOS method** → `PAID` at once. EDC has no terminal integration: the cashier copies the approval code (required), RRN, card last 4 and type from the slip.
- **Xendit** → `PENDING`. The API creates a Xendit **Invoice** (one hosted page for QRIS, VA, e-wallet and card); the register shows it as a QR and polls `GET /pos/sales/:id`. The invoice webhook moves the sale to `PAID`, or `EXPIRED` (stock returned). `POST /pos/sales/:id/void` cancels a sale and returns stock; a sale already paid via Xendit must be refunded in Xendit first.
- Stock caveat: the DealPOS inventory sync overwrites `Release.stock` with DealPOS OnHand, so a POS decrement only lasts until the next sync.

### Xendit setup

Until both keys are set, Xendit endpoints answer 501 and the register shows "Xendit is not set up yet".

- `XENDIT_SECRET_KEY` — secret API key (Xendit dashboard → Settings → API keys; needs Money-in write).
- `XENDIT_CALLBACK_TOKEN` — the callback verification token (Settings → Webhooks).
- In Xendit → Webhooks, set **Invoices paid** to `https://mediumformat.info/api/v1/webhooks/xendit/invoice`.
- Optional `XENDIT_API_URL` (default `https://api.xendit.co`) for tests.

Put the keys in the API stack's `api.env` on the VPS, never in the repo. Test with a `xnd_development_…` key first.

### Web checkout paid through Xendit

Storefront orders (`POST /api/v1/storefront/orders`, module `apps/api/src/web-orders`) can be paid on Xendit's hosted page. Off by default.

- `XENDIT_WEB_CHECKOUT=on` (with the two Xendit keys above) turns it on. Off, or Xendit not configured, the order stays `PENDING` and staff confirm payment by hand, as before.
- Order created → stock reserved → invoice for the order total (QRIS, VA, e-wallet; no card) → reply carries `paymentUrl` and `paymentExpiresAt`; the storefront sends the shopper there and Xendit sends them back to `/order/:number`.
- Same callback URL as the POS. `XenditWebhookController` offers the event to the POS first, then to web orders. `PAID` → `PAID` (underpaid amounts are left pending); `EXPIRED` → `CANCELLED` with stock and voucher use returned; money arriving after a cancel keeps the order `CANCELLED`, sets `paidAt` and shows "Paid after cancel" in the back-office (refund in Xendit). In the Xendit dashboard tick "also notify when an invoice has expired" on **Invoices paid**, or `EXPIRED` never arrives.
- Lost callbacks: every 2 minutes `WebOrdersService.reconcileOverdue` asks Xendit (`GET /v2/invoices/:id`) about `PENDING` orders more than a minute past their window and applies the answer. If Xendit cannot say, the order keeps its stock and is asked about again. Until then the order page shows "Checking your payment".
- Xendit money on an order staff had already marked paid by hand sets `paidTwice`, and the back-office shows "Paid twice?". Staff check first: it is one payment if they marked it paid because they saw it in Xendit.
- Xendit failing at checkout cancels the order and returns the stock (502, the cart is kept). Staff moving an unpaid order to `PAID` or `CANCELLED` closes its invoice.
- `GET /storefront/orders/:number` is the public status (no personal data); `GET /storefront/orders/options` tells checkout whether to show "Pay now".
- Optional: `WEB_PAYMENT_WINDOW_MIN` (default 60, 5 to 1440) = how long items are held; `STOREFRONT_URL` (default `CORS_ORIGIN`) = where Xendit sends the shopper back.

### Delivery priced at checkout (shipping)

Module `apps/api/src/shipping`. The provider is a swappable adapter (`ShippingProvider`); Biteship (rates by postal code) is the first. Off by default: with no provider, delivery orders are confirmed by staff and not paid online, as before. Pickup is always paid online when Xendit is on.

- `SHIPPING_PROVIDER=biteship` plus `BITESHIP_API_KEY`, `BITESHIP_ORIGIN_POSTAL` (pickup postal code of the store) and `BITESHIP_COURIERS` (comma list, e.g. `jne,sicepat`). Half configured = off. Optional `BITESHIP_INSURANCE=on` (insured price, goods value as the insured amount); `BITESHIP_API_URL` points at a stand-in for tests and the sandbox. A new provider is one adapter plus one case in `shipping.provider.ts`.
- Weight: `Release.weightG` (back-office release form, "Packed weight") wins, else `SHIPPING_WEIGHT_G` = JSON grams per format, e.g. `{"LP":300,"CD":120}`, plus `SHIPPING_PACKAGING_G` once per parcel. There are no default weights: a format without one stops the quote (503, logged). Merch needs its own weight on the release.
- `POST /storefront/shipping/quotes` `{postalCode, lines}` → `{options}`, cached about 10 minutes per route and weight. Checkout sends only the chosen `shippingCode`; the server quotes again, uses its own price and answers 409 "options changed" if the courier is gone. `WebOrder.shippingIdr/shippingProvider/shippingCode/shippingLabel` keep what was chosen; the Xendit amount is the order total including shipping; a voucher discounts the items only.
- Delivery is always paid by the shopper on the storefront: the courier price is charged as quoted, in Jakarta and for big orders too. Free delivery happens only when admin or staff set it from the POS (not built yet). Storefront copy that promises free delivery has to be kept in step with this.
- Booking the courier pickup and printing labels is not built: staff do it in the Biteship dashboard.
- Stand-in for the sandbox: `fake-biteship.cjs` (prices are made up; postal `99xxx` = no courier, `98xxx` = provider failure).

## Stock by location, transfers & location reports (2026-11-28)

Module `apps/api/src/locations` (migration `20261128100000_location_stock`); back-office Inventory → Locations & Events and `/inventory/locations/:id`.

- **Model.** `Release.stock` stays the total (DealPOS OnHand). `LocationStock` holds the units of a release that are *away* from its home location — the Location whose `storeLocation` matches `Release.storeLocation` (else the first retail one). Home quantity = total − away. Consignment shops, pop-up events and other stores therefore always have explicit rows.
- **Move stock** (`POST /stock-transfers`): direct move, no in-transit state; refuses more than the source holds; records `StockTransfer` (`TRF-YYMMDD-XXXXX`) + lines. Releases are row-locked during the move.
- **Selling at a location.** POS has a "Selling at" picker (per device, `localStorage['mf-pos-location']`); `POST /pos/sales` takes `locationId` and draws stock from there; void/expiry returns it there. `POST /pos/sales/report` records what a consignment shop or a till-less event sold (PAID sale at that location, retail price, no PPN on top).
- **Reports** (`GET /locations/:id/report?from&to`): sales excl. PPN from MF POS + DealPOS invoices matched by `matchKey` (tag/outlet substring or exact customer), trend vs the previous equal period, daily series, sell-through, top sellers, stock on hand/value, units in/out, recent transfers. Consignment locations carry `commissionPct` → commission and net.
- A location that holds stock or has moves/sales can't be deleted — set it inactive.
