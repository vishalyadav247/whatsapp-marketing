Review current Shopify Gadget.dev workflow. Most logic is already working, so do not rebuild everything.

Required changes only:

1. Prevent duplicate records
- For Shopify orders, do not create duplicate app DB entries if webhook/action fires multiple times.
- For abandoned checkouts, do not create duplicate app DB entries if checkout create/update fires multiple times.
- Use Shopify checkout ID / Gadget checkout ID as the unique identifier.
- If record already exists, update it instead of creating new one.

2. Fix missing abandoned checkout fields
Current issue:
customerName, customerPhone, and breezeCheckoutUrl are saving as empty/null.

Fix:
- On checkout create, try to save these fields.
- On checkout update, re-check and fill missing fields again.
- Fetch customer name/phone from shipping address first, then billing address, then checkout/customer fields.
- Fetch Breeze URL from noteAttributes key:
  breeze_abandoned_checkout_url

3. Required abandoned checkout fields
Make sure abandoned checkout DB has and updates these fields:
- checkoutId
- customerName
- customerPhone
- customerEmail
- totalPrice
- productCount
- createdAt
- breezeCheckoutUrl
- whatsappMessageStatus
- recoveryStatus
- recoveredAt
- recoveredOrderId
- n8nWebhookStatusCode
- n8nWebhookResponse
- lastWebhookTriggeredAt

4. Store abandoned checkout line items
- Store line items linked to abandoned checkout.
- Do not duplicate line items on checkout update.
- Use checkoutId + lineItemId or checkoutId + variantId as unique matching logic.
- Update existing line item if already present.

5. Store shipping and billing address
- Store shipping and billing address for abandoned checkout.
- JSON field is fine unless separate DB model already exists.
- Update address data when checkout update provides missing/new address data.

6. WhatsApp status update
When n8n webhook is triggered:
- If response status is 200, update whatsappMessageStatus = "sent".
- Store n8n status code and response.
- If response fails, update whatsappMessageStatus = "failed".
- If phone missing, set whatsappMessageStatus = "skipped_missing_phone".
- If Breeze URL missing, set whatsappMessageStatus = "skipped_missing_url".
- Do not trigger n8n again if whatsappMessageStatus is already "sent".

7. Recovery status
When customer completes checkout and Shopify order is created:
- Match order with abandoned checkout using checkoutId/token/cartToken/email if available.
- Update abandoned checkout:
  recoveryStatus = "recovered"
  recoveredAt = order.createdAt
  recoveredOrderId = order.id
- Do not create duplicate abandoned checkout during recovery.

8. Testing
Test only these cases:
- Same checkout webhook/action fires multiple times → only one abandoned checkout entry.
- Same order webhook/action fires multiple times → only one order entry.
- Checkout first saves without phone/url, then update fills missing fields.
- n8n returns 200 → WhatsApp status becomes sent.
- n8n fails → WhatsApp status becomes failed.
- Recovered checkout creates order → abandoned checkout recoveryStatus becomes recovered.

Important: Do not refactor working parts unnecessarily. Only patch the current workflow to fix missing fields, idempotency, WhatsApp status update, line item duplication, address storage, and recovery status.