# Kashmir Curators backend handoff

## Phase 2 Backend Contract

**30 December 2026 · Implemented in source, unverified.** No validation, client generation, typecheck, test run, database connection, migration execution or deployment was performed for Phase 2. The generated Prisma client must be refreshed before running this revision. The counts below distinguish historical results from new test definitions.

### Change set

Paths are relative to `server/`. This list covers Phase 2 edits only; earlier uncommitted exchange work remains in place.

| Modified files | Purpose |
| --- | --- |
| `prisma/schema.prisma`, `__tests__/pg/disposable.ps1` | New relations and fourth migration in the isolated runner |
| `src/lib/inventoryPolicy.ts`, `src/lib/inventoryCapacity.ts`, `src/services/marketplace/availability.ts` | Listing tariff selection in individual and batched inspections; optional daily physical capacity for emergency releases |
| `src/lib/inventoryExchange.ts` | Optional `onPublished(tx, before, after)` inside the existing publication transaction |
| `src/routes/vendorRoutes.ts`, `src/routes/marketplaceRoutes.ts`, `src/routes/disruptionRoutes.ts` | Route registration and existing authentication middleware |
| `src/controllers/vendorController.ts`, `src/controllers/hotelController.ts`, `src/lib/cache.ts` | Revenue field and aggregate cache invalidation after verification and settlement writes |
| `src/controllers/disruptionController.ts`, `src/services/disruptionService.ts` | Tenant-scoped affected bookings with proposal summaries; persist the original booking organization on new impacts |
| `__tests__/helpers/inMemoryPrisma.ts` | In-memory model delegates, timestamps, defaults and relations |

| New files | Purpose |
| --- | --- |
| `prisma/migrations/20261230090000_supplier_continuity/migration.sql` | Additive PostgreSQL DDL |
| `src/lib/inventoryHttp.ts`, `src/controllers/listingSeasonController.ts` | Shared HTTP errors and service dates; `listingSeasonalRates` |
| `src/controllers/marketplaceMetricsController.ts` | `operatorReliability`, `vendorReliability`, `getCommunityImpact` |
| `src/services/marketplace/reliability.ts`, `src/services/marketplace/communityImpact.ts` | Parameterized outcome, response, region and payout aggregates |
| `src/services/continuityResources.ts`, `src/services/recoveryProposals.ts`, `src/services/emergencyAllotments.ts` | Supplier/advisory checks, `createRecoveryProposal`, `approveRecoveryProposal`, `proposalView`, `publishEmergencyAllotment` |
| `__tests__/supplier-continuity.test.ts`, `__tests__/pg/supplier-continuity.pg.test.ts` | HTTP, policy, isolation, database and concurrency regression cases |
| `BACKEND_HANDOFF.md` | This contract |

### Authentication and errors

All vendor routes below use `authenticateToken` and `requireVerifiedVendorOrStaff`. The live inventory scope checks identity, agency/supplier approval where applicable, organization status and grants. Vendor roles are `supplier` and `vendor`; authorized staff roles are `admin`, `director` and `operations`. A listing must belong to the active organization. Suppliers additionally need the listing's `vendorId` to match their user or supplier ID. A property-limited credential cannot manage listing tariffs or whole trips. Hotel emergency releases honor the live property grant. Private responses use `private, no-store`.

Malformed input returns 400, missing authentication 401, insufficient scope or verification 403, and missing records 404. Resources outside the caller's grant can return 403 before lookup. Inventory races, overlap, stale prices, capacity loss, expired proposals and inactive publication windows use 409 via `inventoryConflict` / `conflictBody`:

```json
{"code":"INVENTORY_CONFLICT","error":"Replacement terms have changed. Request a new proposal.","details":{}}
```

On 409 refresh the selection before the next decision. Never trigger another charge based on an inventory conflict.

### Listing seasonal tariffs

Base path: `/api/vendors/listings/:id/seasonal-rates`.

| Method and suffix | Input | Success |
| --- | --- | --- |
| GET | None | 200 array of rules, including inactive drafts |
| POST | `seasonName`, `startDate`, `endDate`, one of `flatRate` or `multiplier`, optional `isActive` (default true) | 201 rule |
| PATCH `/:rateId` | Partial rule; optional `expectedUpdatedAt` from the last response | 200 updated rule |
| DELETE `/:rateId` | Optional `?expectedUpdatedAt=<ISO timestamp>` | 200 `{"success":true}` |

