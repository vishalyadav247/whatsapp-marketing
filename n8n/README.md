# n8n Workflow Setup

This directory contains the exportable n8n workflow that powers all WhatsApp messaging for the app:

```
n8n/workflows/shopify-abandoned-checkout-whatsapp.json
```

The workflow has four independent lanes:

| Lane | Trigger (webhook path) | What it does |
|---|---|---|
| Abandoned reminder | `POST /webhook/abondand-checkout` | Receives the checkout payload from Gadget, sends the WhatsApp template via Plivo, echoes Plivo's response back to Gadget |
| Order confirmation | `POST /webhook/order-confirm` | Same, with the order-confirmation template (coupon code + discount) |
| Abandoned delivery callback | `POST /webhook/plivo-abandoned-status` | Plivo posts delivery status → looks up the checkout by `messageId` in Gadget → updates `whatsappStatus` (`queued`/`sent`/`delivered`/`read`/`failed`; `undelivered` is mapped to `failed`) |
| Order delivery callback | `POST /webhook/plivo-order-status` | Same for orders via `orderMessageId` → `orderWhatsappStatus` |

> Note: the abandoned-checkout webhook path is deliberately spelled `abondand-checkout` (historical typo). Keep it as-is unless you also update `N8N_ABANDONED_CHECKOUT_WEBHOOK_URL` in Gadget.

## Importing into a new n8n instance

1. In n8n: **Workflows → Create → Import from File** and select `workflows/shopify-abandoned-checkout-whatsapp.json`.
2. Create the three credentials below and attach them to the nodes that flag a missing credential.
3. Replace the placeholders listed below.
4. Activate/publish the workflow.
5. Update the Gadget env vars to point at this instance:
   - `N8N_ABANDONED_CHECKOUT_WEBHOOK_URL` = `https://<your-n8n-domain>/webhook/abondand-checkout`
   - `N8N_ORDER_CONFIRMATION_WEBHOOK_URL` = `https://<your-n8n-domain>/webhook/order-confirm`

## Credentials to create (3)

| Credential (type) | Used by | Values |
|---|---|---|
| **Gadget webhook secret** (Header Auth) | the two Gadget-facing webhook triggers | Header name `x-secret-key`, value = the same string as Gadget's `N8N_WEBHOOK_SECRET` env var |
| **Plivo** (Basic Auth) | the two Plivo HTTP nodes | Username = Plivo Auth ID, Password = Plivo Auth Token |
| **Gadget API key** (Header Auth) | the four Gadget GraphQL callback nodes | Header name `Authorization`, value `Bearer <gadget-api-key>` — an API key assigned the `api-role` in Gadget (Settings → API Keys) |

Credentials are **not** included in the export — n8n never exports secrets. After import, open each node with a credential warning and select the matching credential.

## Placeholders to replace after import

| Placeholder / value | Where | Replace with |
|---|---|---|
| `YOUR_PLIVO_AUTH_ID` | URL of both Plivo HTTP nodes | your Plivo Auth ID (`https://api.plivo.com/v1/Account/<AUTH_ID>/Message/`) |
| `YOUR_N8N_DOMAIN` | `url` field inside both Plivo message bodies | your n8n domain — this is where Plivo posts delivery callbacks |
| `YOUR_GADGET_APP_DOMAIN` | URL of the four Gadget GraphQL nodes | **the environment you are targeting**: `ai-powered-abandoned-checkout.gadget.app` for production, `ai-powered-abandoned-checkout--development.gadget.app` for development. The URL **must include `https://`** — n8n's HTTP Request node fails with "Invalid URL" without a scheme |
| `src` number (`+918035383887`) | both Plivo message bodies | your Plivo WhatsApp sender number |
| Template names (`ankastra_abandoned_fb1`, `order_confirmed`) | both Plivo message bodies | your approved WhatsApp template names |
| Header media URL (`https://ankastra.com/cdn/.../banner-pooja-ankastra.jpg`) | both Plivo message bodies | your template header image |

⚠️ **Environment mismatch warning:** the callback nodes must point at the *same* Gadget environment that sent the message. If Gadget production dispatches messages but the callbacks post to the development environment, delivery statuses (`delivered`/`read`/`failed`) silently never update in production. Run one workflow per environment (or duplicate the workflow) if you operate both. The live instance (n8n.ankastra.com) targets **production** as of 2026-07-23.

## Contract with the Gadget app

- Both Gadget-facing webhooks **require** the `x-secret-key` header; requests without it are rejected (401).
- The app treats the send as successful only if the webhook responds with Plivo's queue result passed through unchanged:
  ```json
  [{ "message": "message(s) queued", "message_uuid": ["<plivo-uuid>"] }]
  ```
  Any other body → the app marks the record `sending error` (it will retry on a later webhook).
- Test sends from the app's settings page include `isTest: true` in the payload. The current workflow sends them like real messages (that's what makes them useful as pipeline tests); add an IF branch on `isTest` if you ever want to divert them (e.g., skip analytics).
- The phone number arrives E.164-normalized (e.g. `+919876543210`); the Plivo nodes re-derive the last 10 digits and prefix `+91`. If you serve non-Indian numbers, update that expression (`"dst"` field) as well as `api/lib/phone.js` in the app.

## Known gaps (n8n side)

- **Callback race:** if Plivo's delivery callback arrives before the app has saved `messageId`, the lookup finds nothing and the status update is skipped silently (the IF guard prevents an error, but there is no retry/wait).
- Late callbacks for recovered checkouts find nothing (the checkout row is deleted after the order is placed) — harmless, but they show as "not found" executions.
