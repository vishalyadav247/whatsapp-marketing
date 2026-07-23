# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

A Shopify embedded app built on the [Gadget framework](https://gadget.dev) that tracks abandoned checkouts from shopify store and triggers n8n automation workflows. The app is deployed and managed through Gadget's platform — there is no local dev server; instead, Gadget handles hosting, database, and server execution.

## Commands

```bash
# Build frontend for production
yarn build

# Shopify CLI operations
yarn shopify:dev              # Deploy to dev + start local tunnel
yarn shopify:deploy           # Deploy to production
yarn shopify:deploy:development  # Deploy to development environment
yarn shopify:info             # Show app info

# Switch Shopify config context
yarn shopify:config:use:development
yarn shopify:config:use:production
```

There are no test or lint scripts configured.

## Architecture

### Framework: Gadget

Gadget is a full-stack framework that co-locates frontend and backend in one repo. It auto-generates:
- `.gadget/client/` — TypeScript API client SDK (do not edit manually)
- `.gadget/server/` — Server utilities: auth helpers, Shopify connection, react-router adapters

Framework version and Shopify plugin are declared in `settings.gadget.ts`.

### Backend (`api/`)

Each subdirectory under `api/models/` is a Gadget model with CRUD actions (`create.js`, `update.js`, `delete.js`). Models map 1:1 to Shopify resources and are synced via webhooks.

n8n integration entry point is `api/models/shopifyCheckout/actions/update.js` — the n8n webhook is fired from `onSuccess` on every checkout update webhook. Required env vars:
- `N8N_ABANDONED_CHECKOUT_WEBHOOK_URL` — abandoned-checkout WhatsApp dispatch
- `N8N_ORDER_CONFIRMATION_WEBHOOK_URL` — order-confirmation WhatsApp dispatch (order confirmations are silently skipped if unset)
- `N8N_WEBHOOK_SECRET` — sent as `x-secret-key` header on both webhooks

Both n8n fetches use a 15s `AbortSignal.timeout`; a network failure/timeout after the send lock is taken resets status to `sending error` (retryable) instead of stranding it at `sending`. Send locks are claimed with a unique token (`shopifyCheckout.sendLockId` / `shopifyOrder.orderSendLockId`) and re-read to detect a concurrent duplicate webhook.

The `shopifyCheckout` model has these custom fields (see `api/models/shopifyCheckout/schema.gadget.ts`):
- `customerName` — resolved from `shippingAddress` (firstName + lastName), falls back to `billingAddress`
- `customerPhone` — resolved from `shippingAddress.phone` → `billingAddress.phone`
- `messageId` — Plivo message UUID returned by n8n after WhatsApp dispatch
- `whatsappStatus` (enum, default `"pending"`) — full options: `pending`, `sending`, `sent`, `queued`, `delivered`, `read`, `failed`, `sending error`. App writes `pending` → `sending` → `sent` / `sending error`; n8n callbacks update to `queued`, `delivered`, `read`, `failed`.

Recovery is tracked on `shopifyOrder.orderStatus` (`confirmed` | `recovered`) — NOT on `shopifyCheckout`. See order-matching flow below.

**Checkout create/update flow (`api/models/shopifyCheckout/actions/`):**
1. Shopify dispatches `checkouts/create` or `checkouts/update` webhook → Gadget fires `run`
2. `run` short-circuits and skips `save()` entirely if `record.completedAt` is set (it's a confirmed order, not abandoned)
3. Otherwise `run` resolves `customerName`/`customerPhone` from shipping/billing address records (which may not be synced yet) and saves
4. `update.js:onSuccess` checks idempotency: skips if `whatsappStatus` is not `pending` or `sending error`
5. Re-resolves any still-missing address fields and persists them via `api.internal.shopifyCheckout.update()`
6. Validates `customerPhone` and `breezeCheckoutUrl` (from `noteAttributes["breeze_checkout_url"]` or `"breeze_abandoned_checkout_url"`, falling back to `record.note`). The URL is normalized to just its query string (`new URL(raw).search`) before being sent to n8n
7. Locks `whatsappStatus = "sending"`, then re-reads it to detect a duplicate webhook winning the race — bails if the value changed underneath
8. Fetches line items from `shopifyCheckoutLineItem`, builds payload, POSTs to n8n with header `x-secret-key: $N8N_WEBHOOK_SECRET`
9. n8n sends WhatsApp via Plivo and returns `[{message: "message(s) queued", message_uuid: [...]}]` — app sets `whatsappStatus = "sent"` and saves `messageId`; any other response (or parse failure) flips status to `sending error`
10. n8n later POSTs delivery callbacks that update `whatsappStatus` to `queued`/`delivered`/`read`/`failed`

**API-triggered updates** (`trigger.type === "api"`) skip the n8n dispatch entirely to prevent loops, since the action itself calls `api.internal.shopifyCheckout.update()` from inside `onSuccess`. `options.triggers.api = true` is enabled explicitly in `update.js`.

**Order-matching / recovery flow (`api/models/shopifyOrder/actions/create.js:onSuccess`):**
1. On a new order, look up `shopifyCheckout` by `checkoutToken`, then `cartToken`, then `token`
2. If matched and the checkout's `whatsappStatus` ∈ `{sent, delivered, read, queued, sending}`, mark the order `orderStatus = "recovered"`; otherwise `"confirmed"`
3. Delete the matched checkout from the Gadget DB (cleanup) — failures are logged but non-fatal

Shopify data sync is orchestrated by `api/models/shopifySync/actions/run.js` using Gadget's `shopifySync()` helper.

### Frontend (`web/`)

React 19 + React Router 7 (fs-routes) + Shopify Polaris web components.

- `web/root.jsx` — Root layout; wraps app in `GadgetProvider` (Shopify App Bridge)
- `web/api.js` — Gadget API client singleton
- `web/routes/_app.jsx` — Auth guard; checks `isAuthenticated` before rendering
- `web/routes/_app._index.jsx` — Dashboard landing page
- `web/routes/_app.checkouts.jsx` — Abandoned checkouts table with WhatsApp status, recovery status, breeze URL
- `web/routes/$.jsx` — Catch-all for unmatched routes

### Access Control (`accessControl/`)

Role-based access control using Gelly (GraphQL-like filter language). `permissions.gadget.ts` defines roles; `accessControl/filters/shopify/*.gelly` files define row-level security per model.

### Shopify Integration

- Shopify app config: `shopify.app.toml` (production), `shopify.app.development.toml` (dev)
- Scopes: `read_checkouts`, `read_orders`, `read_customers`, `read_validations`
- Webhook topics: `checkouts/create`, `checkouts/update`, `checkouts/delete`, `orders/create`, `orders/updated`, `orders/delete`, `shop/update`, `app/uninstalled`
- Compliance topics (mandatory): `customers/data_request`, `customers/redact`, `shop/redact`
- API version: 2026-04 (declared in both `shopify.app*.toml` and `settings.gadget.ts`)

## Development Notes

- Changes to `api/` and `web/` are deployed to Gadget's platform — the `.gadget/` directory is auto-generated and should not be edited.
- Polaris web components (e.g., `<ui-nav-menu>`) require special React 19 type handling; see comment in `web/components/NavMenu.jsx`.
- Shop-level navigation uses Shopify's `shopify:navigate` postMessage event; see `web/components/AppBridgeNavigate.jsx`.