Rule shape:

```json
{"id":"rate-id","listingId":"listing-id","seasonName":"Winter","startDate":"2027-01-01","endDate":"2027-01-15","flatRate":null,"multiplier":1.25,"isActive":true,"createdAt":"2026-12-30T08:00:00.000Z","updatedAt":"2026-12-30T08:00:00.000Z"}
```

Both tariff endpoints of the date range are inclusive, matching room seasons. A booking still excludes checkout. Bare dates describe Asia/Kolkata service days; ISO instants normalize to their IST date. `seasonName` is 1–100 trimmed characters. INR flat prices accept 0–9,999,999,999.99 with whole paise; multipliers accept 0.0001–10 with at most four decimal places. Setting a non-null price mode clears the previous mode when omitted. Active periods cannot overlap. Use `expectedUpdatedAt` on edits and deletes to detect stale forms.

`ListingSeasonalRate` belongs to `VendorListing`. `SeasonalRate` remains attached to `RoomCategory`. Writes lock the listing before checking overlap, compare revisions and use a PostgreSQL guard under READ COMMITTED. Each chargeable day uses the buyer's authorized negotiated rate, then buyer-only net, explicit retail, applicable active season (flat or base × multiplier), then base. Each unit rounds half-up to paise before quantity multiplication. The public path excludes negotiated and net prices. Undated browsing uses base prices. Catalog unit prices represent the first selected day; use `price.days` and `price.totalPaise` from dated availability/revalidation for the full selection. Existing holds retain their snapshots.

### Reliability and public caching

* `GET /api/marketplace/operators/:slug/reliability` is public for active operators and respects a verified custom storefront. Public outcomes are limited to active, verified, marketplace-shared assets.
* `GET /api/vendors/reliability` uses the authenticated organization. Supplier metrics require explicit listing ownership; shared canonical hotels or cabs with conflicting listing owners are excluded. Staff metrics respect assigned hotels. Private aggregates bypass the public cache.

Both return `{verified:boolean, completedBookings:number, fulfilmentPct:number|null, avgResponseMinutes:number|null, updatedAt:string|null}`. Verification comes from the operator's marketplace flag or an approved/verified supplier in scope. The public supplier path requires a verified public listing. `updatedAt` is the latest eligible outcome update, paired response or supplier review timestamp, otherwise null.

* A completed stay requires a checkout/completed outcome without contradictory cancellation, rejection or expiry. Completed cab trips qualify. A converted listing commitment needs a linked completed booking. Count distinct booking IDs with a reservation-ID fallback for unlinked stays/trips. A successful outcome takes precedence over a decline for the same booking.
* Fulfilment = 100 × completed / (completed + explicitly declined). A decline requires `Rejected`, `REJECTED_UNAVAILABLE` and `HOTEL_DECLINED`; cancelled bookings and attributable verified disruption impacts overlapping the stay are excluded. Pending, no-show and expired requests do not contribute failures.
* Response time pairs a hotel's `respondedAt` with its latest successful availability/confirmation email attempt between creation and response. Exclude simulated/system, failed, future or reversed pairs. It measures recorded request-to-response time. Cab and listing response logs lack equivalent evidence.
* At least **five eligible outcomes** are required for the percentage and **five valid pairs** independently for the average. Values round to one decimal. Counts remain visible below threshold.

Public aggregates use a 30-second process cache partitioned by organization/storefront, filter and committed inventory journal head. Operator keys also include the organization revision. Vendor verification and hotel settlement creation invalidate local entries. Changes outside the journal can take up to the TTL to appear on another worker. `Cache-Control: no-cache` or `?_refresh=true` bypasses a cache hit.

### North Kashmir community impact

`GET /api/marketplace/community/impact?regions=Rafiabad,Watergam,Sopore,Wular+Lake,Baramulla,Kupwara,Lolab,Bangus,Gurez` is public. Omit `regions` for all nine. Supply one comma-separated value, up to nine entries and 200 characters. Matching is case/space insensitive, deduplicated and returned in canonical order. Unknown, empty and repeated query parameters are invalid.

