# Kashmir Curators — Production Reliability & Error Fix Report

**Branch:** `fix/production-reliability-csp-auth` (branched from `origin/main` at `2e74653` after PR #14 merged)  
**Date:** 2027-01-01  
**Scope:** Root-cause fixes for Render/Neon schema migration failures (`500` on `/api/marketplace/community/impact`), `/api/agents/supply/holds` `403` & auth refresh loops, CSP `img-src`/map violations, clean-profile message-channel classification, and production readiness checks.

---

## 1. Confirmed Root Causes

| Priority | Live Symptom | Root Cause (Verified in Code / Runtime) |
|---|---|---|
| **P1 — DB & 500** | `public.InventoryChange does not exist` in Render logs; `GET /api/marketplace/community/impact` returning `500` | `render.yaml` executed `startCommand: npm start` without running `prisma migrate deploy`, and the live Render service runs on the **free** instance tier (which does not run paid `preDeployCommand`). Six migrations (`20261229180000_live_inventory_exchange` through `20261231120000_phase3_saas_fx_rbac_mfa`) were never applied to production. `checkDatabaseHealthWithClient()` in `server/src/lib/dbResilience.ts` only checked 6 legacy cab/driver tables, so live `/db-check` falsely reported `schemaReady: true` while `InventoryChange` was missing. `inventoryRealtime.ts` retried every `10s` forever, flooding logs. |
| **P2 — 403 & Auth Loop** | Repeated `GET /api/agents/supply/holds 403 (Forbidden)` spamming console | (1) `agentWorkspaceGuard` permits `admin`, `director`, and `operations` staff into `/agent`, but backend `supplyScope()` (`server/src/controllers/agentController.ts:1272-1275`) rejects any caller with `role !== 'agent'` or `propertyScope` set. `useAgentWorkspaceSync.ts` always polled `holds` regardless of caller role. (2) On `403`, `useAgentWorkspaceSync` called `refreshUserProfile()`. (3) `AuthContext.tsx` did **not** memoize `refreshUserProfile`, `fetchUserProfile`, or `logout` with `useCallback`, and `useAgentWorkspaceSync`'s socket/fetch `useEffect` depended on `refreshUserProfile` — creating an infinite loop (403 → `refreshUserProfile()` → `AuthProvider` re-render → new callback reference → effect teardown/reconnect → `fetchAll()` → `403`). (4) TanStack Query defaulted to `retry: 1` even on deterministic `401/403/404/409` responses. |
| **P3 — CSP Violations** | `36×` `img-src` CSP blocks on `/`, `/hotels`, `/cabs`; Leaflet + Nominatim blocks on `/cabs` | `vercel.json` only allowlisted 5 image hosts (`res.cloudinary.com`, `images.unsplash.com`, `lh3.googleusercontent.com`, `*.razorpay.com`, `kashmir-curators-api.onrender.com`). Live public catalog audit confirmed valid `200` partner images on `dynamic-media-cdn.tripadvisor.com`, `www.thelalit.com`, `content.skyscnr.com`, `static.vecteezy.com`, `www.vibrantfootsteps.com`, plus 4 curated packages on `encrypted-tbn0.gstatic.com`. On `/cabs`, Leaflet (`unpkg.com` JS/CSS), CartoDB tiles (`*.basemaps.cartocdn.com`), and Nominatim geocoding (`nominatim.openstreetmap.org`) were also blocked by CSP. Separately, **Hotel Hilltop**'s live DB URL (`lh3.googleusercontent.com/grass-cs/...`) returns **`403 Forbidden`** (expired temporary Google Maps image URL — not a CSP error). |
| **P4 — Message Channel** | `6× Uncaught (in promise) Error: A listener indicated an asynchronous response by returning true, but the message channel closed` | Clean extension-free Chromium inspection of `/`, `/hotels`, and `/cabs` did **not** reproduce the error. Full static scan of `src/` found **zero** `chrome.runtime`, `browser.runtime`, `MessageChannel`, `MessagePort`, `BroadcastChannel`, `window.postMessage`, `addEventListener('message')`, or `navigator.serviceWorker` listeners. **Classification:** browser extension noise (not application code). No console overrides or suppression hacks were added. |
| **P5 — Reliability** | Stale/misleading readiness, unstructured error logs, missing offline recovery notice | `/db-check` missed 12 newer schema tables, `inventoryHttp.ts` lacked `correlationId` & `SCHEMA_NOT_READY` (`503`) mapping, `errorHandler.ts` returned `500` instead of `503` for `P2021`/`P2022`/`42P01`/`42883`, production logs were plain text rather than structured JSON, and there was no global offline connectivity banner. |

---

## 2. Exact Modified & Created Files

### Created
- `server/scripts/migrate-deploy.mjs` — Safe, serialized Prisma migration runner (validates env without exposing credentials, prefers `DATABASE_URL_UNPOOLED`, retries transient Neon connectivity errors only, runs `migrate status` → `migrate deploy` → `migrate status`, aborts loudly on `P3009` or failure, never runs `migrate reset` or `db push --accept-data-loss`).
- `scripts/csp-policy.mjs` — Single source of truth generating and drift-checking `vercel.json` and `public/_headers` (Cloudflare Pages parity) with zero unrestricted wildcards (`*`, `https:`, `http:`, `wss:`).
- `public/_headers` — Cloudflare Pages–compatible headers file generated from `scripts/csp-policy.mjs` (also copied into `dist/_headers` by Vite).
- `src/lib/queryRetry.ts` — Shared `extractHttpStatus()` and `shouldRetryQuery()` helper disabling retries for `400/401/403/404/409/422`.
- `src/components/layout/OfflineStatusBanner.tsx` — Accessible `role="status"` offline notice reusing `useOnlineStatus()` and invalidating active queries upon reconnect.
- `src/__tests__/productionReliability.test.tsx` — Unit tests covering `canAccessAgentSupply`, `shouldRetryQuery`, wildcard-free CSP validation, zero `/agents/supply/holds` calls for non-`agent` roles, and the `403` circuit breaker.
- `PRODUCTION_FIX_REPORT.md` — This report.

### Modified
- `render.yaml` — Updated `startCommand` to `npm run start:with-migrate` (free-tier compatible; existing `plan` field preserved without upgrading).
- `server/package.json` — Added `start:with-migrate`, `migrate:status`, `migrate:deploy`.
- `server/src/lib/dbResilience.ts` — Added `REQUIRED_SCHEMA_TABLES` (18 tables across all migration phases) and `missingTables` reporting in `checkDatabaseHealthWithClient()`.
- `server/src/index.ts` — Updated `/db-check` and `/api/db-check` to return `503` with `status: 'degraded'` and `missingTables` whenever required migrations are missing (`/health-check` unchanged for Render liveness).
- `server/src/lib/inventoryRealtime.ts` — Added `P2021` / `InventoryChange` detection, exponential backoff (`10s → 20s → 40s → 60s`), deduplicated logging, and recovery log.
- `server/src/lib/inventoryHttp.ts` — Added `isSchemaNotReadyError()` (`P2021/P2022/42P01/42883` and `kc_settlement_members`), structured `503 SCHEMA_NOT_READY` response, and `correlationId` logging.
- `server/src/middleware/errorHandler.ts` — Mapped `P2021/P2022/42P01/42883` to `503 Database Schema Pending Migration` without leaking SQL details in production.
- `server/src/middleware/requestCorrelation.ts` — Emits structured JSON logs in production for `4xx`/`5xx` requests (`ts`, `level`, `event`, `correlationId`, `method`, redacted `path`, `status`, `durationMs`, `tenantId`).
- `server/__tests__/12-db-resilience-and-endpoints.test.ts` — Strengthened health-check test to assert 18-table readiness and `missingTables: ['InventoryChange']`.
- `package.json` — Added `csp:sync` and `csp:check` scripts.
- `vercel.json` — Regenerated verbatim from `scripts/csp-policy.mjs` (zero drift, explicit HTTPS origins only).
- `src/lib/portalRoutingEngine.ts` — Added `isB2BAgencyOrganization()`, `canAccessAgentSupply()`, and alias `canAccessAgentSupplyHolds()` mirroring backend `supplyScope()`.
- `src/contexts/AuthContext.tsx` — Added single-flight `fetchUserProfile`, 3s background refresh cooldown, `useCallback`-stabilized callbacks, `401`/`404` vs `403` separation, and TanStack Query cache clear on logout / account switch / cross-tab sign-out.
- `src/modules/agents/lib/agentApi.ts` — Preserved JSON error `code` field on thrown API errors so `AGENT_ACCESS_REVOKED` is detectable.
- `src/modules/agents/hooks/useAgentWorkspaceSync.ts` — Added `canFetchSupplyHolds` gating (fail-closed default `false`), per-source `deniedSourcesRef` `403` circuit breaker, cooldown-gated `401` refresh, ref-stabilized socket dependencies, and state reset on logout/identity change.
- `src/modules/agents/pages/AgentDashboard.tsx` — Computed `canUseAgencySupply = canAccessAgentSupply(user, portalAccess)` and passed it to `useAgentWorkspaceSync`, `B2BInventoryBrowser`, and `InventoryHoldsPanel`; manual hold refresh uses `{ force: true }`.
- `src/modules/agents/components/B2BInventoryBrowser.tsx` — Added `canManageSupply` guard disabling `useAgentSupplyQuery` with an honest agency-only notice for staff roles.
- `src/modules/agents/components/InventoryHoldsPanel.tsx` — Added `canManageHolds` guard rendering an honest agency-only notice for staff roles.
- `src/modules/inventory/useInventoryQueries.ts` — Switched `retry: 1` to `shouldRetryQuery(failureCount, error, 1)`.
- `src/App.tsx` — Switched global `QueryClient` retry to `shouldRetryQuery(failureCount, error, 1)` and mounted `<OfflineStatusBanner />`.
- `src/components/dds/ResilientImage.tsx` — Capped candidate retries at 8 URLs max and added `referrerPolicy="no-referrer"`.
- `src/components/marketplace/LiveAgentCard.tsx` — Added `referrerPolicy="no-referrer"` and `onError` fallbacks to initials/clean surface.
- `src/pages/Cabs.tsx` — Added idempotent element IDs, `crossOrigin = 'anonymous'`, load cleanup, and `onerror` fallback warning for dynamic Leaflet CSS/JS.

---

## 3. Database Migration Status (`server/prisma/migrations/`)

14 migrations exist in repository order (`migration_lock.toml` = `postgresql`):

1. `20260508103400_init`
2. `20261126183000_cab_driver_structured_columns_backfill`
3. `20261209160000_supplier_application_lifecycle`
4. `20261211073000_phase0_security_hardening`
5. `20261211140000_phase1_identity_scale_spine`
6. `20261212000000_phase2_supply_catalog_allotments`
7. `20261218000000_phase3_storefronts_meta_crm`
8. `20261219000000_phase4_consumer_marketplace`
9. `20261229180000_live_inventory_exchange` *(creates `InventoryChange`)*
10. `20261229200000_inventory_lifecycle` *(modifies `InventoryChange`)*
11. `20261229220000_inventory_integrity` *(modifies `InventoryChange`)*
12. `20261230090000_supplier_continuity` *(creates `ListingSeasonalRate`, `RecoveryProposal`, `kc_settlement_members()`)*
13. `20261231100000_phase2_ecommerce_core` *(creates `Coupon`, `CouponRedemption`, `Cart`, `CartItem`, `Invoice`)*
14. `20261231120000_phase3_saas_fx_rbac_mfa` *(creates `Subscription`, `FxRate`, `TeamInvite`, `UserMfa`)*

> Production DB was **not** modified during this run. Migrations 9–14 are pending on production until `migrate-deploy.mjs` runs via Render Start Command or manual operator execution.

---

## 4. Render Free-Tier & Neon Deployment Configuration

- `render.yaml` uses `startCommand: npm run start:with-migrate` (`node scripts/migrate-deploy.mjs && node dist/src/index.js`).
- **Required env vars on Render** (never logged by runner):
  - `DATABASE_URL` — Neon **pooled** URL (`-pooler...neon.tech`, `sslmode=require`)
  - `DATABASE_URL_UNPOOLED` — Neon **direct** URL (used automatically by `migrate-deploy.mjs` for Prisma advisory lock `72707369` and DDL)
- **Fail-fast behavior:** If either env validation fails, a migration is marked failed (`P3009`), or `prisma migrate deploy` fails, the script exits non-zero and **refuses to boot the server** against a mismatched schema.
- **Note on Render Blueprint vs Dashboard:** If the live Render service is not Blueprint-synced to `render.yaml`, update **Settings → Build & Deploy → Start Command** in Render Dashboard to `npm run start:with-migrate`. Note also that `render.yaml` specifies `plan: starter` while the live dashboard screenshot shows the **free** instance (50s cold-start spin-down). No plan upgrade was made.

---

## 5. Live Image Host Audit & Centralized CSP (Vercel + Cloudflare Pages)

Generated from `scripts/csp-policy.mjs` → synced to both `vercel.json` and `public/_headers` (validated via `npm run csp:check`):

| Host | Directive | Live Probe Result | Action / Status |
|---|---|---|---|
| `res.cloudinary.com` | `img-src` | `200` (urbania/dzire) | Primary CDN — permanent |
| `images.unsplash.com` | `img-src` | `200` (Taj Dal View) | Editorial/seed CDN — permanent |
| `images.pexels.com` | `img-src` | Allowlisted in `/api/proxy-image` | Permanent |
| `lh3.googleusercontent.com` | `img-src` | `403` on expired **Hotel Hilltop** `grass-cs` URL | Keep for OAuth avatars; **replace Hilltop URL in CMS** |
| `*.razorpay.com` | `img-src` | Checkout assets | Permanent |
| `kashmir-curators-api.onrender.com` | `img-src` / `connect-src` | API & QR proxy | Permanent |
| `*.basemaps.cartocdn.com` | `img-src` | Leaflet tiles (`/cabs`) | Permanent |
| `pics.avs.io` | `img-src` | Airline logos (`flightService.ts`) | Permanent |
| `dynamic-media-cdn.tripadvisor.com` | `img-src` | **`200 image/jpeg`** (Sukoon Houseboat) | Temporary allowlist → migrate to Cloudinary |
| `www.thelalit.com` | `img-src` | **`200 image/jpeg`** (The Lalit Grand Palace) | Temporary allowlist → migrate to Cloudinary |
| `content.skyscnr.com` | `img-src` | **`200 image/jpeg`** (Khyber Resort) | Temporary allowlist → migrate to Cloudinary |
| `static.vecteezy.com` | `img-src` | **`200 image/png`** (Toyota Innova Crysta) | Temporary allowlist → migrate to Cloudinary |
| `www.vibrantfootsteps.com` | `img-src` | **`200 image/jpeg`** (Pahalgam package) | Temporary allowlist → migrate to Cloudinary |
| `encrypted-tbn0.gstatic.com` | `img-src` | 4 curated packages (Google thumbnails) | **Temporary — migrate to Cloudinary and remove** |
| `unpkg.com` | `script-src` / `style-src` | Leaflet 1.9.4 JS/CSS (`/cabs`) | Active (consider bundling Leaflet locally later) |
| `nominatim.openstreetmap.org` | `connect-src` | `/cabs` geocoding autocomplete | Active |

No unrestricted wildcards (`*`, `https:`, `http:`, `wss:`) exist in any CSP directive.

---

## 6. Verification Results (Sequential, 1 Worker)

| Check | Result |
|---|---|
| `node scripts/csp-policy.mjs --check` | **PASS** — `vercel.json` and `public/_headers` in sync, zero wildcards |
| `npx prisma validate` | **PASS** — schema valid |
| `server`: `npm run typecheck` | **PASS** — 0 errors |
| `server`: targeted integration tests (`12-db-resilience`, `09-agent-portal-realtime`, `21-agent-financials-supply-schedule`, `27-agent-packages-marketplace`) | **PASS** — `14/14` passed |
| `server`: `migrate-deploy.mjs` invalid-env safety check | **PASS** — exited `1`, zero secret leakage |
| `server`: `npm run build` (`prisma generate && tsc`) | **PASS** — Prisma Client v6.19.3 generated, 0 TS errors |
| Frontend `npm run typecheck` (`tsconfig.app.json` + `tsconfig.node.json`) | **PASS** — 0 errors |
| Targeted ESLint on all modified/created TS/TSX/MJS files | **PASS** — 0 errors |
| `npm run lint:portal` | **PASS** — 0 errors (3 pre-existing warnings in untouched `MarketplaceContext.tsx`) |
| Vitest `npx vitest run --maxWorkers=1` | **PASS** — `19/19` files, `106/106` tests passed (incl. 4 new `productionReliability` tests) |
| Frontend `npm run build` (single-threaded) | **PASS** — built in `38.40s`, `dist/_headers` confirmed present |
| Playwright E2E (`agent-portal.spec.ts`, `marketplace-discovery.spec.ts`, `portal-rbac-routing.spec.ts`, `--workers=1`) | **PASS** — `10/10` passed in `1.8m` (verified single `403` on revoked-agent test with zero retry loop, WCAG axe-core, 375px–1920px responsive) |
| Local disposable PostgreSQL 16 migration run | **NOT RUN LOCALLY** — Docker Desktop engine is not running on this machine (`//./pipe/docker_engine` unavailable). Must pass CI job `PostgreSQL 16 Migration, Backfill & Constraint Gate` (`postgres:16-alpine`) on PR before merge. |

---

## 7. Unresolved Dependencies & Manual Operator Actions

1. **Hotel Hilltop broken image (`403 Forbidden`)**: Upload a verified permanent photo in **Admin → Hotels CMS** to replace the expired `lh3.googleusercontent.com/grass-cs/...` URL.
2. **Migrate external image hosts to Cloudinary**: Replace the 4 `encrypted-tbn0.gstatic.com` package URLs and 5 third-party hotel/cab/package URLs with Cloudinary assets (`res.cloudinary.com/dctbgxbbt/...`), then remove them from `scripts/csp-policy.mjs` and run `npm run csp:sync`.
3. **Render Dashboard Start Command**: Confirm Render uses `npm run start:with-migrate` (Blueprint-sync `render.yaml` or update manually in Render Dashboard) and verify `DATABASE_URL_UNPOOLED` is set to the Neon **direct** (non-`-pooler`) URL.
4. **Prisma 7 deprecation notice**: Non-blocking warning about `package.json#prisma` config; schedule migration to `prisma.config.ts` in a dedicated PR.

---

## 8. Exact Production Deployment & Rollback Steps

### Deploy (after PR passes all 11 CI checks including PG16 Gate and merges to `main`)
1. Confirm **Neon** has a recent branch/point-in-time snapshot before running migrations.
2. In **Render Dashboard → `kashmir-curators-api` → Environment**, confirm `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct) are present.
3. Optional dry check locally/via shell (read-only): `cd server && npm run migrate:status`.
4. Ensure Render Start Command is `npm run start:with-migrate`, then deploy `main` (Vercel deploys automatically; `vercel.json` CSP applies immediately).
5. Post-deploy verification:
   - `GET https://kashmir-curators-api.onrender.com/db-check` returns **`200`** with `"schemaReady": true` (no `missingTables`).
   - `GET https://kashmir-curators-api.onrender.com/api/marketplace/community/impact` returns **`200`** with real DB aggregates.
   - Open `https://kashmir-curators.vercel.app/`, `/hotels`, `/cabs` in DevTools → verify **0 CSP errors** and Leaflet map + Nominatim search load on `/cabs`.
   - Sign in as an **admin/staff** user and open `/agent` → verify **0 requests** to `/api/agents/supply/holds` or `/api/agents/supply`.
   - Sign in as an **approved B2B agent** and open `/agent` → verify holds and wholesale supply load normally.

### Rollback
- **Frontend (Vercel):** Instant rollback in **Vercel Dashboard → Deployments → previous green deployment → Promote to Production**.
- **Backend (Render):** Roll back to previous Render deploy; **do not** run `prisma migrate reset` or drop migrated columns/tables (all 6 pending migrations are additive/idempotent). If a migration ever marks `P3009` failed, inspect `_prisma_migrations` in Neon SQL Editor, fix root cause, and mark via `prisma migrate resolve --rolled-back <migration_name>` or `--applied <migration_name>` before redeploying.
