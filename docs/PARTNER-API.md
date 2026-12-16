# Partner API

## What it does
Exposes Jasnyx transaction capabilities to external applications, so they can integrate deal creation and monitoring without independently implementing escrow/Ax lifecycle.

## How it works
Partner requests use credentials and scopes. Protections include rate limiting and idempotency. Deal and crypto-session routes support transaction workflows; webhook endpoints and delivery records provide event notification. Partner management includes keys, teams and activity.

## Components
Versioned routes under `app/src/app/api/v1/`; partner authentication/guards/scopes; rate limiting/idempotency; deal/Ax and crypto-session logic; webhook delivery; TypeScript SDK in `packages/trustlayer-partner-sdk/`; Postman collection in `postman/`.

## Implemented
Partner authentication, scoped keys, rate limiting, idempotency, one-leg deal APIs, Ax-related API paths, webhook delivery and partner console workflows exist. SDK and Postman collection are included.

## Under development / limitations
External onboarding and integration validation are ongoing. API presence does not mean every flow has been exercised in a live third-party integration. Check current route contracts before depending on a particular endpoint.
