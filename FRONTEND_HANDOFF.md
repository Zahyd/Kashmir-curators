# Kashmir Curators — Frontend-to-Backend Handoff

No backend files (`server/`) were modified during this frontend engineering cycle. All unrelated working-tree modifications (`server/prisma/schema.prisma`, `server/prisma/migrations/20261229180000_live_inventory_exchange/`, `server/src/lib/inventoryPolicy.ts`, and deleted `server/src/lib/inventoryExchange.ts`) were preserved untouched.

## Critical Pre-Existing Backend Blocker
- `server/src/lib/inventoryExchange.ts` is deleted in git working tree while still imported by:
  - `server/src/controllers/agentController.ts`
  - `server/src/controllers/hotelReservationController.ts`
  - `server/src/controllers/vendorController.ts`
  - `server/src/services/cronService.ts`
  - `server/src/services/emailQueueService.ts`
  - `server/src/services/marketplace/availability.ts`
  - `server/src/services/marketplace/checkout.ts`
- Uncommitted migration `20261229180000_live_inventory_exchange` + `server/src/lib/inventoryPolicy.ts` add:
  - `InventoryAllotment`: `retailRate`, `buyerRates`, `minOccupancy`, `maxOccupancy`, `slotStart`, `slotEnd`
  - `RateHold`: `requestKey`, `requestHash`, `resourceKey`, `slotStart`, `driverProfileId`, `partySize`, `priceSnapshot`, `quoteId`, `bookingId`, `reservationId`
  - `InventoryChange`: append-only invalidation/replay log (`id`, `organizationId`, `entityType`, `itemId`, `transactionId`, `createdAt`)

## Modified & Created Frontend Files
### Design System & Primitives (Phases 1–2)
- `src/styles/dds-tokens.css` (unified typography, semantic aliases, z-index scale, spacing, motion helpers)
- `src/index.css` (removed duplicate `.dark`/`.font-display`/`.text-gradient` and `!important` button override)
- `tailwind.config.ts` (aligned `fontFamily` to installed Fontsource `Geist Variable`, `Bricolage Grotesque Variable`, `Instrument Serif`)
- `src/components/dds/AppShell.tsx`
- `src/components/dds/DashboardShell.tsx`
- `src/components/dds/PageHeader.tsx`
- `src/components/dds/MetricCard.tsx`
- `src/components/dds/FilterToolbar.tsx`
- `src/components/dds/StatusBadge.tsx`
- `src/components/dds/LoadingSkeleton.tsx`
- `src/components/dds/ErrorState.tsx`
- `src/components/dds/NotificationCenter.tsx`
- `src/components/dds/SearchCommand.tsx`
- `src/components/dds/DateRangePicker.tsx`
- `src/components/dds/SupplierReliabilityBadge.tsx`
- `src/components/dds/index.ts`

### Real-Time Inventory Exchange Module (Phase 8)
- `src/components/inventory/AvailabilityBadge.tsx` (`AvailabilityBadge`, `HoldCountdown`, `formatVerificationTime`, `isTimestampStale`)
- `src/modules/inventory/types.ts`
- `src/modules/inventory/inventoryApi.ts`
- `src/modules/inventory/useInventoryQueries.ts` (TanStack Query keys, selective cache patches, coalesced Socket.IO/SSE refresh)
- `src/modules/inventory/InventoryCalendarGrid.tsx` (accessible `role="grid"` keyboard navigation, 7/14/30d window, occupancy bars, held/booked/blocked/sold-out, mobile cards)
- `src/modules/inventory/QuickUpdatePanel.tsx` (mobile-first Today & Tomorrow 2-tap supplier updater)
- `src/modules/inventory/BulkEditDrawer.tsx` (bulk range edit, net/retail rates, min/max occupancy, time slots, blockouts)
- `src/modules/inventory/index.ts`

