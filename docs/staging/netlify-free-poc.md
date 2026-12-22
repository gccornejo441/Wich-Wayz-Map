# Netlify staging proof of concept

## Isolation model

The staging site is attached to `feat/issue-164-netlify-staging-poc` as its production branch. It uses the dedicated Firebase project `wich-wayz-staging`, the dedicated Turso database `wich-wayz-map-staging`, a staging-only reCAPTCHA registration, and a Mapbox public token restricted to the final Netlify hostname. The project is not connected to the Vercel Production project. The staging site must not inherit or define live Stripe credentials.

Only the dedicated staging branch is deployed. Deploy previews and other branch deploys stay disabled so site secrets are not exposed to arbitrary pull requests. Contributors validate a change by merging it into the staging branch through the reviewed PR promotion workflow; Production remains on its existing host and branch.

## Netlify account limits

The current team dashboard identifies the account as a Legacy Free plan at $0/month, with no payment method saved. The dashboard reports 300 build minutes, 100 GB monthly bandwidth, 125,000 Serverless Function invocations per site, 1 million Edge Function invocations, one concurrent build, and up to 500 projects. Free tier limits are hard limits and do not convert into an overage charge. Reaching the build-minute cap disables new builds; reaching another metered cap can pause every site on this Netlify team until the account changes plan. That account-wide pause is the main operational risk to the existing `gabecornejo.com` project.

The plan provides usage notices at 50%, 75%, 90%, and 100%; a custom 85% notification is not available in this Legacy plan. No automatic staging-only suspension hook is available in the current Free plan setup. Use the account dashboard as the source of usage and pause staging manually at 50% of any relevant allowance, well before the hard limit. Do not add a payment method, enable a paid service, or move the account to a paid plan.

## Runtime and API routing

Netlify Functions route `/api/*` through `netlify/functions/api.mjs`, which adapts Web `Request` and `Response` objects to the existing Vercel-style API handler contract. The existing `server/api` router remains the route and business-logic source. `netlify.toml` includes the dynamic route files in the function bundle and pins Node.js 22 for the build.

## Environment variable inventory

Client configuration: `VITE_API_BASE`, `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_APP_ID`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_MAPBOX_ACCESS_TOKEN`, `VITE_RECAPTCHA_SITE_KEY`, and `VITE_ONBOARDING_MODAL`.

Server configuration: `TURSO_URL`, `TURSO_AUTH_TOKEN`, `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, `FIREBASE_PRIVATE_KEY`, `JWT_SECRET`, `SECRET_KEY`, `SECRET_PHASE`, `RECAPTCHA_SECRET_KEY`, and the application rate-limit/security settings. These values must be generated for staging only and stored in the staging Netlify project settings. `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and `STRIPE_MEMBERSHIP_PRICE_ID` must not receive Production values; payment routes remain unvalidated until separate Stripe test-mode credentials and approval are available.

## Validation and shutdown

Validate the deployed build, `/api/locations/count`, `/api/users/shop-counts`, sign-in, map rendering, browser geolocation, voting, and shop submission using synthetic records only. Confirm each write in the staging database and verify the Production database has no corresponding record. Keep a sanitized log of deploy ID, commit SHA, checks, API status codes, and synthetic record identifiers; never record credentials, cookies, or headers.

Monitor Netlify Usage & billing at least weekly and before each promotion. Pause the staging project and stop branch deployments if any resource reaches 50% of its allowance or exhibits unexpected growth. If abuse or a leak is suspected, disable staging deploys, pause the staging site, remove staging-only credentials, and inspect Firebase, Turso, reCAPTCHA, and Mapbox usage. Do not revoke or alter Production credentials as part of staging shutdown.

## Separate follow-up work

Geocoding retention and payment security findings remain separate issues. This proof of concept does not change geocoding storage behavior, payment logic, or Production integrations.
