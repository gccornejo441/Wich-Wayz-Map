# Netlify staging proof of concept

## Isolation model

The staging site is attached to `feat/issue-164-netlify-staging-poc` as its production branch. It uses the dedicated Firebase project `wich-wayz-staging` (accessible to `wich.wayz.map@gmail.com`), the dedicated Turso database `wich-wayz-map-staging`, a staging-only reCAPTCHA registration, and a staging Mapbox public token restricted to the Netlify hostname. The project is not connected to the Vercel Production project.

Only the dedicated staging branch is deployed. Deploy previews and other branch deploys stay disabled so site secrets are not exposed to arbitrary pull requests. Production remains on its existing host, branch, and integrations.

## Promotion workflow

1. Open a source PR against the dedicated staging branch and run the Node 22 repository checks before deployment.
2. Review the source diff, dependency changes, and confirmation that no Production environment values or integrations are referenced.
3. Merge the approved change into the staging branch. Deploy that exact branch commit to the Netlify staging site with `netlify deploy --remote --prod`; include the Git commit SHA in the deploy message. The Linux remote build installs the platform-specific libsql adapter. A function bundle built locally on Windows can omit that Linux-only optional package and cause API 500 responses.
4. Verify the deploy ID and deployed commit, then run the staging smoke and authenticated synthetic-data flows. Confirm database writes exist only in the staging Turso database.
5. Record the commit, deploy URL, API checks, authentication/geolocation results, and any known limitations on issue #164 and the implementation PR.
6. Promotion to Production is a separate change requiring explicit approval and the repository's normal Production PR/deployment process. A staging success does not itself authorize Production deployment.

Do not enable deploy previews that inherit staging credentials. If preview deploys are later required, first design a credential-free configuration for them.

## Netlify account limits

The current team dashboard identifies the account as a Legacy Free plan at $0/month, with no payment method saved. The dashboard reports 300 build minutes, 100 GB monthly bandwidth, 125,000 Serverless Function invocations per site, 1 million Edge Function invocations, one concurrent build, and up to 500 projects. Free tier limits are hard limits and do not convert into an overage charge. Reaching the build-minute cap disables new builds; reaching another metered cap can pause every site on this Netlify team until the account changes plan. That account-wide pause is the main operational risk to the existing `gabecornejo.com` project.

The plan provides usage notices at 50%, 75%, 90%, and 100%; a custom 85% notification is not available in this Legacy plan. No automatic staging-only suspension hook is available in the current Free plan setup. Use the account dashboard as the source of usage and pause staging manually at 50% of any relevant allowance, well before the hard limit. Do not add a payment method, enable a paid service, or move the account to a paid plan.

## Runtime and API routing

Netlify Functions route `/api/*` through `netlify/functions/api.mjs`, which adapts Web `Request` and `Response` objects to the existing Vercel-style API handler contract. The existing `server/api` router remains the route and business-logic source. `netlify.toml` includes the dynamic route files in the function bundle and pins Node.js 22 for the build.

## Environment variable inventory

Client configuration: `VITE_API_BASE`, `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_MAPBOX_ACCESS_TOKEN`, `VITE_RECAPTCHA_SITE_KEY`, and `VITE_ONBOARDING_MODAL`.

Server configuration: `TURSO_URL`, `TURSO_AUTH_TOKEN`, `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `JWT_SECRET`, `SECRET_KEY`, `SECRET_PHASE`, `RECAPTCHA_SECRET_KEY`, and the application rate-limit/security settings. These values must be generated for staging only and stored in the staging Netlify project settings. Staging has no `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, or `STRIPE_MEMBERSHIP_PRICE_ID`; a synthetic payment-link request returns the application's “Payment service is not configured” response before contacting Stripe. Payment processing is explicitly disabled in staging.

## Validation and shutdown

Validate the deployed build, `/api/locations/count`, `/api/users/shop-counts`, sign-in, map rendering, browser geolocation, voting, and shop submission using synthetic records only. Geolocation was verified in a browser context with location permission granted and an emulated position; browser permission denial explains the earlier failure, and the application located the emulated coordinates after permission was enabled. Confirm each write in the staging database and verify the Production database has no corresponding record. Keep a sanitized log of deploy ID, commit SHA, checks, API status codes, and synthetic record identifiers; never record credentials, cookies, or headers.

Monitor Netlify Usage & billing at least weekly and before each promotion. The current Legacy Free plan remains $0/month with hard usage limits and no overage billing. Pause the staging site and stop branch deployments if any Netlify resource reaches 50% of its allowance or exhibits unexpected growth. Also review Firebase, Turso, reCAPTCHA, and Mapbox usage; Mapbox is on the existing account, so residual account-level billing risk remains. Do not claim or rely on automated staging suspension or alerts that are not configured. Keep the $0 additional recurring-cost target and do not add a payment method or activate paid services.

## Rollback and emergency shutdown

- If the new staging deploy fails validation, use the Netlify site's deploy history to republish the last known-good staging deploy. Confirm its URL and re-run read-only API smoke checks before reopening staging access.
- If the failure is caused by source changes, revert the specific change on the staging branch and deploy the resulting commit to the staging site. Do not merge or deploy that rollback to Production through this workflow.
- If staging access, abuse, or unexpected usage is suspected, stop staging branch deployments and pause the Netlify staging site. Remove or disable staging-only credentials at their providers and inspect usage logs. Never alter Production credentials, integrations, DNS, or databases during staging shutdown.
- No database rollback is needed for the tested workflow: only synthetic staging rows were created, and this work performs no schema migration. If schema changes are proposed later, require a separate reviewed migration and a tested staging restore procedure first.

## Separate follow-up work

Geocoding retention and payment security findings remain separate issues. This proof of concept does not change geocoding storage behavior, payment logic, or Production integrations.
