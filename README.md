# AI-Powered Abandoned Checkout

A Shopify embedded app built on the [Gadget](https://gadget.dev) framework that tracks abandoned checkouts and sends WhatsApp messages (via n8n + Plivo) to recover them. It also sends order-confirmation messages with a coupon code, and detects when an abandoned checkout converts into an order ("recovered").

- **Backend + database + hosting:** Gadget platform (no local dev server)
- **Frontend:** React 19 + React Router 7 + Shopify Polaris, embedded in Shopify admin
- **Messaging:** n8n workflow → Plivo WhatsApp API
- **Shopify API version:** `2026-04`

---

## How it works (high level)

```
Shopify checkout webhook ──► Gadget (shopifyCheckout model)
        │                        │  settings gates: enabled? consent? min cart?
        │                        ▼
        │              delay + quiet hours ──► background job (sendAbandonedReminder)
        │                        │
        │                        ▼
        │              POST → n8n webhook ──► Plivo WhatsApp reminder
        │                        │
        │              delivery callbacks ◄── n8n updates whatsappStatus
        ▼
Shopify order webhook ──► match checkout by token ──► orderStatus = recovered/confirmed
                                                  └─► order-confirmation WhatsApp (with coupon)
```

`whatsappStatus` lifecycle: `pending → scheduled → sending → sent → queued/delivered/read/failed`, with `sending error` (retryable) and `cancelled` (terminal) as edge states.

---

## Prerequisites

| Tool | Purpose |
|---|---|
| Node.js 20+ and Yarn 1.22 | dependency install, frontend build |
| [Shopify CLI](https://shopify.dev/docs/api/shopify-cli) | app config + deploy to Shopify |
| [Gadget account](https://gadget.dev) + [`ggt` CLI](https://docs.gadget.dev/reference/ggt) | syncing this repo with the Gadget app (`ai-powered-abandoned-checkout.gadget.app`) |
| An n8n instance | receives the webhooks and sends WhatsApp via Plivo |
| A Plivo account with a WhatsApp-approved template | actual message delivery |
| A Shopify dev store | testing |

---

## Setup

### 1. Install dependencies

```bash
yarn install
```

### 2. Connect the repo to Gadget

This repo is the source for the Gadget app `ai-powered-abandoned-checkout`. Use Gadget's CLI to sync local edits to the platform:

```bash
ggt dev    # syncs files and streams logs from the Gadget environment
```

All backend code (`api/`), access control (`accessControl/`), and frontend (`web/`) deploy through Gadget — the `.gadget/` directory is auto-generated; never edit it manually.

The root `.ignore` file controls what `ggt` syncs to Gadget: local tooling (`.claude/`), the n8n export (`n8n/`), CLI caches, and especially `.mcp.json` (holds the n8n access token) are excluded and must stay that way. `.git/`, `node_modules/`, and `.gadget/` are always ignored by `ggt` automatically.

### 3. Set environment variables (in the Gadget dashboard)

Set these under **Settings → Environment Variables** for **each** Gadget environment (development *and* production):

| Variable | Required | Description |
|---|---|---|
| `N8N_ABANDONED_CHECKOUT_WEBHOOK_URL` | Yes | n8n webhook that dispatches the abandoned-cart WhatsApp reminder. If unset, reminder sends fail into the retryable `sending error` state. |
| `N8N_ORDER_CONFIRMATION_WEBHOOK_URL` | No (recommended) | n8n webhook that dispatches the order-confirmation WhatsApp. Order confirmations are silently skipped if unset. |
| `N8N_WEBHOOK_SECRET` | Yes | Shared secret sent as the `x-secret-key` header on every outbound n8n call. The n8n workflow should validate it. |

There is no `.env` file — Gadget manages env vars on its platform.

### 4. Configure the n8n workflow

A ready-to-import export of the full workflow lives in **[`n8n/workflows/shopify-abandoned-checkout-whatsapp.json`](n8n/workflows/shopify-abandoned-checkout-whatsapp.json)** — see **[`n8n/README.md`](n8n/README.md)** for step-by-step import instructions, the three credentials to create (webhook secret, Plivo, Gadget API key), and the placeholders to replace (Plivo Auth ID, sender number, template names, n8n domain, Gadget environment URL).

In short, the n8n side must:

1. Expose the two webhook endpoints above and **validate the `x-secret-key` header** against `N8N_WEBHOOK_SECRET` (the exported workflow does this via a Header Auth credential).
2. Send the WhatsApp message via Plivo and respond with Plivo's queue result in this exact shape (anything else marks the record `sending error`):
   ```json
   [{ "message": "message(s) queued", "message_uuid": ["<plivo-uuid>"] }]
   ```
3. POST delivery callbacks back to the Gadget API (using an API key with the `api-role`) to update `whatsappStatus` / `orderWhatsappStatus` to `queued` / `delivered` / `read` / `failed`.
4. Ignore or branch on the additive `isTest: true` flag — payloads from the settings-page "Send test" button carry it so test sends aren't counted as real dispatches.

**Make sure the workflow's Gadget callback URLs point at the same Gadget environment (production vs development) that sends the messages** — otherwise delivery statuses silently update the wrong environment's data.

### 5. Shopify app configuration

Shopify config lives in `shopify.app.toml` (production) and `shopify.app.development.toml` (development). Already configured:

- **Scopes:** `read_checkouts`, `read_orders`, `read_customers`, `read_validations`
- **Webhook topics:** `checkouts/create|update|delete`, `orders/create|updated|delete`, `shop/update`, `app/uninstalled`
- **Compliance topics:** `customers/data_request`, `customers/redact`, `shop/redact`
- **Embedded:** yes; auth callback routes point at the Gadget app domain

Push config/deploy with:

```bash
yarn shopify:config:use:development   # switch CLI context to dev config
yarn shopify:config:use:production    # switch CLI context to prod config

yarn shopify:dev                      # deploy dev config + run local tunnel (dev store testing)
yarn shopify:deploy:development       # deploy to the development Shopify app
yarn shopify:deploy                   # deploy to the production Shopify app
yarn shopify:info                     # show current app info
```

### 6. Install on a store

Install the app from the Shopify admin (or via the install link from `yarn shopify:dev`). On install, a per-shop `appSettings` record is seeded automatically with defaults (reminders ON, 30-min delay, marketing-consent required, order confirmations ON with coupon `FLAT200`). Shops installed before the settings feature self-heal a settings record on their first event or first visit to the Settings page.

---

## Merchant settings (in-app `/settings` page)

| Setting | Default | Effect |
|---|---|---|
| Abandoned reminders enabled | ON | master switch for the reminder flow |
| Reminder delay | 30 min | one of 0 / 15 / 30 / 60 / 120 / 360 minutes after abandonment |
| Require marketing consent | ON | skip customers who didn't opt in at checkout |
| Minimum cart value | 0 | carts below this get no reminder |
| Quiet hours | OFF (22:00–09:00) | holds reminders during a shop-local window; sends when it ends |
| Order confirmations enabled | ON | master switch for the confirmation flow |
| Coupon code / discount amount | FLAT200 / 200 | included in the confirmation message |
| Send test message | — | fires a sample payload (abandoned or order template) to your own phone; 60s cooldown |

Settings are re-checked when a queued reminder fires, so disabling a flow also cancels already-scheduled sends.

---

## Frontend build

```bash
yarn build   # production build of the React frontend (react-router build)
```

There are no test or lint scripts configured. Testing is done via:

- the `/test-flows` Claude Code skill (static state-machine verification + simulated payloads),
- the settings page "Send test" button (live pipeline check),
- an end-to-end run on the dev store (abandon a checkout with a phone number, watch Gadget logs for `pending → scheduled → sending → sent`).

---

## Project structure

```
api/
  models/           # Gadget models, 1:1 with Shopify resources (webhook-synced)
    shopifyCheckout/  # custom fields: customerName, customerPhone, messageId,
                      # whatsappStatus, sendLockId
    shopifyOrder/     # custom fields: orderStatus (confirmed|recovered),
                      # orderWhatsappStatus, orderMessageId, orderSendLockId, customerPhone
    appSettings/      # one record per shop; merchant-facing toggles
  actions/          # global actions: sendAbandonedReminder (delayed job),
                    # sendTestMessage, initializeAppSettings
  lib/              # shared server code: abandonedSend (n8n dispatch + locking),
                    # settings, quietHours, phone
accessControl/      # roles + Gelly row-level security filters per model
web/                # React frontend (Polaris), embedded in Shopify admin
  routes/           # _app._index (dashboard), _app.checkouts.($tab) (tables),
                    # _app.settings (merchant settings)
n8n/                # importable n8n workflow export + setup guide (not synced to Gadget)
settings.gadget.ts  # Gadget framework version + Shopify connection (API 2026-04)
shopify.app*.toml   # Shopify app config (prod / development)
.ignore             # files excluded from Gadget (ggt) sync
.gitignore          # files excluded from git (includes .mcp.json — n8n token)
```

---

## Production deploy checklist

1. Env vars set in the **production** Gadget environment (all three `N8N_*` vars).
2. n8n workflow published and active, with all three credentials attached (`x-secret-key` header auth, Plivo Basic Auth, Gadget API key).
3. The four Gadget callback nodes in n8n point at the **production** app URL, **including the `https://` scheme** (`https://ai-powered-abandoned-checkout.gadget.app/api/graphql`) — a scheme-less URL fails with "Invalid URL" and delivery statuses never update.
4. Deploy backend/frontend through Gadget (promote the environment in the Gadget dashboard).
5. `yarn shopify:deploy` to push the production Shopify app config.
6. Smoke test: settings-page "Send test" for both templates, then one real abandoned checkout and one real order on the store. Verify the n8n execution list shows green runs for the delivery-callback lanes, and that `whatsappStatus` advances past `sent` to `delivered`/`read`.

## Known limitations

- Phone normalization defaults to India's country code (`+91` in `api/lib/phone.js`) for bare 10-digit numbers.
- GDPR redact webhooks (`customers/redact`, `shop/redact`) are received but custom PII redaction is not implemented yet — required before a Shopify App Store submission.
- Send-lock is token-based check-then-act (Gadget has no conditional update); the duplicate-send window is milliseconds, not zero.
- The `api-role` API key used by n8n delivery callbacks has unfiltered read/update on checkouts and orders (no per-shop tenancy filter) — acceptable for a single trusted n8n instance, should be narrowed before multi-tenant use.
- If a Plivo delivery callback arrives before the app saves `messageId`, the n8n lookup finds nothing and the status update is silently skipped (no retry).
- Search on the Abandoned checkouts tab only matches `customerName` / `customerPhone` / `messageId`; standard Shopify fields (email, name) are not search-indexed on the checkout model.
