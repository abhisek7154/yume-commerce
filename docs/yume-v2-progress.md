# Yume 2.0 implementation progress

Last updated: 2026-12-11

Status values: Not started, In progress, Implemented locally, Tested locally, Deployed, Verified in production, Blocked by external configuration.

## Phase checklist

| Phase | Status | Current evidence and remaining work |
| --- | --- | --- |
| 1. Visual transformation | In progress | The existing responsive storefront has the Yume palette, bundled fonts, product states, and mobile layouts. The Print Room has a live-catalog carousel with autoplay, pause, slide selection, and touch swipe. The broader cinematic homepage, editorial sections, consistent premium redesign, and scroll effects remain. |
| 2. Interactive artwork experience | In progress | Product gallery supports extra photos, detail and illustrative wall views. Full-screen zoom, room visualizer, user room photos, sizing/frame variants, artist profiles, and admin-controlled exhibits remain. |
| 3. Product discovery | In progress | Live catalog search, categories, price filters, sorting, wishlist, and a product detail modal exist. Predictive search, history, comparison, recently viewed, variants, reviews, and URL-synced filters remain. |
| 4. Inventory and checkout | In progress | The authenticated bag, address capture, server-side totals, order snapshots, and private saved-address CRUD/default prefill are tested locally. Stock tracking/reservations, guest checkout, shipping/tax, coupons, invoices, and inventory history remain. |
| 5. Demo payments and provider architecture | Verified in production | Checkout is hard-locked to demo mode, regardless of provider credentials or runtime flags. Payment records, attempts, idempotency, simulated outcomes and refunds passed backend/browser tests. Render `/api/settings` reports `demo`; external provider checkout is unavailable. |
| 6. Customer accounts | In progress | Registration, login, logout, role-based account access, buyer orders, guest-bag merging, and persistent delivery addresses exist. Profile edits, reset/verification flows, session management, invoices, and deletion requests remain. |
| 7. Orders and returns | In progress | Buyers can see orders, payment history and fulfilment progress; admins can set shipment details and move orders forward. Simulated refund records exist. Cancellation/return workflows, support tickets, exports and downloadable receipts remain. |
| 8. Seller studio | In progress | Sellers manage owned listings and view their own order lines. Drafts, inventory/SKUs, CSV tools, analytics, reviews, storefront profiles, and simulated payout records remain. |
| 9. Administration | In progress | Admins manage accounts, products, shipment updates, basic database-backed totals, and demo payments/refunds. Moderation, returns, coupons, CMS, audit logs, and exportable reports remain. |
| 10. Content management | Not started | Homepage and editorial content are not yet database-managed. |
| 11. Customer engagement | Not started | Reviews, Q&A, newsletter, alerts, and notification centre are not yet implemented. |
| 12. Mobile and accessibility | In progress | Existing browser smoke tests cover desktop/mobile layout, reduced motion, navigation, shopping, and checkout flows. More viewport coverage, screen-reader review, and responsive dashboard testing remain. |
| 13. Security and reliability | In progress | Password hashing, expiring/revocable sessions, backend role checks, rate limits, security headers, parameterized queries, upload validation, and demo-only payment enforcement exist. Audit trails, expanded abuse tests, and pagination remain. |
| 14. Performance and SEO | In progress | Production bundle builds and image assets are optimized. Dynamic metadata, product routes/schema, sitemap/robots, Lighthouse measurements, and further query/performance work remain. |
| 15. Production deployment | In progress | Commit `d8129c0` is deployed to Vercel and Render. The Vercel deployment is Ready; Render is healthy and `/api/settings` reports `demo`. The saved-address changes are not deployed yet. |
| 16. Automated testing | In progress | 13 backend tests cover demo outcomes, saved-address privacy/defaults, idempotency, provider-disable enforcement and simulated refunds. Production build and browser smoke cover checkout safety, saved-address prefill and admin refunds. Inventory concurrency, CMS, returns, and remaining user workflows need coverage. |

## Deployed slice

| Feature | Files | Local verification | Deployment |
| --- | --- | --- | --- |
| Live painting hero carousel, pause/resume, slide indicators, touch swipe, off-screen pause, reduced-motion fallback | `frontend/src/PrintRoom.jsx`, `frontend/src/style.css`, `scripts/browser-smoke.mjs` | `npm run build`; `npm run test:browser` | Vercel production deployment `frontend-oyevv7vdc`; production alias serves its bundle. |
| Demo-only payment mode, persisted payment attempts/outcomes, buyer/admin history and simulated refunds | `backend/src/payments.js`, `backend/src/schema.sql`, `frontend/src/main.jsx`, `frontend/src/Studio.jsx` | `npm test` (12/12); `npm run build`; `npm run test:browser` | Vercel and Render deployed; `/api/settings` verified `demo`. |
| Private saved addresses, default-address prefill, demo-mode checkout safety gate | `backend/src/addresses.js`, `backend/src/schema.sql`, `frontend/src/ui.jsx`, `frontend/src/main.jsx` | `npm test` (13/13); `npm run build`; `npm run test:browser` | Not deployed yet. |

## Next implementation order

1. Finish saved-address browser verification, then deploy and verify prefill on the production checkout.
2. Add transaction-safe inventory, reservations and checkout validation.
3. Continue the full-storefront visual transformation and interactive art studio.
4. Expand account/order, seller/admin, CMS and engagement workflows with persistent records.
5. Measure responsive accessibility, SEO and performance; keep shipping and verifying remaining phases.

## Deployment and configuration notes

- Never place credentials or values from `.env` in this file.
- Current hosting: Vercel frontend and Render API/PostgreSQL.
- Payment mode is hard-locked to demo locally and in production. Provider credentials/configuration cannot enable external payment requests or redirects. Demo orders/refunds must be visibly labelled and must not represent collected money, real shipping, or real refunds.
- A feature is not complete solely because its UI exists; record persistence, validation, authorization, tests, and production verification before marking it complete.
