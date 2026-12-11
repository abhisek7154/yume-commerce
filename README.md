# Yume — 夢

**Yume — Role-Based E-Commerce Platform**  
*Where dreams meet everyday essentials.*

Yume is a Japanese-inspired design shop with separate buyer, seller and administrator workflows. The storefront pairs an ivory and lavender palette with original interior and product imagery. The print room shows current paintings with their catalog descriptions and prices. Visitors can browse each print, examine a close-up, and preview it framed. Sellers can add up to three more photographs per piece. The four-petal mark makes one turn on hover, keyboard focus or touch, then settles back into place. Motion follows the visitor’s reduced-motion preference.

## Screenshots

The storefront and checkout captures show desktop and mobile layouts. Checkout and payment-management screenshots use isolated demo/test records; no real payment was collected.

<table>
  <tr>
    <th>Desktop storefront</th>
    <th>Mobile storefront</th>
  </tr>
  <tr>
    <td width="70%"><img src="docs/shop-desktop.png" alt="Desktop Yume storefront and featured paintings" width="100%"></td>
    <td width="30%"><img src="docs/shop-mobile.png" alt="Mobile Yume storefront and featured paintings" width="260"></td>
  </tr>
  <tr>
    <th>Desktop checkout</th>
    <th>Mobile checkout and payment options</th>
  </tr>
  <tr>
    <td width="70%"><img src="docs/checkout-desktop.png" alt="Desktop checkout with delivery form, Stripe test options, and direct UPI" width="100%"></td>
    <td width="30%"><img src="docs/checkout-mobile.png" alt="Mobile checkout payment options with Stripe test and direct UPI" width="260"></td>
  </tr>
  <tr>
    <th>Studio product management</th>
    <th>Admin payment management</th>
  </tr>
  <tr>
    <td width="50%"><img src="docs/studio.png" alt="Studio dashboard with product management and sales statistics" width="100%"></td>
    <td width="50%"><img src="docs/admin-payments.png" alt="Admin payment management showing an isolated demo payment" width="100%"></td>
  </tr>
</table>

## Review the submission

