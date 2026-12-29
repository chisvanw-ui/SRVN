# CHANGELOG — SUNRISE BUSINESS OS (ENTERPRISE REBUILD)

## [Rebuild Candidate — Isolated Development] — 2026-12-17
> Official version remains unchanged pending governance approval (reference baseline: `18.0.0-preview.100`).

### Added
- Complete modular Enterprise Glassmorphism UI supporting Light Mode, Dark Mode (`@custom-variant dark`), High Contrast Mode, Reduced Motion Mode, and Vietnamese/English localization.
- Verified multi-currency logistics calculation engine (`USD`, `VND`, `EUR`, `CNY`, `SGD`, `JPY`), TEU & ISO 6346 container validation, Air chargeable weight, LCL W/M, quotation profit/commission thresholds, and deterministic `Q2S-{quoteId}-V{version}` idempotency key.
- All 12 operational enterprise modules with interconnected live state, RBAC enforcement across 6 roles, and Maker-Checker shipment profit approval.
- Real Excel import/export (`xlsx`) for Pricing Tariffs, Quotations, and Multi-Sheet BI Executive Reports.
- Server-side Gemini AI Assistant (`/api/ai/assist`) powered by `@google/genai` Interactions API (`gemini-4-hydrogen`) with strict read-only advisory guardrails.
- Full PWA compliance via `vite-plugin-pwa` (Web App Manifest, Workbox service worker, 180/192/512/maskable PNG icons, in-app install button, offline status banner).
- Isolated QA PostgreSQL/Supabase relational schema proposal with RLS policies (`docs/DATABASE_ARCHITECTURE.sql`).
- Automated Vitest test suites covering financial calculations, idempotency, RBAC isolation, and Maker-Checker enforcement.
