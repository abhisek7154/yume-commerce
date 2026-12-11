# Yume — Implementation report

Yume is a Japanese-inspired shop for furniture, lighting and everyday objects. The React storefront uses an Express API and PostgreSQL. All prices are stored as integer paise and displayed in INR.

## Implementation and verification

| Area | Implementation | Verification |
| --- | --- | --- |
| Accounts | Passwords use salted scrypt hashes. A random bearer session expires after two days. The database stores the token digest. Registration assigns the buyer role. | Integration tests cover registration, login, role changes, disablement and logout. |
| Saved addresses | Authenticated buyers can save multiple delivery addresses, choose a default, reuse it at checkout, update it or remove it. Address records are account-scoped and checkout uses a server-validated snapshot. | Backend tests cover persistence, default selection, validation and cross-account access. Browser smoke confirms checkout prefill after a successful demo order. |
| Access control | The server reads the current role on every request. Admins manage accounts, products and fulfillment. Sellers edit their own listings and see their own order lines. Buyers see their purchases. | Requests made as each role exercise both allowed and denied operations. |
| Catalog | Keyword, category, inclusive price range and sort order are applied together in a parameterized query. The same six seed pieces supply the local shop and the standalone Vercel catalog preview. | API tests check combined filters. Browser checks cover search, filters, empty results and mobile layout. |
| Product images | An authorized seller or admin requests a signature. The browser sends the file directly to Cloudinary. The API verifies the returned upload receipt and delivery URL before saving the product. | The signing and receipt logic ran against fixtures. A cloud-account upload still needs configured credentials. Seed photography ships with the storefront. |
| Wishlist and bag | Both are private database records. The bag tracks quantities from 1 to 99. Removing the last unit deletes the line. The first add or save resumes after sign-in. | Browser checks save a piece, add another to the bag, change its quantity and reload. |
| Checkout and payments | The server prices and snapshots the bag. Checkout defaults to demo; explicit `stripe-test` or `stripe-live` modes require a matching server-side key and webhook signing secret. Stripe-hosted Checkout displays account-enabled eligible payment methods. The API verifies completed sessions, persists orders and payment attempts, and accepts signed success webhooks idempotently. | Backend tests mock Stripe's API, verify key/mode safety, session validation, persistence, signed webhook handling and duplicate events. Browser smoke verifies checkout-mode gating. |
| Payment administration | Buyers can view demo and Stripe payment records. Admins can inspect attempts and record partial or full simulated refunds for demo payments. Live Stripe refunds remain managed in Stripe Dashboard. | Backend tests cover role restrictions, demo refund limits/idempotency and Stripe payment history. Browser smoke exercises the admin payment list and demo refund UI. |
| Order operations | An order records immutable product details. Sellers see totals for their own lines. Admins see overall sales, orders, inventory and account counts, and can update fulfillment status. | A mixed-seller order test checks seller totals, admin totals and the buyer’s updated status. |
| Hosting | The Vite workspace builds from `frontend/`. A Render Blueprint defines an Express service and managed PostgreSQL database. Vercel proxies same-origin API requests to Render. The bundled collection provides a browsing preview during a slow start or outage. Shopping actions use live product IDs. | Current hosting links and verification status are recorded in the [README](../README.md). |

## Engineering decisions

The first Vercel import used the initial scaffold and failed to find its HTML entry point. Adding the entry page and building the complete frontend workspace fixed the failure.

The local developer workflow needs only Node and npm. PGlite runs PostgreSQL in-process and persists under `backend/data/`. The hosted API uses a PostgreSQL connection pool and the same schema. Production startup requires `DATABASE_URL`.

Demo payment completion and refund recording run in database transactions with idempotency keys. Stripe Checkout is disabled unless an explicit mode, mode-matching secret key, and webhook secret are configured; successful Checkout sessions are verified server-side and synchronized through signed webhooks.

A product can be removed after purchase. Soft deletion removes it from shopping lists while the order retains its name, image reference, price, quantity and original seller.

## Scope and remaining work

- Cloudinary uploads require provider settings. Stripe live checkout remains inactive in production until the owner configures private Stripe credentials and webhook signing secret.
- Demo payments and refunds are simulations only. Real Stripe settlements, chargebacks, and refunds are handled by Stripe; in-app Stripe refund management is not implemented.
- The shop does not yet model stock reservations, shipping charges, carrier integrations or production returns.
- The Render configuration disables demo accounts and provisions one private administrator from server-side environment variables. Existing demo users are disabled on private startup.
