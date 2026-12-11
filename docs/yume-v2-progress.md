# Yume 2.0 implementation progress

Last updated: 2026-12-11

Status values: Not started, In progress, Implemented locally, Tested locally, Deployed, Verified in production, Blocked by external configuration.

## Phase checklist

| Phase | Status | Current evidence and remaining work |
| --- | --- | --- |
| 1. Visual transformation | In progress | The responsive storefront now includes live-product editorial sections and headlines, scroll-triggered reveals, refined warm-paper colours, and animated navigation; the Print Room retains carousel controls and reduced-motion behavior. Broader customer/seller/admin restyling and additional transition polish remain. |
| 2. Interactive artwork experience | In progress | Product gallery supports extra photos, detail and illustrative wall views. Full-screen zoom, room visualizer, user room photos, sizing/frame variants, artist profiles, and admin-controlled exhibits remain. |
| 3. Product discovery | In progress | Live catalog search, categories, price filters, sorting, wishlist, and a product detail modal exist. Predictive search, history, comparison, recently viewed, variants, reviews, and URL-synced filters remain. |
| 4. Inventory and checkout | In progress | The authenticated bag, address capture, server-side totals, order snapshots, private saved-address CRUD/default prefill, and demo-mode checkout safety gate are implemented and tested locally; saved-address code is deployed. Stock tracking/reservations, guest checkout, shipping/tax, coupons, invoices, and inventory history remain. |
| 5. Stripe checkout and payment architecture | In progress | Demo remains the safe default. Explicit Stripe test/live modes require matching server-side keys and signed webhooks; hosted Checkout displays Dashboard-enabled eligible methods. Session verification, payment persistence, signed webhook handling and idempotency are tested locally. Render remains in demo mode until the owner configures credentials privately; live payment is not production-verified. Stripe refunds remain Dashboard-managed. |
| 6. Customer accounts | In progress | Registration, login, logout, role-based account access, buyer orders, guest-bag merging, and persistent delivery addresses exist. Profile edits, reset/verification flows, session management, invoices, and deletion requests remain. |
| 7. Orders and returns | In progress | Buyers can see orders, payment history and fulfilment progress; admins can set shipment details and move orders forward. Simulated refund records exist. Cancellation/return workflows, support tickets, exports and downloadable receipts remain. |
| 8. Seller studio | In progress | Sellers manage owned listings and view their own order lines. Drafts, inventory/SKUs, CSV tools, analytics, reviews, storefront profiles, and simulated payout records remain. |
| 9. Administration | In progress | Admins manage accounts, products, shipment updates, basic database-backed totals, and demo payments/refunds. Moderation, returns, coupons, CMS, audit logs, and exportable reports remain. |
| 10. Content management | Not started | Homepage and editorial content are not yet database-managed. |
| 11. Customer engagement | Not started | Reviews, Q&A, newsletter, alerts, and notification centre are not yet implemented. |
| 12. Mobile and accessibility | In progress | Existing browser smoke tests cover desktop/mobile layout, reduced motion, navigation, shopping, and checkout flows. More viewport coverage, screen-reader review, and responsive dashboard testing remain. |
| 13. Security and reliability | In progress | Password hashing, expiring/revocable sessions, backend role checks, rate limits, security headers, parameterized queries, upload validation, explicit Stripe mode/key matching, and timestamped Stripe webhook signatures exist. Audit trails, expanded abuse tests, and pagination remain. |
| 14. Performance and SEO | In progress | Production bundle builds and image assets are optimized. Dynamic metadata, product routes/schema, sitemap/robots, Lighthouse measurements, and further query/performance work remain. |
| 15. Production deployment | In progress | Vercel reports a READY production deployment for commit `8bf7013`, and the production alias serves its updated bundle. The Render API is healthy and `/api/settings` reports `demo`, but its running commit cannot be independently confirmed from the public endpoints. Saved-address behavior still needs an authenticated production-flow check. |
| 16. Automated testing | In progress | 14 backend tests cover demo outcomes, saved-address privacy/defaults, Stripe session verification, signed webhooks, idempotency and simulated refunds. Production build and browser smoke cover checkout-mode gating, saved-address prefill and admin refunds. Inventory concurrency, CMS, returns, and remaining user workflows need coverage. |

## Deployed slice

| Feature | Files | Local verification | Deployment |
| --- | --- | --- | --- |
| Live painting hero carousel, pause/resume, slide indicators, touch swipe, off-screen pause, reduced-motion fallback | `frontend/src/PrintRoom.jsx`, `frontend/src/style.css`, `scripts/browser-smoke.mjs` | `npm run build`; `npm run test:browser` | Vercel production deployment `frontend-oyevv7vdc`; production alias serves its bundle. |
| Demo checkout and persisted demo payment attempts/outcomes, buyer/admin history and simulated refunds | `backend/src/payments.js`, `backend/src/schema.sql`, `frontend/src/main.jsx`, `frontend/src/Studio.jsx` | `npm test`; `npm run build`; `npm run test:browser` | Vercel and Render deployed; `/api/settings` verified `demo`. |
| Explicit Stripe test/live checkout, server verification, signed webhooks and persistent Stripe payments | `backend/src/payments.js`, `backend/src/schema.sql`, `backend/src/config.js`, `backend/src/app.js` | `npm test` (14/14); `npm run build`; `npm run test:browser` | Implemented and locally verified; Vercel production deployment `dpl_G2Fq33gKQSfQeK3BCkSaUXn8sfrx` is READY for commit `8bf7013`. Render remains in demo mode; backend commit and Stripe test checkout are not production-verified. |
| Private saved addresses, default-address prefill, demo-mode checkout safety gate | `backend/src/addresses.js`, `backend/src/schema.sql`, `frontend/src/ui.jsx`, `frontend/src/main.jsx` | `npm test` (13/13); `npm run build`; `npm run test:browser` | Deployed to Vercel and Render; API route presence/auth verified, full authenticated production flow remains to be verified. |
| Live-catalog editorial homepage, artwork-led headlines, scroll reveals and responsive transitions | `frontend/src/Catalog.jsx`, `frontend/src/PrintRoom.jsx`, `frontend/src/style.css`, `scripts/browser-smoke.mjs` | `npm test`; `npm run build`; `npm run test:browser` | Deployed to Vercel in `82888f9`; the production page shows the new artwork headline and editorial collection. |

## Next implementation order

1. Confirm Render has deployed `8bf7013`; configure Stripe test credentials and webhook privately, then verify test checkout before considering live mode. Keep demo as the production default until then.
2. Finish saved-address browser verification, then add transaction-safe inventory, reservations and checkout validation.
3. Continue the full-storefront visual transformation across buyer, seller, and admin areas, then build the interactive art studio.
4. Expand account/order, seller/admin, CMS and engagement workflows with persistent records.
5. Measure responsive accessibility, SEO and performance; keep shipping and verifying remaining phases.

## Deployment and configuration notes

- Never place credentials or values from `.env` in this file.
- Current hosting: Vercel frontend and Render API/PostgreSQL.
- Payment mode defaults to demo. Only explicit `PAYMENT_MODE=stripe-test` or `PAYMENT_MODE=stripe-live`, a matching private Stripe key, and a valid webhook secret enable hosted Stripe Checkout. Never place credentials in this file. Demo orders/refunds must be visibly labelled and must not represent collected money, real shipping, or real refunds.
- A feature is not complete solely because its UI exists; record persistence, validation, authorization, tests, and production verification before marking it complete.
