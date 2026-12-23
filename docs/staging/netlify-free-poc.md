# Netlify staging proof of concept

## Isolation model

The staging site is a separate Netlify project. It uses the dedicated Firebase project wich-wayz-staging (accessible to wich.wayz.map@gmail.com), the dedicated Turso database wich-wayz-map-staging, a staging-only reCAPTCHA registration, and a staging Mapbox public token restricted to the Netlify hostname. It is not connected to the Vercel Production project.

Only reviewed commits are manually deployed to the staging site after validation. Deploy previews and other branch deploys stay disabled so site secrets are not exposed to arbitrary pull requests. Production remains on its existing host, branch, and integrations.

## Promotion workflow

1. Open a source PR against the dedicated staging branch and run the Node 22 repository checks before deployment.
2. Review the source diff, dependency changes, and confirmation that no Production environment values or integrations are referenced.
3. In WSL2, check out the exact reviewed commit and use Node 22.22.2 (or a Node 22 release satisfying the package engine requirement). Run npm ci and npm run ci; do not skip formatting, lint, tests, type checking, or the production build.
4. Link the WSL checkout to the existing staging Netlify project by its project ID and verify netlify status reports wich-wayz-map-staging. Confirm the staged Turso URL and Firebase project IDs without printing variable values. Use only the Production context of this staging site; this is not the Wich-Wayz Production site.
5. Run netlify build --context production in WSL2. This repeats the configured build checks and bundles the Linux libsql adapter. Then use the local-build/manual-upload workflow below. Deploy previews and branch deploys remain disabled.
6. Verify the resulting deploy is Ready, its site ID is the staging project ID, and its deploy message contains the checked-out commit SHA. Manual deploy records may have a null commit_ref, so verify the local HEAD and deploy message together. Run read-only API/auth smoke checks, then perform approved authenticated synthetic-data flows and confirm writes exist only in the staging database.
7. Record the commit, deploy ID and URL, validation results, environment-isolation checks, and limitations on issue #164 and the implementation PR.
8. Promotion to Production is a separate change requiring explicit approval and the repository's normal Production PR/deployment process. A staging success does not itself authorize Production deployment.

### WSL2 manual deploy commands

Run these commands from a clean Linux checkout at the approved commit:

```bash
nvm use 22.22.2
npm ci
npm run ci
npx --yes netlify-cli@27.33.0 link --id 11b87a6f-fcb8-4b40-aae7-30bb45eaf272
npx --yes netlify-cli@27.33.0 status
npx --yes netlify-cli@27.33.0 build --context production
npx --yes netlify-cli@27.33.0 deploy --prod --no-build --dir dist --functions .netlify/functions --site 11b87a6f-fcb8-4b40-aae7-30bb45eaf272 --message "Issue <number> staging commit <full-sha>"
```

The --prod flag publishes to the staging site's production URL; it does not target the Wich-Wayz Production site. Confirm the project ID and hostname before deploying. The WSL Netlify CLI may store its login token in a plaintext per-user config when no Linux keychain is available; do not print or copy that token, and run netlify logout after the deployment if the WSL session does not use a secure keychain.

The --remote Git build path currently fails at git ls-remote authentication before Linux build startup, even when the Netlify CLI can access the staging project. Track that issue separately and use the tested local Linux build/manual upload path until the remote Git credential handoff is fixed. Do not add credentials to persistent Git configuration.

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
