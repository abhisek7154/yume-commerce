# Yume — Implementation report

Yume is a Japanese-inspired shop for furniture, lighting and everyday objects. The React storefront uses an Express API and PostgreSQL. All prices are stored as integer paise and displayed in INR.

## Implementation and verification

| Area | Implementation | Verification |
| --- | --- | --- |
| Accounts | Passwords use salted scrypt hashes. A random bearer session expires after two days. The database stores the token digest. Registration assigns the buyer role. | Integration tests cover registration, login, role changes, disablement and logout. |
| Access control | The server reads the current role on every request. Admins manage accounts, products and fulfillment. Sellers edit their own listings and see their own order lines. Buyers see their purchases. | Requests made as each role exercise both allowed and denied operations. |
| Catalog | Keyword, category, inclusive price range and sort order are applied together in a parameterized query. The same six seed pieces supply the local shop and the standalone Vercel catalog preview. | API tests check combined filters. Browser checks cover search, filters, empty results and mobile layout. |
| Product images | An authorized seller or admin requests a signature. The browser sends the file directly to Cloudinary. The API verifies the returned upload receipt and delivery URL before saving the product. | The signing and receipt logic ran against fixtures. A cloud-account upload still needs configured credentials. Seed photography ships with the storefront. |
| Wishlist and bag | Both are private database records. The bag tracks quantities from 1 to 99. Removing the last unit deletes the line. The first add or save resumes after sign-in. | Browser checks save a piece, add another to the bag, change its quantity and reload. |
| Checkout | The server prices and snapshots the bag. Stripe test mode uses hosted Checkout Sessions and confirms payment status server-side. Razorpay test/live mode verifies callback signatures and captured payment details. Demo mode presents simulated UPI/card/net-banking choices, then creates a no-charge order without contacting a provider or collecting payment details. | Offline gateway tests cover provider session creation, unpaid-session rejection, repeated callbacks, verified order creation and cart clearing, alongside the simulated checkout path. |
| Order operations | An order records immutable product details. Sellers see totals for their own lines. Admins see overall sales, orders, inventory and account counts, and can update fulfillment status. | A mixed-seller order test checks seller totals, admin totals and the buyer’s updated status. |
| Hosting | The Vite workspace builds from `frontend/`. A Render Blueprint defines an Express service and managed PostgreSQL database. Vercel proxies same-origin API requests to Render. The bundled collection provides a browsing preview during a slow start or outage. Shopping actions use live product IDs. | Current hosting links and verification status are recorded in the [README](../README.md). |

## Engineering decisions

The first Vercel import used the initial scaffold and failed to find its HTML entry point. Adding the entry page and building the complete frontend workspace fixed the failure.

The local developer workflow needs only Node and npm. PGlite runs PostgreSQL in-process and persists under `backend/data/`. The hosted API uses a PostgreSQL connection pool and the same schema. Production startup requires `DATABASE_URL`.

Checkout can receive the same callback twice, and the buyer can update a bag while checkout is open. A transaction locks the payment attempt, enforces unique payment identifiers and subtracts the purchased quantities once. A test runs two verification requests concurrently to check this behavior.

A product can be removed after purchase. Soft deletion removes it from shopping lists while the order retains its name, image reference, price, quantity and original seller.

## Scope and remaining work

- Cloudinary uploads require provider settings. The public API reported Stripe test mode on 10 December 2026. The optional simulated checkout stores the selected method on the order. Provider-backed checkout depends on the corresponding merchant credentials.
- A received payment callback can be retried in the same browser tab. Recovery after a lost browser callback would require a webhook or a reconciliation job.
- The shop uses INR with delivery included. It does not model stock, refunds, shipping addresses or carrier integration.
- The Render configuration disables demo accounts and provisions one private administrator from server-side environment variables. Existing demo users are disabled on private startup.