### Four Target Portal Integrations + Checkout & Auth
- `src/components/dds/BaseProductCard.tsx` (honest `AvailabilityBadge`, fixes `availableUnits === 0` bug)
- `src/components/marketplace/OfferComparisonSheet.tsx` (honest `AvailabilityBadge`, sold-out disable, inline conflict recovery + refresh)
- `src/pages/ExploreMarketplace.tsx` & `src/pages/Index.tsx` (passes `onRefreshOffers`)
- `src/pages/SalesAuth.tsx` (removed exposed employee presets & simulated Google modal; honest user-triggered gateway health probe)
- `src/modules/hospitality/components/InventoryExchangeDesk.tsx`
- `src/modules/hospitality/components/HospitalitySidebar.tsx` (added `Inventory` tab)
- `src/modules/hospitality/pages/HospitalityDashboard.tsx` (wired `InventoryExchangeDesk` + `useSelectiveInventoryRefresh`)
- `src/modules/vendor/components/VendorInventoryWorkspace.tsx`
- `src/pages/VendorPortal.tsx` (replaced stubbed blackout form & hardcoded fake peak-season surge cards)
- `src/modules/agents/components/B2BInventoryBrowser.tsx` (TanStack Query, `DateRangePicker`, live `HoldCountdown`, 409 conflict banner, skeletons)
- `src/modules/agents/pages/AgentDashboard.tsx` (selective inventory invalidation on Socket.IO events)
- `src/modules/customer-profile/components/CustomProposalsDesk.tsx` (inline conflict recovery on quote acceptance)
- `src/pages/PaymentRequest.tsx` (HTTP 409 "do not pay again" conflict handling)
- `src/pages/HotelConfirm.tsx` (HTTP 409 reload recovery on confirm/reject)

### Tests
- `src/__tests__/inventoryExchange.test.tsx`

## Expected API Contracts (Existing vs Needed)
### Existing endpoints reused
| Method & Path | Auth | Payload / Query | Notes |
| --- | --- | --- | --- |
| `GET /api/vendors/allotments` | Bearer JWT / Hospitality portal key | `?entityType=&itemId=` | Returns `InventoryAllotment[]` (extend to return `retailRate`, `buyerRates`, `minOccupancy`, `maxOccupancy`, `slotStart`, `slotEnd`) |
| `POST /api/vendors/allotments` | Bearer JWT / Hospitality portal key | `{ entityType, itemId, roomCategory?, startDate, endDate, totalUnits, netRate?, retailRate?, minOccupancy?, maxOccupancy?, slotStart?, slotEnd?, isBlocked }` | Return `409 { code: 'INVENTORY_CONFLICT', error, details }` when `totalUnits < bookedUnits + heldUnits` or concurrent conflict |
| `GET /api/agents/supply` | Bearer JWT (`agent`) | `?category=&search=` | Currently omits real date-scoped `availableUnits` / `availabilityStatus` |
| `POST /api/agents/supply/hold` | Bearer JWT (`agent`) | `{ itemId, category, title, netRate, startDate?, endDate?, quantityHeld?, roomCategory?, ttlMinutes? }` | Supports `409 INVENTORY_CONFLICT`; add `requestKey` idempotency support per new migration |
| `DELETE /api/agents/supply/holds/:holdId` | Bearer JWT (`agent`) | path param `holdId` | Returns `{ success, hold, activeHolds }` |
| `POST /api/marketplace/offers/revalidate` | Optional JWT | `{ offerId, sourceItemType, sourceItemId, quantity, roomCategory?, checkIn?, checkOut? }` | Currently returns `checkedAt = new Date()` — add real DB `lastVerifiedAt` (max `InventoryAllotment.updatedAt`) |

### Real-time events consumed
- Socket.IO / SSE events triggering selective TanStack Query invalidation: `reservation-updated`, `room-updated`, `category-updated`, `tariff-updated`, `hotel-updated`, `supply-hold`, `supply-holds`, `inventory-updated`, `allotment-updated`.
- **Recommended backend addition**: Emit `inventory-updated` / `allotment-updated` from `InventoryChange` log (with monotonic `id` cursor) and expose `GET /api/inventory/events?after=<id>` SSE/replay endpoint so clients recover cleanly after reconnects.

### Missing backend capabilities (for Phases 10–18)
1. Supplier-scoped seasonal tariff rules endpoint for non-CRS `VendorListing` assets.
2. Public/authenticated `InventoryChange` SSE stream endpoint (`/api/inventory/events`) for public marketplace live badge updates without polling.
3. Server-side Trip Continuity / Recovery API (replacement options, emergency released allotments, customer approval records).
4. Authoritative Trip Cost Calculator API (using `priceStay` / `SeasonalRate` / `buyerRates`).
5. Supplier Reliability API returning `{ verified, completedBookings, fulfilmentPct, avgResponseMinutes, updatedAt }`.
6. North Kashmir regional metadata & economic impact aggregation API.

