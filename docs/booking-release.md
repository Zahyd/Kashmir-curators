# Booking verification and release checks

Use Node.js 22 and install dependencies in both the root and `server/`. Keep credentials in environment variables. Browser tests start their own loopback API with in-memory fixtures, a simulated payment link and a captured mail transport. They never require production credentials.

## Local verification

Run these checks sequentially on a machine with limited memory:

```sh
# Project root
npm run typecheck
npm run lint:portal
npm run test:unit -- --maxWorkers=1 --no-file-parallelism
npm run build

# From server/
npm run typecheck
node -r ts-node/register/transpile-only --test --test-concurrency=1 "__tests__/*.test.ts"
```

For database tests, create a disposable PostgreSQL 16 database and set **both** `DATABASE_URL` and `DATABASE_URL_UNPOOLED` to that database in a separate test environment. Confirm the host and database name first. The tests write and delete fixtures. From `server/`:

```sh
npx prisma validate
npx prisma migrate deploy
node -r ts-node/register/transpile-only --test --test-concurrency=1 "__tests__/pg/*.pg.test.ts"
```

From the project root run `npm run test:e2e -- --workers=1 --update-snapshots=none` on Windows with Chrome. The five existing storefront screenshots are Windows baselines. On Linux, add `--grep-invert "storefront [0-9]"` and run the visual comparisons on Windows, as CI does. Use unused ports (`E2E_API_PORT`, `E2E_UI_PORT`, default 5099 and 5174) because the test runner clears listeners on its configured ports. Keep `E2E_SKIP_BUILD` unset for release verification.

## Staging configuration

Use a separate database, test provider accounts and controlled mailboxes. Verify that the staging app points at the staging API, socket server and authentication service. Configure `FRONTEND_URL` on the API to the exact trusted HTTPS storefront origin. This is the destination for payment returns, hotel reception links and guest itineraries. Check the value in the hosting dashboard even when applying an updated Render blueprint.

| Integration | Server variables | Endpoint and events |
| --- | --- | --- |
| Razorpay | `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | `POST /api/payments/webhook`: `payment_link.paid`, `payment.captured`, `order.paid`, `payment.failed`, `refund.processed` |
| Stripe | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | `POST /api/payments/stripe/webhook`: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `refund.created`, `refund.updated`, `charge.refund.updated` |
| Outbound email | `GMAIL_USER` and `GMAIL_APP_PASSWORD`, or `RESEND_API_KEY` and a verified `RESEND_FROM_EMAIL` | Verify provider acceptance and delivery to both test inboxes. Gmail is tried first when configured. |
| Inbound email | `INBOUND_EMAIL_WEBHOOK_SECRET` or `RESEND_WEBHOOK_SECRET` | `POST /api/hospitality/webhooks/inbound-email`. Keep `ALLOW_UNVERIFIED_INBOUND_EMAIL` disabled. |
| WhatsApp booking messages, if enabled | `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` | Test with an approved number. A marketplace payment message must link to the itinerary for the accepted quote. Check that a booking confirmation is blocked while the hotel response is pending. |

Preserve the original webhook request bytes and signature headers through the proxy. Use each provider's test event delivery history to verify response codes. Keep private reception URLs, credentials and raw payloads out of tickets and screenshots.

## Before enabling customer payments

1. Verify migrations and database backups. Check quota for the application connections and the separate scheduled-job lock pool (up to five connections per API instance). Check `/health-check` and confirm a single worker runs each scheduled job.
2. Request two rooms for multiple nights. Accept the exact quote, pay a test deposit and verify a single credit, a pending booking and one reception email. Replaying the capture must leave all three counts unchanged. Returning in the browser alone cannot confirm payment.
3. Submit a partial hotel offer. Check that the traveller still sees a pending booking. Confirm all requested rooms and category with a hotel reference. Verify the guest voucher has no reception link. A parsed email reply for a paid stay must wait for staff review.
4. Assign two clean rooms and check in. Verify a second desk cannot assign either room. Check out and verify a separate turnover task per room. Open repairs and unfinished cleaning must still block the affected rooms.
5. On a separate test stay, exercise a sellout, supplier decline, customer cancellation and signed partial and full refund events. Verify the ledger retains the credit and counts each completed refund once. A refund before capture returns `503` for retry. A refund on an active stay requires review. **Cancelling a booking does not issue a provider refund.**
6. Simulate an interrupted email attempt and inspect the email audit. For `DELIVERY_UNKNOWN`, check provider history for that recipient and attempt. Release a retry only after verifying the message was never sent. If the provider accepted it, preserve the receipt and escalate any discrepancy. The hourly reminder job can recover saved initial confirmation receipts.
7. Verify that anonymous hotel listings and shared updates contain no private contacts or settlement data. Check property scope with a restricted account. Confirm old reception links fail after rotation or expiry.

Record the tested commit, environment, outcomes and any unresolved reviews. Hold the release if any check fails. If a rollout has to be reverted, pause new checkout traffic, preserve all provider events and ledger entries, and reconcile in-flight captures, room holds and dispatch receipts before reopening.