Response: `{regions:[{region, verifiedBusinesses, activeListings, completedExperiences, supplierEarningsInr}], totals:{verifiedBusinesses, activeListings, completedExperiences, supplierEarningsInr}, computedAt:<ISO>}`.

* Match the normalized first comma-separated location component. Count distinct approved/verified suppliers in active organizations by registered location or verified active public listing location. Resolve both forms of `vendorId`. Aggregate businesses, listings, services and settlements separately. PostgreSQL grouping sets compute distinct totals across regions.
* Completed experiences use attributable completed stays, completed cab trips and converted listing commitments linked to completed bookings. Canonical hotels/cabs need an unambiguous supplier and region across linked public listings. Hotel location must agree. Multiple listings for one property cannot multiply a stay.
* Earnings use only completed `VendorSettlement.netPaid` with a nonfuture payout, unique nonempty transaction reference, internally consistent whole-paise amounts, and exact reservation membership for the same hotel. `kc_settlement_members` safely handles legacy JSON text. A missing, malformed, duplicated, partial or unmatched membership suppresses the amount. A settlement covering several reservations contributes once. There is no equivalent payout attribution for cab or listing-only outcomes.
* Publish only with complete coverage and **at least three distinct paid suppliers** in that region. Custom storefront totals are suppressed. If any requested region is suppressed, the combined amount is null to prevent disclosure by subtraction. Null means unavailable or withheld, never estimated zero. No supplier identifiers, bank fields, guest data or individual earnings are returned.

### Trip continuity

`POST /api/disruptions/:impactId/proposals` requires authenticated, organization-wide admin/director/operations access. Body:

```json
{"entityType":"LISTING","itemId":"listing-id","startDate":"2027-01-04","endDate":"2027-01-05","quantity":1,"partySize":2,"slotStart":"14:00"}
```

Use `HOTEL`, `CAB` or `LISTING`. `roomCategory` is optional for hotels. `slotStart` is optional for a single-day listing. Use current/future IST service dates, 1–60 days with exclusive end, positive integer quantity and party size up to 10,000, and one vehicle per cab request. No client price is accepted.

The impact must be open, tied to a live original booking and a verified advisory. Legacy unbound impacts inherit scope from the booking. Replacements are limited to verified active resources explicitly owned by the booking organization and distributed to the storefront. Listings require a verified supplier. Direct canonical assets need a verified linked supplier or verified operator. A `RecoveryProposal` records the original booking, impact, supplier, replacement FK, inventory pool, driver, dates, occupancy, immutable retail snapshot, actor and 30-minute offer deadline. Proposal creation checks availability without consuming units.

`POST /api/disruptions/:impactId/proposals/:proposalId/approve` accepts `{}` or no body. Approval requires the booking owner, an approved same-tenant agent assigned to the linked traveller inquiry, or authorized trip-wide staff. The inquiry link must come from the impact or a converted checkout hold and accepted quote. Customer-entered booking JSON cannot grant agent rights.

Creation returns 201 and approval 200:

```text
{proposal:{id,impactId,bookingId,entityType,itemId,startDate,endDate,quantity,partySize,
           roomCategory,slotStart,priceSnapshot:{currency,days:[{date,unitPaise}],totalPaise},
           status,expiresAt,approvedAt,holdExpiresAt}}
```

Approval locks the impact and original booking, checks the current supplier, reacquires capacity with `acquireHoldInTransaction`, and compares pool, driver and price. A mismatch rolls back the hold, counters and journal together. A partial unique index permits one winning recovery per booking across impacts. Authorized retries of an approved proposal return the existing decision; an elapsed approval never creates a second hold. `expiresAt` is the decision deadline. `holdExpiresAt` uses the existing configured hold TTL (default 30 minutes, maximum 240). Expired unapproved offers display `EXPIRED`; hold expiry/release also retires the approval via trigger. A new proposal can then be considered.