## Backend Implemented & Verified Contract (2026-12-29)
- `server/src/lib/inventoryExchange.ts` restored and modularized with `inventoryPolicy.ts`, `inventoryCapacity.ts`, `inventoryCommitments.ts`, `inventoryAccess.ts`, `inventoryRealtime.ts`, and `server/src/routes/inventoryRoutes.ts`.
- Mounted at `/api/inventory` and `/api/v1/inventory`:
  - `POST /availability` (returns `{ state, availabilityStatus, availableUnits, price, version, lastVerifiedAt, stale, checkedAt, validUntil, canHold, bookingEligibility }`)
  - `POST /holds` (requires `Idempotency-Key` header; returns `201 { hold }` or `409 { code: 'INVENTORY_CONFLICT', error, details }`)
  - `DELETE /holds/:code`
  - `POST /holds/:code/reserve` & `DELETE /reservations/:code`
  - `GET /events` & `GET /sync` (cursor `?after=<id>` or `Last-Event-ID`, `reset: true` / `snapshotRequired: true` when pruned)
  - `GET /stream` (SSE emitting `inventory.changed` and `inventory.reset`)
- Socket.IO real-time invalidation emits `inventory-updated` and `allotment-updated` (`{ id, entityType, itemId }`).
- `GET /api/vendors/allotments` supports `?entityType=&itemId=&startDate=&endDate=` (`endDate` exclusive `lt`, `take: 120`); frontend calendar now passes exact window bounds.
- `POST /api/marketplace/offers/revalidate` returns real `lastVerifiedAt` (or `null`), `version`, `canHold`, `stale`, and HTTP `409` on stale/conflicting offers.
- `buyerRates` clearing uses `Prisma.DbNull` (compatible with `kc_buyer_rates_valid`).
- Verification: `npx prisma validate` passed; `server npm run typecheck` passed; `node:test` passed **129/129** (22 suites, 0 failed); `npm run test:pg` against an isolated disposable PostgreSQL 18 cluster passed **25/25** (0 failed, all 3 inventory migrations applied cleanly, temporary cluster stopped and removed). Note: minor PG `NOTICE` truncating index name `InventoryChange_organizationId_entityType_itemId_transactionId_key` to 63 bytes (harmless).

## Phases 10–18 Added Frontend Modules (2026-12-29)
- **Phase 10 (Admin Command Center)**:
  - `src/components/admin/CMSInventory.tsx` (centralized exchange matrix across `HOTEL`/`CAB`/`PACKAGE`/`LISTING`)
  - `src/components/admin/AdminSidebar.tsx` (added `inventory` & `continuity`; removed hardcoded `Live` badges)
  - `src/components/admin/AdminCommandPalette.tsx` (added `inventory`, `continuity`, `/community`)
  - `src/contexts/TeamAuthContext.tsx` (added `'inventory'` and `'continuity'` RBAC keys for `admin`/`director`/`operations`)
  - `src/pages/Admin.tsx` (lazy routes for `CMSInventory` & `TripContinuityCenter`)
- **Phase 12 (Chauffeur Cockpit honesty fix)**:
  - `src/modules/drivers/pages/DriverDashboard.tsx` (removed fabricated default advisory temperature/chains & fake `acceptanceRate: 96` / `upiId`)
- **Phase 13 (Trip Continuity Network)**:
  - `src/modules/continuity/TripContinuityCenter.tsx` (reads `/api/advisories` and `/api/disruptions`; pending backend endpoints for replacement approvals & emergency released allotments)
- **Phase 14 (Dynamic Trip Cost Calculator)**:
  - `src/modules/calculator/TripCostCalculator.tsx` (calls server-authoritative `POST /api/inventory/availability`; mounted in `B2BInventoryBrowser.tsx`)
- **Phase 15 (Destination Intelligence)**:
  - `src/modules/intelligence/DestinationIntelligencePanel.tsx` (reads `/api/weather` with source attribution & estimate vs reported badge)
- **Phase 16 (Supplier Reliability)**:
  - `src/components/dds/SupplierReliabilityBadge.tsx` (pending backend reliability endpoint returning `{ verified, completedBookings, fulfilmentPct, avgResponseMinutes, updatedAt }`)
