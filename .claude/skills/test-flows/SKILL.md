---
name: test-flows
description: >
  Test the abandoned-checkout and order-confirmation flows of this Gadget Shopify app.
  Use when the user says "test the flow", "test checkout", "test n8n", "simulate a
  webhook", or after changing any file under api/models/. Runs static state-machine
  checks via the gadget-tester subagent and generates simulated n8n webhook payloads.
---

# Test Flows

This app has no local server or test runner. Testing = (1) static consistency
verification, (2) simulated webhook payloads against n8n, (3) manual verification
in the Gadget dashboard.

## Step 1 — Static verification

Launch the `gadget-tester` subagent (Agent tool, subagent_type: gadget-tester) with
the list of changed files. It verifies schema/code consistency, the whatsappStatus
and orderWhatsappStatus state machines, loop prevention, and the n8n payload contract.

## Step 2 — Simulate the n8n webhook (optional, needs user-provided URL)

Ask the user for their n8n **test webhook URL** (n8n editor → Webhook node →
"Test URL") — never invent one. Then:

```bash
curl -X POST "$N8N_TEST_URL" \
  -H "Content-Type: application/json" \
  -H "x-secret-key: $N8N_WEBHOOK_SECRET" \
  -d '{
    "checkoutId": "test-123",
    "customerName": "Test User",
    "email": "test@example.com",
    "phone": "+919999999999",
    "checkoutUrl": "?cart=abc123",
    "currency": "INR",
    "products": [{"title": "Test Product", "quantity": 1, "unitPrice": "499.00", "linePrice": "499.00"}],
    "totalPrice": "499.00",
    "token": "tok_test",
    "shopifyCreatedAt": "2026-01-01T00:00:00Z"
  }'
```

Expected n8n response: `[{"message": "message(s) queued", "message_uuid": ["..."]}]`.
Anything else means the app will mark the checkout `sending error`.

## Step 3 — End-to-end on the dev store

1. `yarn shopify:config:use:development` then `yarn shopify:dev`.
2. On the dev store, add a product to cart, start checkout with a phone number,
   abandon it.
3. Watch Gadget dashboard → Logs for the `checkouts/update` action; confirm
   whatsappStatus transitions `pending → sending → sent` and `messageId` is set.
4. Complete the checkout as an order; confirm the checkout row is deleted and
   `shopifyOrder.orderStatus` becomes `recovered`.
5. Check the app UI (`/checkouts`) reflects both tables correctly.

## Reporting

Summarize as PASS/FAIL per step with evidence (log lines, record states). If Step 1
fails, do not proceed to Step 2/3 — fix consistency issues first.
