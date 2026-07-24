import { randomUUID } from "node:crypto";
import { nameFromNoteAttributes, normalizePhone, phoneFromNoteAttributes } from "./phone";

const N8N_FETCH_TIMEOUT_MS = 15_000;

/**
 * Core abandoned-checkout WhatsApp dispatch, shared by the inline path
 * (shopifyCheckout/actions/update.js) and the delayed path
 * (api/actions/sendAbandonedReminder.js). Works entirely from a fresh
 * internal read so both callers get the same race protection.
 *
 * `allowedStatuses` differs per caller:
 *   inline:  ["pending", "sending error"]
 *   delayed: ["scheduled", "sending error"]
 */
export async function performAbandonedSend({ api, logger, checkoutId, allowedStatuses }) {
  // ── 1. Fresh read — the record may have been deleted (order recovery) or
  //       completed since the caller last saw it ─────────────────────────────
  let checkout;
  try {
    checkout = await api.internal.shopifyCheckout.findOne(checkoutId, {
      select: {
        id: true,
        completedAt: true,
        whatsappStatus: true,
        customerName: true,
        customerPhone: true,
        shippingAddressId: true,
        billingAddressId: true,
        noteAttributes: true,
        note: true,
        email: true,
        currency: true,
        totalPrice: true,
        token: true,
        createdAt: true,
      },
    });
  } catch {
    logger.info({ message: "Checkout no longer exists, skipping send", checkoutId });
    return;
  }
  if (!checkout) return;

  if (checkout.completedAt) {
    logger.info({ message: "Checkout completed, skipping send", checkoutId });
    return;
  }

  const status = checkout.whatsappStatus;
  if (!allowedStatuses.includes(status)) {
    logger.info({ message: "Skipping send: status not sendable", checkoutId, whatsappStatus: status });
    return;
  }

  // A scheduled record must never dead-end: any bail below reverts it to
  // "pending" so future webhooks can re-evaluate.
  const bail = async (reason) => {
    logger.info({ message: `Skipping send: ${reason}`, checkoutId });
    if (status === "scheduled") {
      try {
        await api.internal.shopifyCheckout.update(checkoutId, { whatsappStatus: "pending" });
      } catch {}
    }
  };

  // ── 2. Resolve customer fields ───────────────────────────────────────────
  let customerName = checkout.customerName || "";
  let customerPhone = checkout.customerPhone || null;
  const shippingId = checkout.shippingAddressId;
  const billingId = checkout.billingAddressId;

  if (!customerName || !customerPhone) {
    if (shippingId) {
      try {
        const addr = await api.shopifyShippingAddress.findOne(String(shippingId));
        if (!customerName) customerName = [addr?.firstName, addr?.lastName].filter(Boolean).join(" ").trim();
        if (!customerPhone) customerPhone = addr?.phone || null;
      } catch {
        logger.warn("Could not fetch shippingAddress record");
      }
    }
    if ((!customerName || !customerPhone) && billingId) {
      try {
        const addr = await api.shopifyBillingAddress.findOne(String(billingId));
        if (!customerName) customerName = [addr?.firstName, addr?.lastName].filter(Boolean).join(" ").trim();
        if (!customerPhone) customerPhone = addr?.phone || null;
      } catch {
        logger.warn("Could not fetch billingAddress record");
      }
    }
  }
  // Third-party checkouts sometimes stash the phone (and name) in note attributes
  if (!customerName) customerName = nameFromNoteAttributes(checkout.noteAttributes) || "";
  if (!customerPhone) customerPhone = phoneFromNoteAttributes(checkout.noteAttributes);
  customerPhone = normalizePhone(customerPhone);

  // ── 3. Resolve breeze checkout URL ───────────────────────────────────────
  const breezeAttr =
    (checkout.noteAttributes || []).find((a) => a.name === "breeze_checkout_url") ||
    (checkout.noteAttributes || []).find((a) => a.name === "breeze_abandoned_checkout_url");

  const rawBreezeUrl = breezeAttr?.value || checkout.note || "";
  let checkoutUrl = null;
  if (rawBreezeUrl) {
    try {
      checkoutUrl = new URL(rawBreezeUrl).search || rawBreezeUrl;
    } catch {
      logger.warn({ message: "Invalid breeze checkout URL", checkoutId, rawBreezeUrl });
    }
  }

  // ── 4. Persist any newly resolved fields ─────────────────────────────────
  const needsFieldUpdate =
    (customerName && customerName !== checkout.customerName) ||
    (customerPhone && customerPhone !== checkout.customerPhone);

  if (needsFieldUpdate) {
    try {
      await api.internal.shopifyCheckout.update(checkoutId, {
        customerName: customerName || undefined,
        customerPhone: customerPhone || undefined,
      });
    } catch (e) {
      logger.warn({ message: "Could not persist resolved fields", error: e.message });
    }
  }

  // ── 5. Validate required fields — bail BEFORE locking status ─────────────
  if (!customerPhone) return await bail("missing phone");
  if (!checkoutUrl) return await bail("missing breeze URL");

  const webhookUrl = process.env.N8N_ABANDONED_CHECKOUT_WEBHOOK_URL?.trim() || "";
  if (!webhookUrl) {
    logger.error({ message: "N8N_ABANDONED_CHECKOUT_WEBHOOK_URL is not set", checkoutId });
    return await bail("webhook URL not configured");
  }

  // ── 6. Lock as "sending" then verify no duplicate won the race ───────────
  // The entry read is stale by now (address lookups above may take a while),
  // so re-check the guard against the DB immediately before locking, then
  // claim the lock with a unique token and verify we still hold it. Not a
  // true CAS (Gadget has no conditional update), but shrinks the double-send
  // window to milliseconds.
  const lockId = randomUUID();
  let latest;
  try {
    const preLock = await api.internal.shopifyCheckout.findOne(checkoutId, { select: { whatsappStatus: true } });
    if (!allowedStatuses.includes(preLock.whatsappStatus)) {
      logger.info({ message: "Skipping send: already processed (pre-lock read)", checkoutId, whatsappStatus: preLock.whatsappStatus });
      return;
    }
    await api.internal.shopifyCheckout.update(checkoutId, { whatsappStatus: "sending", sendLockId: lockId });
    latest = await api.internal.shopifyCheckout.findOne(checkoutId, { select: { whatsappStatus: true, sendLockId: true } });
  } catch {
    // Record deleted mid-flight by order recovery — designed cancellation
    logger.info({ message: "Checkout deleted during lock, skipping send", checkoutId });
    return;
  }
  if (latest.whatsappStatus !== "sending" || latest.sendLockId !== lockId) {
    logger.info({ message: "Duplicate send detected, skipping", checkoutId });
    return;
  }

  // ── 7. Fetch line items ──────────────────────────────────────────────────
  let products = [];
  try {
    const items = await api.shopifyCheckoutLineItem.findMany({
      filter: { checkoutId: { equals: checkoutId } },
      select: {
        title: true,
        variantTitle: true,
        sku: true,
        quantity: true,
        price: true,
        linePrice: true,
        compareAtPrice: true,
        vendor: true,
        grams: true,
      },
    });
    products = items.map((item) => ({
      title: item.title,
      variantTitle: item.variantTitle || null,
      sku: item.sku || null,
      quantity: item.quantity,
      unitPrice: item.price,
      linePrice: item.linePrice,
      compareAtPrice: item.compareAtPrice || null,
      vendor: item.vendor || null,
      weightGrams: item.grams || null,
    }));
  } catch (error) {
    logger.warn({ message: "Failed to fetch checkout line items", checkoutId, error: error.message });
  }

  // ── 8. Send to n8n ───────────────────────────────────────────────────────
  const payload = {
    checkoutId,
    customerName,
    email: checkout.email || null,
    phone: customerPhone,
    checkoutUrl,
    currency: checkout.currency,
    products,
    totalPrice: checkout.totalPrice || null,
    token: checkout.token || null,
    shopifyCreatedAt: checkout.createdAt,
  };

  logger.info({ message: "Sending to n8n", checkoutId, customerName });

  let response;
  try {
    response = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-secret-key": process.env.N8N_WEBHOOK_SECRET,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(N8N_FETCH_TIMEOUT_MS),
    });
  } catch (error) {
    // Release the lock into a retryable state — otherwise a network
    // failure leaves the record stuck in "sending" forever.
    logger.error({ message: "n8n webhook request failed", checkoutId, error: error.message });
    await api.internal.shopifyCheckout.update(checkoutId, { whatsappStatus: "sending error" });
    return;
  }

  if (!response.ok) {
    logger.warn({ message: "n8n webhook returned non-2xx status", checkoutId, status: response.status });
    await api.internal.shopifyCheckout.update(checkoutId, { whatsappStatus: "sending error" });
    return;
  }

  try {
    const responseBody = await response.json();
    const message = responseBody?.[0]?.message;
    const messageId = responseBody?.[0]?.message_uuid?.[0] || null;

    if (message === "message(s) queued") {
      await api.internal.shopifyCheckout.update(checkoutId, { whatsappStatus: "sent", messageId });
    } else {
      await api.internal.shopifyCheckout.update(checkoutId, { whatsappStatus: "sending error" });
    }
  } catch (error) {
    logger.warn({ message: "Could not parse n8n response", error: error.message });
    await api.internal.shopifyCheckout.update(checkoutId, { whatsappStatus: "sending error" });
  }

  logger.info({ message: "n8n webhook triggered", status: response.status, checkoutId });
}
