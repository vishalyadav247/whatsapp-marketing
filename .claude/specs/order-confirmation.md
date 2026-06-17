# Order-confirmation WhatsApp message

Send an order-confirmation WhatsApp (via n8n) when a real order is created,
mirroring the abandoned-checkout flow in
`api/models/shopifyCheckout/actions/update.js` (resolve fields → POST to n8n →
record status).

## Where it lives

`api/models/shopifyOrder/actions/create.js` — `onSuccess`, as a **second,
independent `try/catch`** AFTER the existing checkout-match / `orderStatus` /
delete logic. A failure in one block must not break the other.

No re-entrancy guard is needed: `api.internal.shopifyOrder.update()` triggers the
order `update` action, whose `onSuccess` is empty, so it never re-enters
`create.onSuccess`. `options` stays `{ actionType: "create" }`.

## n8n / env

- POST to `N8N_ORDER_CONFIRMATION_WEBHOOK_URL` (new env var).
- Reuse `N8N_WEBHOOK_SECRET` as header `x-secret-key`.
- Response parsed the same way as the checkout flow: `[{message, message_uuid}]`.
  `message === "message(s) queued"` → `sent` + `orderMessageId`; anything else
  (or a parse failure) → `sending error`.

## WhatsApp template body params

- `{{1}}` = customer first name — from `record.shippingAddress?.firstName`,
  falling back to `record.billingAddress?.firstName`.
- `{{2}}` = order name (e.g. `#1054`) — `record.name`.
- `{{3}}` = coupon code — **static** `"FLAT200"` for now (module constant
  `ORDER_CONFIRMATION_COUPON_CODE`; TODO: derive from the order later).
- `{{4}}` = discount amount — **static** `"200"` for now (module constant
  `ORDER_CONFIRMATION_DISCOUNT_AMOUNT`; TODO: derive from the order later).

Because {{3}}/{{4}} are static, there is no empty-param case and no discount-code
extraction from `discountCodes`.

## Model fields (`shopifyOrder/schema.gadget.ts`)

- `orderWhatsappStatus` (enum: `pending` / `sending` / `sent` / `sending error`,
  default `pending`) — idempotency + send tracking.
- `orderMessageId` (string) — Plivo message UUID returned by n8n.

These are separate from the model's pre-existing `whatsappStatus` / `messageId`
fields so the confirmation status never collides with anything else.

## Flow (onSuccess, second block)

1. **G0** bail if `!record.id` or `N8N_ORDER_CONFIRMATION_WEBHOOK_URL` unset
   (before locking, so status isn't stuck at `sending`).
2. **G1** idempotency: skip unless `orderWhatsappStatus ∈ {pending, sending error}`.
3. **G2** skip recovered: **re-read** `orderStatus` from the DB (the in-memory
   `record.orderStatus` is not updated by block 1's internal update); if
   `recovered`, skip — these customers already got an abandoned-checkout message.
4. Resolve `firstName`, `phone` (`record.phone` → shipping → billing), `orderName`
   from the order's embedded JSON (orders embed addresses directly; no relationship
   fetch).
5. Bail BEFORE locking if `phone` or `firstName` is missing (status stays
   `pending`).
6. Lock `orderWhatsappStatus = "sending"`, then re-read to detect a duplicate
   `orders/create` webhook winning the race — bail if changed.
7. Build payload, POST to n8n, parse response, write final status.

## Product decisions (locked)

- **Recovered orders are skipped** — no second message.
- **{{3}}/{{4}} are static** — no per-order coupon/discount extraction yet.

## Verification (Gadget platform — no local dev server)

1. Confirm `orderWhatsappStatus` shows 4 options / default `pending` in the Data
   viewer; `orderMessageId` exists.
2. Set `N8N_ORDER_CONFIRMATION_WEBHOOK_URL` in Gadget env vars (point at a test
   n8n workflow first); `N8N_WEBHOOK_SECRET` already exists.
3. Deploy; place a test order (or replay an `orders/create` webhook). Watch Gadget
   Logs; confirm `pending → sending → sent` and `orderMessageId` populates, and
   n8n received `firstName/orderName/couponCode/discountAmount`.
4. Idempotency: re-deliver the same webhook → "already processed"/"duplicate", no
   re-POST.
5. Recovered skip: order matching a checkout already `sent` → block 2 skips.
6. Independence: an induced error in block 1 still lets block 2 run, and vice versa.