`APPROVED` means temporary capacity only. `SUPPLIER_CONFIRMED` and `RECOVERED` are reserved for later workflows. Generic conversion is blocked. Approval leaves the original reservation, impact resolution, payments, vouchers, refunds, wallet, supplier settlement and emails untouched.

`GET /api/disruptions/affected-bookings` now includes `proposals[]` on visible impacts for trip-wide staff. It filters by active tenant and corroborates legacy impacts with the scoped booking. There is **no traveller/agent proposal inbox or delivery notification** in this slice. Do not expose the staff endpoint to those roles.

### Emergency publication

`POST /api/vendors/emergency-allotments` requires a verified supplier or authorized staff. Body:

```json
{"advisoryId":"advisory-id","entityType":"HOTEL","itemId":"hotel-id","roomCategory":"Standard","startDate":"2027-01-04","endDate":"2027-01-06","totalUnits":3}
```

Use the same resource/date rules. A timed listing needs both `slotStart` and `slotEnd` in ascending `HH:mm` IST. `totalUnits` is the new absolute ceiling (1–10,000), strictly higher on every day. Each release must match a verified `Caution`, `Restricted` or `Closed` advisory active now and covering each service day. Exact normalized location or corridor endpoints establish relevance. Cabs need a verified geographic listing. Unlinked or ambiguous supplier ownership fails closed for supplier callers.

`upsertSupplyAllotment` locks the resource, keeps existing commitments and rates, and records an `EmergencyAllotment` per day under a common action ID with the advisory, supplier organization, supplier profile where applicable, authorizing actor, pool, date and previous/new totals. A deferred database guard checks authority and inventory again at commit. Blocked days, blackouts, unsupported physical/fleet capacity, slot changes and repeated or reducing publications fail atomically. No delayed traveller's reservation is released. No automatic withdrawal occurs when the advisory ends.

201: `{actionId,advisoryId,allotments:[{id,resourceKey,allotmentDate,totalUnits}]}`. Existing scoped `GET /api/vendors/allotments` shows the resulting capacity. It does not expose release history or advisory associations; there is no dedicated history endpoint.

### Synchronization and accounting

The existing committed journal delivers `inventory-updated` and `allotment-updated` with `{id:string,entityType,itemId}` to authorized Socket.IO/SSE targets. A deferred listing tariff trigger calls `kc_note_inventory`. Recovery holds and emergency writes reuse existing hold/allotment triggers. One cause per item/transaction can be coalesced. Proposal drafts do not change available units. No tariffs, proposal contents, passenger data or credentials belong in a live invalidation.

Authenticated replay remains `GET /api/inventory/events?after=<decimal-string>&limit=100` or `/sync` (also under `/api/v1/inventory`); the existing `/stream` uses `inventory.changed` and `inventory.reset`. Preserve cursor strings. Re-fetch a scoped snapshot on reset and follow `nextCursor` while `hasMore`. Public marketplace views should use dated revalidation before committing.

`GET /api/vendors/stats` keeps existing payout and pending balance fields. `recognizedRevenueInr` is explicitly **null**. There is no authoritative reconciliation linking earned revenue to fulfilled services and ledger entries. `FinancialBreakdownBar` should show an unavailable value; gross sales, advances, customer receipts, outstanding balances and net supplier payouts remain separate.

### Migration and verification status

The three existing migrations `20261229180000_live_inventory_exchange`, `20261229200000_inventory_lifecycle` and `20261229220000_inventory_integrity` are unchanged. `20261230090000_supplier_continuity` follows them and adds three tables, named constraints/indexes, the payout membership parser and tariff/recovery/emergency triggers. The recovery winner index is PostgreSQL-specific. Historical links restrict removal of referenced bookings, impacts, holds, suppliers and emergency pools. Review retention and deletion procedures before rollout.

Historical records: 129 Node tests and 25 PostgreSQL tests passed in the prior handoff. Six later inventory tests passed separately before Phase 2. These results do not cover this implementation. Added here: **9 Node cases and 6 PostgreSQL subtests under 1 parent**. The PostgreSQL suite includes checks for the three new tables and five triggers, concurrent rates and approvals, transactional rollback, ledger preservation, privacy, deduplication and payout suppression.

The user paused all execution of verification. **Zero Phase 2 tests executed.** Exit codes and pass/fail/skip counts are unavailable. Pending commands, in order from `server/`, one at a time:

```powershell
npx prisma validate
npx prisma generate
npm run typecheck
node -r ts-node/register/transpile-only --test --test-concurrency=1 "__tests__/*.test.ts"
pwsh -NoProfile -File __tests__/pg/disposable.ps1
```

The last command is the only approved path to `npm run test:pg`. The runner constructs an offline baseline and applies all four migrations in order after verifying a new loopback-only disposable PostgreSQL cluster. Its existing identity gates and cleanup remain in place. Never use ambient `.env` database URLs. The migration, Prisma client, TypeScript build, query semantics, concurrency and HTTP behavior remain unverified. Deployment requires a separate decision after validation.

## Phase 4 — Pillar 1: Trip Continuity v2 Contract (PR #16)
- **Additive migration:** `server/prisma/migrations/20270101030000_phase4_continuity_v2/migration.sql` (adds `Notification.dedupeKey` + `kc_notification_dedupe_key`; adds `supplierConfirmedById/At`, `recoveredById/At`, `recoveredReservationId`, `expiredAt/Reason`, `originalPricePaise`, `priceDeltaPaise`, `auditHistory`, `termsVersion`, `kc_recovery_supplier_idx` to `RecoveryProposal`; fixes `SUPPLIER_CONFIRMED -> EXPIRED` in `kc_recovery_guard()` & `kc_recovery_hold_state()` so expired holds unblock `kc_recovery_one_winner`).
- **Endpoints (`/api/disruptions`):**
  - `GET /my-proposals?status=&page=&limit=` — authenticated traveller owning `booking.userId`
  - `GET /agent-proposals?status=&page=&limit=` — approved `agent` in active `AGENCY` org with linked inquiry
  - `GET /supplier-proposals?status=&page=&limit=` — verified owning supplier, scoped `hospitality` property key, or trip-wide staff
  - `POST /:impactId/proposals` — staff-only; computes `originalPricePaise` & `priceDeltaPaise` + post-commit deduped notification
  - `POST /:impactId/proposals/:proposalId/approve` — traveller / assigned agent / staff; acquires hold + post-commit deduped notification
  - `POST /:impactId/proposals/:proposalId/confirm` — owning supplier / scoped hospitality / staff; `APPROVED -> SUPPLIER_CONFIRMED`
  - `POST /:impactId/proposals/:proposalId/complete` — staff-only; atomic `commitService(tx, hold, guest, undefined)` preserving unique `RateHold.bookingId`, sets `RECOVERED` + `DisruptionImpact.status = 'RESOLVED'`
  - `POST /:impactId/proposals/:proposalId/expire` — staff (or owning supplier for expired hold); releases stale holds and unlocks `kc_recovery_one_winner`
- **FX readiness:** `GET /api/platform/fx/rates` returns `503 SCHEMA_NOT_READY` + `Retry-After: 30` on Prisma `P2021` (unrelated failures remain `500`).
- **Realtime:** Post-commit `recovery:updated` carries `{ proposalId, impactId, bookingId, status, entityType, itemId, updatedAt }` with zero passenger PII, net tariffs, or payment details.

## Phase 4 — Pillar 2: Unified Verified Reviews & Ratings Contract (PR #17)
- **Additive migration:** `server/prisma/migrations/20270101050000_phase4_verified_reviews/migration.sql`
  - Extends `PackageReview` & `HotelReview` compatibly with `organizationId`, `moderationStatus` (`PENDING|PUBLISHED|REJECTED`), `moderatedById/At`, `rejectionReason`, `moderationHistory`, `helpful` (`HotelReview` also gains `userId`, `bookingId`, `reservationId`, `verifiedBooking`), `CHECK` constraints, and partial unique indexes (`kc_pkg_rev_booking_uq`, `kc_hotel_rev_booking_uq`, `kc_hotel_rev_res_uq`).
  - Creates `CabReview`, `DriverReview`, `VendorListingReview`, and `ReviewInvitation` (`kc_review_invite_dedupe_key`), registered in both `REQUIRED_SCHEMA_TABLES` and the SQL list inside `server/src/lib/dbResilience.ts`.
  - Sets honest zero defaults on `Cab.{rating,reviewCount}`, `DriverProfile.{rating,reviewCount}`, and `VendorListing.rating`.
