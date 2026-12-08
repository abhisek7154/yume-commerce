# Yume — 夢

**Yume — Role-Based E-Commerce Platform**  
*Where dreams meet everyday essentials.*

Yume is a Japanese-inspired design shop with separate buyer, seller and administrator workflows. The storefront pairs an ivory and lavender palette with original interior and product imagery. Its four-petal logo opens on hover and keyboard focus. Motion follows the visitor’s reduced-motion preference.

![Yume storefront with the slow living edit and product collection](docs/shop-desktop.png)

## Review the submission

| Destination | Status |
| --- | --- |
| [GitHub repository](https://github.com/abhisek7154/yume-commerce) | Application, source assets, tests and milestone history |
| [Feature pull request](https://github.com/abhisek7154/yume-commerce/pull/1) | Implementation and review history |
| Vercel frontend | See the [deployment project](https://vercel.com/abhisek7154s-projects/frontend). Without a Render connection the storefront displays a labeled, browse-only catalog preview. |
| Render API | Blueprint included. Live service URL and provider-backed checkout verification are pending. |
| [Implementation report](docs/implementation-report.md) | Feature details, verification, challenges and limitations |

## Run locally

Install Node.js 22.19 or another supported Node 22 release at or above 22.13. Run these commands from the repository root.

```sh
npm ci
npm run dev
```

Open [the local storefront](http://localhost:5173). The API exposes [its health endpoint](http://localhost:4000/api/health). A first local start creates the catalog and demo accounts in `backend/data/`. The Vite development server proxies `/api` to port 4000.

Local browsing, login and studio management work without provider keys. To enable uploads or checkout, copy `.env.example` to `.env` at the repository root, fill in the matching provider settings and restart both processes. Use Razorpay **test** keys with automatic payment capture enabled.

## Test accounts

The local demo and the dedicated assessment sandbox use the following accounts. The sign-in dialog can fill them for you.

| Role | Email | Password |
| --- | --- | --- |
| Buyer | buyer@yume.example | YumeDemo24! |
| Sales person | sales@yume.example | YumeDemo24! |
| Admin | admin@yume.example | YumeDemo24! |

## Stack and structure

| Path | Purpose |
| --- | --- |
| `frontend/` | React, Vite, Lucide icons and locally bundled DM Sans and Instrument Serif fonts |
| `backend/` | Express, scrypt password hashing, signed Cloudinary requests and Razorpay Orders and Payments APIs |
| `backend/src/schema.sql` | PostgreSQL schema, foreign keys, role checks, order snapshots and uniqueness constraints |
| `shared/` | Original seed catalog shared by the database initializer and standalone storefront preview |
| `scripts/browser-smoke.mjs` | Isolated browser checks and optional screenshot capture |

The local database runs through PGlite. On Render the API uses managed PostgreSQL through `pg`. Money is stored in integer paise. The backend calculates every checkout total.

## Feature completion

| Feature | How it works |
| --- | --- |
| Authentication | Registration creates a buyer account. Passwords are salted and hashed. Login issues a revocable two-day session. |
| Authorization | API routes check the current role and product owner. An admin can change a user’s role or disable the account. |
| Catalog | The API combines keyword, category, minimum and maximum price, and sort order. The responsive grid opens product details and supports wishlist and bag actions. |
| Inventory | Sellers manage their own products. Admins manage the entire catalog. New images upload directly from the browser to Cloudinary. The API checks the upload receipt and stores the URL. |
| Wishlist and bag | Both persist per account. Buyers can adjust quantities, remove pieces and see their bag count across pages. |
| Checkout | The API creates a test order, verifies the callback signature, checks capture with Razorpay and records the purchase in a transaction. Repeat callbacks return the same receipt. |
| Dashboards | Buyers see their purchases. Sellers see the lines they supplied. Admins view sales totals, manage accounts and update order fulfillment. |
| Hosting and verification | Vercel builds the frontend workspace. Render service and database definitions are in the root Blueprint. See the deployment table for live status. |

## Environment

[.env.example](.env.example) lists every application setting. Values prefixed with `VITE_` are public at build time.

| Setting | Use |
| --- | --- |
| `PORT`, `FRONTEND_ORIGIN` | API listen port and exact permitted frontend origin, without a trailing slash |
| `DATABASE_URL` | PostgreSQL connection string, required in production |
| `LOCAL_DATA_DIR` | Development PGlite directory, relative to the backend workspace |
| `DEMO_ACCOUNTS` | Default on locally and off in production. The assessment Blueprint enables it. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Initial administrator for a fresh private database with demo accounts disabled. Minimum password length is 12. |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | Cloudinary environment for signed uploads |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` | Test-mode payment keys. The API accepts key IDs beginning with `rzp_test_`. |
| `VITE_API_BASE` | Set to the live Render HTTPS origin followed by `/api` in Vercel. Local development defaults to `/api`. |

Demo accounts are created once when the database is initialized. Changing the flag later does not remove existing accounts.

## Deploy

1. In Render, create a Blueprint from this repository and its root [render.yaml](render.yaml). It provisions a free web service and a PostgreSQL database in Singapore. Set `FRONTEND_ORIGIN` to your Vercel production origin and configure the provider credentials in Render.
2. Check `/api/health` on the assigned Render URL. A healthy database returns `{"status":"ok"}`.
3. In Vercel, import the repository with root directory `frontend`, preset Vite, build command `npm run build` and output directory `dist`. Set `VITE_API_BASE` to the Render URL including `/api`, then redeploy.
4. For live acceptance, sign in as a seller and upload a product image. Use a buyer account to find that product, add it to the bag and complete a Razorpay test purchase. Confirm the order in buyer history, seller orders and admin totals.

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
