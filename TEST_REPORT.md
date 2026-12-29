# TEST REPORT & RELEASE ARTIFACT EVIDENCE — SUNRISE BUSINESS OS

Date: `2026-12-17`
Environment: Isolated Development & QA Sandbox (Synthetic Data Only)

## 1. Automated Verification Executed
| Suite / Check | Command | Result | Details |
| :--- | :--- | :--- | :--- |
| TypeScript Static Type Check | `npm run lint` (`tsc --noEmit`) | **PASS** | 0 type errors across all 12 modules, domain engines, and server routes |
| Production & PWA Build | `npm run build` (`vite build`) | **PASS** | Compiled client bundle + Workbox `sw.js` + `manifest.webmanifest` |
| Logistics Math & Idempotency Tests | `npm test` (`src/domain/__tests__/logisticsEngine.test.ts`) | **PASS (6/6)** | Multi-currency FX, TEU & ISO 6346 container check, Air CW / LCL W/M, Quotation GP/Net/Commission/Thresholds, Idempotent Q2S conversion, Cost Variance & Executive KPIs |
| RBAC & Maker-Checker Security Tests | `npm test` (`src/domain/__tests__/rbacSecurity.test.ts`) | **PASS (4/4)** | Sales Executive isolation, Finance Controller boundaries, Maker-Checker self-approval block, unauthorized role rejection |

## 2. Unexecuted / External CI Checks (Explicitly Disclosed)
- **Playwright Browser E2E Suite**: Not executed in this container; requires CI runner with Playwright browser binaries.
- **External Supabase Live QA Migration**: Not executed automatically per isolation rules; SQL proposal saved in `docs/DATABASE_ARCHITECTURE.sql`.
- **Windows Desktop Tauri Installer**: Not compiled in Linux sandbox; Windows CI build instructions documented in `docs/SECURITY_AND_RELEASE.md`.

## 3. Actual Generated PWA Release Artifact SHA-256 Checksums (`dist/`)
```text
3aca6611e2844e0d27f887bb47c6cb5e86689bafc1bd18562eb4aaa7e3345682  dist/index.html
6cc50a9478e6744fb04fccec4a1ea4d98fdc5ee11631654e285089b34410ef93  dist/manifest.webmanifest
60260f13d12e7ea5e45ad8e3485fb898954ba6395d8e6be867f412c23ce6f89783  dist/sw.js
bab0d36546016f865bbaa2122e096975883d435d8e6be867f412c23ce6f89783  dist/pwa-192x192.png
a3c27412c459ea266fb10ff50c95cb0183696cac4b06d1949b3919de3569705b  dist/pwa-512x512.png
e15b23c0c799b42260564f99d7a0c56b0da230380a01457e4ce0c6cad695c998  dist/pwa-maskable-512x512.png
ac2b9252a40dd2358f3e1805fa340ac3a50623c4ba5cf53b1a30ea7aac41a564  dist/apple-touch-icon.png
```
