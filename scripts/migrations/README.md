# Database migrations

## `20261223_create_stripe_webhook_events.sql`

This additive migration stores Stripe event and payment intent identifiers only. It does not store event bodies, customer information, or credentials. `event_id` and `payment_intent_id` are unique to make delivery retries and multiple event types for one payment idempotent.

### Apply and validate in isolated staging

1. Confirm the target database URL is the dedicated staging database and that only staging credentials are present in the deployment context.
2. Apply the SQL once through the Turso CLI or a staging-only database client. The statement is idempotent.
3. Verify `PRAGMA table_info('stripe_webhook_events')` reports the four expected columns, with `event_id` as the primary key.
4. Verify `PRAGMA index_list('stripe_webhook_events')` and `PRAGMA index_info(...)` show uniqueness for both `event_id` and `payment_intent_id`.
5. Run synthetic signed webhook retries and concurrency tests, then verify no duplicate rows or membership changes.

Do not run this migration against Production as part of Phase 3. Production migration requires separate review and approval under issue #146.

### Rollback

Rollback the application code first and keep this additive table and its event history. Retaining it prevents a later redeployment from replaying already processed events. Dropping the table is not the default rollback because it removes idempotency history; any eventual removal needs a separately reviewed retention window and a verified backup. No membership rows need to be changed for this migration.