| Destination | Status |
| --- | --- |
| [GitHub repository](https://github.com/abhisek7154/yume-commerce) | Application, source assets, tests and milestone history |
| [Feature pull request](https://github.com/abhisek7154/yume-commerce/pull/1) | Implementation and review history |
| Vercel frontend | [Live storefront](https://frontend-five-lemon-70.vercel.app/) connected to the Render API. |
| Render API | [Live API health](https://yume-commerce-api.onrender.com/api/health). The deployed API reports `directUpi: true` and `paymentMode: "stripe-test"` at [/api/settings](https://yume-commerce-api.onrender.com/api/settings). |
| [Implementation report](docs/implementation-report.md) | Feature details, verification, challenges and limitations |

## Run locally

Install Node.js 22.19 or another supported Node 22 release at or above 22.13. Run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open [the local storefront](http://localhost:5173). The API exposes [its health endpoint](http://localhost:4000/api/health). A first local start creates the catalog and local demo accounts in `backend/data/`. The Vite development server proxies `/api` to port 4000.

Local browsing, login and studio management work without payment-provider keys. The sign-in dialog has local demo-account shortcuts while `DEMO_ACCOUNTS` is enabled. Checkout defaults to simulated mode. Stripe test or live checkout requires an explicit server-side `PAYMENT_MODE`, matching Stripe secret key, and webhook signing secret; card details are entered only on Stripe-hosted Checkout.

For a private production install, set `DEMO_ACCOUNTS=false` and configure a private `ADMIN_EMAIL` and `ADMIN_PASSWORD`. The private admin page is available at `/admin`, has no storefront navigation link, and requires that admin account. Server-side role checks still protect every admin API. Existing public demo accounts are disabled and their sessions revoked when a production instance starts with private-admin settings.

## Stack and structure

| Path | Purpose |
| --- | --- |
| `frontend/` | React, Vite, Lucide icons and locally bundled DM Sans and Instrument Serif fonts |
| `backend/` | Express, scrypt password hashing, signed Cloudinary requests and simulated payment records |
| `backend/src/schema.sql` | PostgreSQL schema, foreign keys, role checks, order snapshots and uniqueness constraints |
| `shared/` | Original seed catalog shared by the database initializer and standalone storefront preview |
| `scripts/browser-smoke.mjs` | Isolated browser checks and optional screenshot capture |

The local database runs through PGlite. On Render the API uses managed PostgreSQL through `pg`. Money is stored in integer paise. The backend calculates every checkout total.

## Feature completion

| Feature | How it works |
| --- | --- |
| Authentication | Registration creates a buyer account. Passwords are salted and hashed. Login issues a revocable two-day session. |
| Authorization | API routes check the current role and product owner. The private install has one configured admin; that account can manage users, products and fulfillment. |
| Catalog | The API combines keyword, category, minimum and maximum price, and sort order. The responsive grid opens product details and supports wishlist and bag actions. |
| Inventory | Sellers can list paintings with a title, medium, dimensions, price and photograph. Configured Cloudinary installations use signed uploads. Otherwise the shop resizes the photograph and saves it with the listing in PostgreSQL. Admins manage the entire catalog. |
| Wishlist and bag | Guests can add pieces, edit quantities and return to their bag on the same device. Signing in merges it with their account bag. Wishlists persist per account. |
| International pricing | The header switcher remembers INR, USD, EUR, GBP or JPY on this device. The bag, filters and demo checkout use the selected currency. The shop uses fixed conversion factors based on the 10 December 2026 reference rates, with rounding per item. The factors are in [shared/pricing.mjs](shared/pricing.mjs). |
| Checkout and fulfillment | Buyers review the server-priced bag and enter a delivery address. Saved addresses are private to the account, support multiple labels, and prefill the default at checkout. Demo checkout displays method icons and simulates outcomes without contacting a provider. Explicitly enabled Stripe Checkout uses methods enabled and eligible in the Stripe Dashboard, records verified payments and orders, and processes signed webhooks. Stripe card details stay on Stripe. Simulated refunds remain demo-only; manage live Stripe refunds in Stripe. |
| Dashboards | Buyers see purchases and their payment history. Sellers see the lines they supplied. Admins view sales totals, manage accounts, update fulfillment and review demo payments/refunds. |
| Hosting and verification | Vercel builds the frontend workspace. Render service and database definitions are in the root Blueprint. See the deployment table for live status. |

## Environment

[.env.example](.env.example) lists every application setting. Values prefixed with `VITE_` are public at build time.

| Setting | Use |
| --- | --- |
| `PORT`, `FRONTEND_ORIGIN` | API listen port and exact permitted frontend origin, without a trailing slash |
| `DATABASE_URL` | PostgreSQL connection string, required in production |
| `LOCAL_DATA_DIR` | Development PGlite directory, relative to the backend workspace |
| `DEMO_ACCOUNTS` | Default on locally and off in production. Keep it off for a private installation. |
| `PAYMENT_MODE` | Defaults to `demo`; `stripe-test` requires an `sk_test_` key and webhook secret; `stripe-live` requires an `sk_live_` key and webhook secret. A mismatch pauses checkout. |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Private backend-only Stripe credentials. Set them in Render's secret environment settings, never in `VITE_` variables, source control, or chat. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Private admin identity, required when demo accounts are off. Minimum password length is 12. Startup reconciles this identity and disables other administrators. |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Cloudinary environment for signed uploads |
| `VITE_API_BASE` | Optional API override. The default `/api` is proxied by Vite locally and by Vercel to the Render service in production. |

Payments stay in demo mode unless the server explicitly selects a matching Stripe mode and credentials. Configure Stripe's webhook endpoint as `https://<your-api>/api/webhooks/stripe` for `checkout.session.completed` and `checkout.session.async_payment_succeeded`; Checkout dynamically presents the payment methods enabled for the Stripe account and eligible for the currency. Start in `stripe-test`, then set `stripe-live` only when ready to accept real charges. Demo accounts are created for local development only. If upgrading a database that already contains demo accounts, the first private startup disables those accounts and revokes their sessions. Store private admin and payment credentials in hosting-provider secret settings.

## Deploy

1. In Render, create a Blueprint from this repository and its root [render.yaml](render.yaml). It provisions a free web service and a PostgreSQL database in Singapore with demo accounts disabled. Set `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `FRONTEND_ORIGIN`, and configure Cloudinary in Render's private environment settings if image uploads are needed. `PAYMENT_MODE` defaults to `demo`; keep it there until Stripe test keys and the webhook secret are configured privately.
2. Check `/api/health` on the assigned Render URL. A healthy database returns `{"status":"ok"}`.
3. In Vercel, import the repository with root directory `frontend`, preset Vite, build command `npm run build` and output directory `dist`. The checked-in Vercel rewrite forwards `/api/*` to the Yume Render service. For a different backend, change that rewrite or set `VITE_API_BASE` and redeploy.
4. Sign in with the private admin account at `/admin`. Public buyers can register, while seller accounts can be granted by the admin. In demo mode, `/api/settings` reports `paymentMode: "demo"` and checkout never contacts a provider. To activate test or live Stripe Checkout, set the corresponding server-side mode, key, and webhook secret in Render; then confirm `/api/settings` reports the selected Stripe mode. Live mode can charge customers.

The free Render plan has service sleep and database lifetime limits. [Render free instance documentation](https://render.com/docs/free)

## Verified deployed Stripe test checkout

On 11 December 2026, the live store completed a $9.59 USD purchase of Reed Water through Stripe-hosted test checkout. Yume confirmed order #3BBB1796, saved its Stripe test receipt, and cleared the purchased bag. Stripe reports the session paid and complete, with its checkout-completed webhook delivered. Render stores the private test key and webhook secret. The public storefront identifies this mode as test checkout.

## Verification

```sh
npm test
npm run build
npm run test:browser
```

The API tests start an isolated in-memory database and cover demo payment outcomes, Stripe mode/key validation, Checkout session verification, payment persistence, webhook signatures and idempotency, access control, and simulated refunds. The browser check starts its own API and Vite instances, verifies desktop/mobile interactions, checkout-mode gating, and reduced-motion behavior. Set `BROWSER_CHANNEL=msedge` to use installed Edge. To refresh the screenshots, run `npm run test:browser -- --screenshots`.

## Reviewing an order and receiving direct UPI transfers

Choose **Review order** from the bag to check delivery details and the payable total. Card and wallet shortcuts open Stripe Checkout. Apple Pay and Google Pay depend on Stripe eligibility on the shopper's device.

Set the private backend environment variable `UPI_PAYEE_VPA` to enable direct INR payments when demo accounts are disabled. Keep the receiving ID in the hosting provider's secret environment settings, not source control. These transfers use real money, including when Stripe is in test mode. Buyers see the recipient, amount, QR code and app link, then submit their 12-digit bank reference. They can reopen pending transfers from order history. Under **Admin / Payments**, match the reference and amount against your bank statement before confirming. Confirmation creates one fulfillment order.
