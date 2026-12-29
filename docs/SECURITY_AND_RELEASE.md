# SUNRISE BUSINESS OS — SECURITY, PR #28 LESSONS, PACKAGING & GO/NO-GO REVIEW

## 1. Security Hardening & Architecture Controls
- **Server-Side AI Isolation**: All `@google/genai` calls execute strictly inside `server.ts` (`/api/ai/assist`) using `process.env.GEMINI_API_KEY`. No API keys exist in client bundles, `vite.config.ts`, or local storage.
- **Read-Only AI Governance**: The system prompt and server boundary prevent Gemini AI from fabricating financial figures or executing write/approval mutations.
- **RBAC & Maker-Checker Enforcement**: Six enterprise roles enforce least-privilege access across Finance, BI, Quotation Approval, Profit Approval, and Administration. Both the domain engine (`canApproveShipmentProfit`) and proposed PostgreSQL constraint (`chk_profit_maker_checker`) block self-approval of shipment profit.
- **Idempotency & Duplicate Protection**: Converting a Won Quotation to a Shipment generates a deterministic `Q2S-{quoteId}-V{version}` key enforced both in application state and as a `UNIQUE` index in PostgreSQL.
- **Authentication & Sessions**: Server-side password verification uses `crypto.scryptSync` + `crypto.timingSafeEqual` and issues HMAC-SHA256 signed Bearer tokens held strictly in React memory (never persisted to `localStorage`).

## 2. Lessons Preserved from Reference PR #28 CI Failures
The reference PR #28 (`76d0fe27dbc2defc8e22518f9ff76497b8ca152d`) highlighted four common enterprise CI failure classes that this rebuild addresses structurally:
1. **TypeScript / Build Regression**: Strict TypeScript interfaces across all 12 domains verified with `tsc --noEmit` and `vite build`.
2. **Accounting / Rounding Drift**: Centralized currency rounding (`roundCurrency`) and USD/VND dual conversion verified via automated Vitest suites.
3. **RBAC / Policy Boundary Regressions**: Dedicated security regression test file (`src/domain/__tests__/rbacSecurity.test.ts`) guarding unauthorized role actions and Maker-Checker invariants.
4. **Environment / Secret Handling**: Clean `.env.example` placeholders with zero hardcoded secrets and graceful error propagation when optional services are unconfigured.

## 3. Build, PWA & Windows Desktop (Tauri) Instructions
### Web & PWA Build
```bash
npm install
npm test
npm run lint
npm run build
npm start
```
The production build outputs a complete installable PWA in `dist/` with `manifest.webmanifest`, Workbox Service Worker (`sw.js`), and compliant PNG icons (`180x180`, `192x192`, `512x512`, and `512x512` maskable).

### Windows Desktop Packaging (Tauri v2 Blueprint)
To build a signed Windows `.msi` / `.exe` installer on a Windows 11 CI runner with Rust & WebView2 installed:
1. Install Tauri CLI: `npm i -D @tauri-apps/cli`
2. Initialize against the built `dist/` bundle: `npx tauri init --app-name "Sunrise Business OS" --window-title "Sunrise Business OS" --dist-dir "../dist" --dev-url "http://localhost:3000"`
3. Build release installer: `npx tauri build --target x86_64-pc-windows-msvc`
4. Generate SHA-256 checksums for `.msi`/`.exe` artifacts prior to UAT sign-off.

## 4. Final GO / NO-GO Governance Recommendation
- **Application Functional & QA Readiness (Isolated Dev/QA)**: **GO** — All 12 modules, Enterprise Glassmorphism Design System, RBAC/Maker-Checker rules, Excel I/O, PWA build, and Vitest test suite pass cleanly.
- **Production / Live Cutover & SEC-005 Sign-Off**: **HOLD (MANUAL APPROVAL REQUIRED)** — Per safety rules, SEC-005 security review, isolated Supabase QA database migration, Playwright E2E suite on CI, Windows Tauri signing, and UAT pilot require explicit stakeholder approval before production deployment.