- **Endpoints (`/api/reviews`):**
  - `GET /api/reviews/:entityType/:itemId` — public, exclusively `PUBLISHED` + `verifiedBooking: true` reviews; returns `{ averageRating: number | null, reviewCount, distribution, reviews }`.
  - `GET /api/reviews/eligible` & `GET /api/reviews/mine` — authenticated traveller eligible completed services and submitted reviews with moderation status/rejection reason.
  - `POST /api/reviews` — strict Zod schema rejecting client verification/moderation flags, requires authoritative completed booking/reservation IDs (replaces package name matching; verifies assigned driver for `DRIVER`), enforces `PENDING` moderation, returns `409 DUPLICATE_REVIEW` on duplicates.
  - `GET /api/reviews/admin/queue` & `POST /api/reviews/admin/:entityType/:id/moderate` — `admin`/`director`/`operations`, tenant-scoped; rejects unverified historical rows (`409 UNVERIFIED_HISTORICAL_REVIEW`), requires rejection reason, recalculates entity aggregate strictly from published verified reviews, invalidates `/packages`, `/hotels`, `/cabs`, `/marketplace`, `/vendors` caches, and emits deduped notification + `review:moderated`.
- **Background worker:** `server/src/services/reviewInviteWorker.ts` scheduled hourly (`15 * * * *`) via `cronService.runWithAdvisoryLock('post-trip-review-invites', ...)`.
- **Bypass/default cleanup:** fixed `packageController.ts`, `hotelController.ts`, `agentController.ts`, `cabController.ts`, `driverIdentity.ts`, `travelerController.ts`, `siteContentController.ts`, `marketplaceController.ts`, and `dpdpController.ts`.
- **Tests:** `server/__tests__/29-phase4-verified-reviews.test.ts` and `server/__tests__/pg/verified-reviews.pg.test.ts` (PG16 concurrent duplicate race, `CHECK` constraints, `ReviewInvitation` dedupe uniqueness).

## Phase 4 — Pillar 3: Support, Disputes & Reliability Appeals Contract (PR #18)
- **Additive migration:** `server/prisma/migrations/20270101070000_phase4_support_disputes/migration.sql`
  - Creates `SupportTicket` (`kc_support_ticket_ref_uq`, `kc_support_legacy_ref_uq`, category/priority/status/outcome CHECKs, SLA deadline, reopening count), `SupportMessage` (`isInternal`), `SupportAttachment` (2 MB max, magic-byte-verified PDF/PNG/JPEG/WebP), and `SupplierReliabilityExclusion` (`kc_sup_rel_excl_tkt_uq`).
  - Registered all 4 tables in `REQUIRED_SCHEMA_TABLES` and the SQL health check in `server/src/lib/dbResilience.ts`.
  - Wired `SupplierReliabilityExclusion` check into `server/src/services/marketplace/reliability.ts` (`stays.declined`) so only authorized `OVERTURNED` appeals adjust fulfilment scoring.
- **Endpoints (`/api/support`):**
  - `GET /tickets`, `POST /tickets`, `POST /appeals`, `GET /tickets/:id`, `POST /tickets/:id/messages`, `PATCH /tickets/:id`, `POST /tickets/:id/resolve-appeal`, `GET /tickets/:id/chargeback-evidence?format=json|html` (finance/admin only; redacted), `GET /attachments/:id` (`nosniff`, `attachment`, staff-gated for internal attachments).
- **Legacy bridge:** `syncLegacySupportMessagesForUser` idempotently migrates `User.uploadedDocuments.vault.supportMessages` via unique `legacyRef` without touching `docs` or creating duplicates; `GET/POST /api/traveler/support` preserves legacy API contract while hiding `isInternal` notes. Note: `authController.ts` L588–589 should avoid nulling `uploadedDocuments` if a falsy value is sent (unrelated legacy path noted for future hardening).
- **Tests:** `server/__tests__/30-phase4-support-disputes.test.ts` and `server/__tests__/pg/support-disputes.pg.test.ts`.