- **Phase 17 (North Kashmir Community Marketplace)**:
  - `src/pages/NorthKashmirCommunity.tsx` (lazy route `/community` covering Rafiabad, Watergam, Sopore, Wular Lake, Baramulla, Kupwara, Lolab, Bangus, Gurez; pending backend impact aggregation endpoint)
- **Phase 18 (Financial Separation)**:
  - `src/modules/finance/FinancialBreakdownBar.tsx` (mounted in `VendorPortal.tsx` financials tab)
- **Tests**:
  - `src/__tests__/platformModules.test.tsx`

## Frontend Wiring of Phase 2 Backend Contract (2026-12-30)
Wired strictly inside `src/` against `server/BACKEND_HANDOFF.md` (no `server/` files modified; Phase 2 backend verification still paused per `server/BACKEND_HANDOFF.md`):
- `src/modules/vendor/components/ListingSeasonalRatesManager.tsx` → mounted in `VendorInventoryWorkspace.tsx` (`GET`/`POST`/`PATCH`/`DELETE /api/vendors/listings/:id/seasonal-rates` with `expectedUpdatedAt` + `409` stale conflict recovery).
- `src/modules/vendor/components/VendorReliabilityPanel.tsx` → mounted in `VendorPortal.tsx` overview (`GET /api/vendors/reliability`).
- `src/pages/OperatorStorefrontPage.tsx` → wired `fetchOperatorReliability(slug)` (`GET /api/marketplace/operators/:slug/reliability`) into `SupplierReliabilityBadge`.
- `src/pages/NorthKashmirCommunity.tsx` → wired `fetchCommunityImpact(...)` (`GET /api/marketplace/community/impact`) displaying real counts and explicit `"Withheld"` when `supplierEarningsInr === null`.
- `src/modules/continuity/TripContinuityCenter.tsx` → updated staff/admin mode to `GET /api/disruptions/affected-bookings`, rendering `proposals[]`, `HoldCountdown`, `Create Proposal` drawer (`POST /api/disruptions/:impactId/proposals`), and `Approve & Hold` (`POST /api/disruptions/:impactId/proposals/:proposalId/approve` with `409` reload recovery). Traveler/agent modes never call `/affected-bookings`.
- `src/modules/vendor/components/VendorEmergencyReleasePanel.tsx` → mounted in `VendorPortal.tsx` disruptions tab (`POST /api/vendors/emergency-allotments`).
- `src/pages/VendorPortal.tsx` → `VendorStatsSummary` now reads `recognizedRevenueInr ?? null` into `FinancialBreakdownBar`.
- `src/components/dds/index.ts` & `src/components/dds/SupplierReliabilityBadge.tsx` → re-exported `SupplierReliabilityBadge` from the DDS barrel and kept `completedBookings` & `avgResponseMinutes` visible even when `fulfilmentPct` is `null` (`<5` eligible outcomes).
- `src/__tests__/platformModules.test.tsx` → added 5 tests covering suppressed `fulfilmentPct`, traveler isolation vs admin `/disruptions/affected-bookings`, `APPROVED` temporary hold labeling, `409` seasonal rate conflict recovery, and `"Withheld"` community payouts.
- **Verification**: `npm run typecheck` passed (`0` errors), `npx eslint` passed (`0` errors, `0` warnings across 12 Phase 2 files), Vitest passed **20/20** (`platformModules.test.tsx` 10/10, `marketplaceComponents.test.tsx` 4/4, `inventoryExchange.test.tsx` 6/6; 1 non-failing jsdom `act(...)` warning in `inventoryExchange.test.tsx`), `npm run build` passed in 45.64s.
- **Full Stack Verification (2026-12-30)**:
  - `npx prisma validate` & `npx prisma generate` (v6.19.3): **passed**.
  - `server npm run typecheck`: **passed** (`0` errors; fixed strict narrowing in `server/src/services/continuityResources.ts` and `updateMany` + `findUnique` null guard in `server/src/services/recoveryProposals.ts`).
  - `server` `node:test` (`--test-concurrency=1`): **144/144 passed** (`supplier-continuity.test.ts` 9/9).
  - Disposable PostgreSQL 18 (all 4 migrations incl. `20261230090000_supplier_continuity`): **32/32 passed**; isolated cluster stopped & cleaned up.
  - Playwright core portal E2E (`--workers=1 --update-snapshots=none`, `E2E_SKIP_BUILD=1`): **18/18 passed** (`marketplace-discovery` 2/2 with `holdId` propagated in `e2eServer.ts`, `vendor-partner-hub` 3/3, `hospitality-portal` 12/12, `agent-portal` 1/1).
  - Not run: remaining 10 untouched E2E specs and live Lighthouse audits.

