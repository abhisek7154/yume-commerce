# Yume — 夢

**Yume — Role-Based E-Commerce Platform**  
*Where dreams meet everyday essentials.*

Yume is a Japanese-inspired design shop with separate buyer, seller and administrator workflows. The storefront pairs an ivory and lavender palette with original interior and product imagery. The print room shows current paintings with their catalog descriptions and prices. Visitors can browse each print, examine a close-up, and preview it framed. Sellers can add up to three more photographs per piece. The four-petal mark makes one turn on hover, keyboard focus or touch, then settles back into place. Motion follows the visitor’s reduced-motion preference.

![Yume storefront and product collection](docs/shop-desktop.png)

## Review the submission

| Destination | Status |
| --- | --- |
| [GitHub repository](https://github.com/abhisek7154/yume-commerce) | Application, source assets, tests and milestone history |
| [Feature pull request](https://github.com/abhisek7154/yume-commerce/pull/1) | Implementation and review history |
| Vercel frontend | [Live storefront](https://frontend-five-lemon-70.vercel.app/) connected to the Render API. |
| Render API | [Live API health](https://yume-commerce-api.onrender.com/api/health). The deployed API reports its current checkout mode at [/api/settings](https://yume-commerce-api.onrender.com/api/settings). Stripe test and simulated orders collect no money. |
| [Implementation report](docs/implementation-report.md) | Feature details, verification, challenges and limitations |

## Run locally

Install Node.js 22.19 or another supported Node 22 release at or above 22.13. Run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open [the local storefront](http://localhost:5173). The API exposes [its health endpoint](http://localhost:4000/api/health). A first local start creates the catalog and local demo accounts in `backend/data/`. The Vite development server proxies `/api` to port 4000.

Local browsing, login and studio management work without provider keys. The sign-in dialog has local demo-account shortcuts while `DEMO_ACCOUNTS` is enabled. Set `DEMO_PAYMENTS=true` to exercise the checkout flow without collecting money. For provider-backed test checkout, configure Stripe's server-side `sk_test_` key or Razorpay test credentials.

For a private production install, set `DEMO_ACCOUNTS=false` and configure a private `ADMIN_EMAIL` and `ADMIN_PASSWORD`. The private admin page is available at `/admin`, has no storefront navigation link, and requires that admin account. Server-side role checks still protect every admin API. Existing public demo accounts are disabled and their sessions revoked when a production instance starts with private-admin settings.

## Stack and structure

| Path | Purpose |
| --- | --- |
| `frontend/` | React, Vite, Lucide icons and locally bundled DM Sans and Instrument Serif fonts |
| `backend/` | Express, scrypt password hashing, signed Cloudinary requests, Razorpay Orders/Payments and Stripe Checkout Sessions |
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
| International pricing | The header switcher remembers INR, USD, EUR, GBP or JPY on this device. The bag, filters, Stripe test checkout and receipts use the selected currency. Razorpay uses INR. The shop uses fixed conversion factors based on the 10 December 2026 reference rates, with rounding per item. The factors are in [shared/pricing.mjs](shared/pricing.mjs). |
| Checkout and fulfillment | Buyers review the total and enter a delivery address before payment. Checkout records that address against the server-priced bag. Verified orders have a reference, payment mode and shipment history. Admins can record a carrier, tracking number, dispatch and delivery. |
| Dashboards | Buyers see their purchases. Sellers see the lines they supplied. Admins view sales totals, manage accounts and update order fulfillment. |
| Hosting and verification | Vercel builds the frontend workspace. Render service and database definitions are in the root Blueprint. See the deployment table for live status. |

## Environment

[.env.example](.env.example) lists every application setting. Values prefixed with `VITE_` are public at build time.

| Setting | Use |
| --- | --- |
| `PORT`, `FRONTEND_ORIGIN` | API listen port and exact permitted frontend origin, without a trailing slash |
| `DATABASE_URL` | PostgreSQL connection string, required in production |
| `LOCAL_DATA_DIR` | Development PGlite directory, relative to the backend workspace |
| `DEMO_ACCOUNTS` | Default on locally and off in production. Keep it off for a private installation. |
| `DEMO_PAYMENTS` | Default off. When true, enables a clearly labelled simulated checkout that creates demo orders but does not collect or verify payment. It takes precedence over Stripe and Razorpay keys. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Private admin identity, required when demo accounts are off. Minimum password length is 12. Startup reconciles this identity and disables other administrators. |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Cloudinary environment for signed uploads |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Keep these server-only. Use an `rzp_test_` key ID for testing or `rzp_live_` for real payments. Enable automatic capture in Razorpay. |
| `STRIPE_SECRET_KEY` | Keep this server-only. An `sk_test_` key enables Stripe hosted test checkout. When configured, Stripe test mode is preferred over Razorpay; no live Stripe key is accepted. |
| `VITE_API_BASE` | Optional API override. The default `/api` is proxied by Vite locally and by Vercel to the Render service in production. |

Demo accounts are created for local development only. If upgrading a database that already contains demo accounts, the first private startup disables those accounts and revokes their sessions. Store the private admin credentials and payment secrets in the hosting provider's secret environment settings, not in source control or `VITE_` variables.

## Deploy

1. In Render, create a Blueprint from this repository and its root [render.yaml](render.yaml). It provisions a free web service and a PostgreSQL database in Singapore with demo accounts disabled. Set `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `FRONTEND_ORIGIN`, and configure Cloudinary in Render's private environment settings. For Stripe test checkout, add an `sk_test_` value to `STRIPE_SECRET_KEY`; for Razorpay, use test credentials. To enable the no-charge simulation instead, set `DEMO_PAYMENTS=true`. Use Stripe's [test card numbers](https://docs.stripe.com/testing) only in test mode; test transactions do not move real funds.
2. Check `/api/health` on the assigned Render URL. A healthy database returns `{"status":"ok"}`.
3. In Vercel, import the repository with root directory `frontend`, preset Vite, build command `npm run build` and output directory `dist`. The checked-in Vercel rewrite forwards `/api/*` to the Yume Render service. For a different backend, change that rewrite or set `VITE_API_BASE` and redeploy.
4. Sign in with the private admin account at `/admin`. Public buyers can register, while seller accounts can be granted by the admin. Stripe test checkout redirects to Stripe-hosted checkout and finalizes an order only after Stripe confirms payment. Use test card details only.

The free Render plan has service sleep and database lifetime limits. [Render free instance documentation](https://render.com/docs/free)

## Verification

```sh
npm test
npm run build
npm run test:browser
```

The API tests start an isolated in-memory database and use a payment-provider fixture. The browser check starts its own API and Vite instances, opens installed Chrome, verifies desktop and mobile interactions, and checks logo motion and reduced-motion behavior. Set `BROWSER_CHANNEL=msedge` to use installed Edge. To refresh the screenshots, run `npm run test:browser -- --screenshots`.

### Mobile storefront and admin studio

<img src="docs/shop-mobile.png" alt="Mobile Yume storefront" width="260">

![Admin studio showing product management and sales statistics](docs/studio.png)