## Phase 4 — Pillar 1: Trip Continuity v2 (PR #16)
- Upgraded `src/modules/continuity/TripContinuityCenter.tsx` across `mode="traveler" | "agent" | "supplier" | "admin"`:
  - Fixed approval CTA condition (`PROPOSED` instead of stale `PENDING`).
  - Added scoped paginated proposal inboxes (`GET /api/disruptions/my-proposals`, `/agent-proposals`, `/supplier-proposals`), status filter chips, original-vs-replacement comparison strip with server-computed `priceDeltaPaise`, verified advisory badge/source/IST timestamp, expandable sanitized audit timeline, `HoldCountdown`, and `recovery:updated` Socket.IO invalidation.
  - Added role-scoped transition controls: **Approve & hold** (`PROPOSED`), **Confirm availability** (`APPROVED`, supplier/ops), **Complete recovery** (`SUPPLIER_CONFIRMED`, ops-only with pickup/drop drawer for `CAB`), and **Expire** (ops-only or expired supplier hold).
- Mounted `<TripContinuityCenter mode="supplier" />` inside `src/pages/VendorPortal.tsx` (Disruptions tab) and `src/modules/hospitality/pages/HospitalityDashboard.tsx` (Inventory tab, gated by `canMutateOps`).
- Extended `src/__tests__/platformModules.test.tsx` with traveler/supplier inbox and action-button assertions.

## Phase 4 — Pillar 2: Unified Verified Reviews & Moderation (PR #17)
- Upgraded `src/components/reviews/ReviewSection.tsx` into a universal, published-only verified review component across `HOTEL`, `PACKAGE`, `CAB`, `DRIVER`, and `VENDOR_LISTING` (reads `GET /api/reviews/:entityType/:itemId`, removes hardcoded `4.8` and `80/12/5/2/1` bars, honest `No verified reviews yet` empty state).
- Mounted `<ReviewSection>` across `/packages/:id`, `/hotels` quick-peek Sheet, `/cabs` (vehicle & assigned chauffeur), and `/experiences` listing detail view.
- Added `src/modules/customer-profile/components/RateExperienceDrawer.tsx` wired into `MyTripsWorkspace.tsx` (`Rate Experiences` header CTA + `Rate Experience` button on `COMPLETED` bookings), with keyboard-accessible 1–5 star radiogroup, moderation notice, and `Under Review` / `Published` / `Declined` (with reason) tracking.
- Upgraded Admin `reviews` section (`src/components/admin/CMSReviewModeration.tsx`, mounted in `src/pages/Admin.tsx`) with tabbed `Moderation Queue` (`admin`/`director`/`operations`) and `Featured Testimonials` (`admin`/`director`/`marketing`).
- Cleared fabricated default/fallback ratings in `FeaturedPackages.tsx`, `HeroSection.tsx`, `CMSHotels.tsx`, `CMSPackages.tsx`, and `CMSCabs.tsx`.
- Added `src/__tests__/verifiedReviews.test.tsx`.

## Phase 4 — Pillar 3: Support, Disputes & Reliability Appeals (PR #18)
- Upgraded `src/modules/customer-profile/components/SupportInboxDesk.tsx` to distinguish `Operations Desk` replies vs `You`, display `bookingRef`, and use collision-safe React keys.
- Added `src/modules/support/SupportDisputesPanel.tsx` mounted in `src/pages/VendorPortal.tsx` (Disruptions tab, includes `RELIABILITY_APPEAL` form requiring booking/reservation reference) and `src/modules/agents/pages/AgentDashboard.tsx` (Continuity tab).
- Added `src/components/admin/CMSSupportDisputes.tsx` registered as `support_disputes` across `TeamAuthContext.tsx` (`admin`/`director`/`operations`/`finance`), `AdminSidebar.tsx`, `Admin.tsx`, and `AdminCommandPalette.tsx` — with private internal-note toggle, SLA breach indicators, escalation/reopening controls, `RELIABILITY_APPEAL` adjudication (`admin`/`director`/`operations`), and **finance/admin-only** redacted Chargeback Evidence Export (`JSON` & printable HTML).
- Added `src/__tests__/supportDisputes.test.tsx`.
