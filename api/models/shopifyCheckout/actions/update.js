import { applyParams, save, ActionOptions } from "gadget-server";
import { preventCrossShopDataAccess } from "gadget-server/shopify";

/** @type { ActionRun } */
export const run = async ({ params, record, logger, api, connections }) => {
  applyParams(params, record);
  await preventCrossShopDataAccess(params, record);

  // Early return: skip saving confirmed orders — they are not abandoned checkouts
  if (record.completedAt) {
    logger.info({
      message: "Skipping save: checkout is a confirmed order, not an abandoned checkout",
      checkoutId: record.id,
    });
    return;
  }

  // Re-resolve missing fields now that addresses may have been synced
  const shippingId = record.shippingAddressId;
  const billingId = record.billingAddressId;
  logger.info({
    message: "Address IDs for lookup",
    shippingAddressId: shippingId,
    billingAddressId: billingId,
  });

  if (!record.customerName || !record.customerPhone) {
    if (shippingId) {
      try {
        const addr = await api.shopifyShippingAddress.findOne(
          String(shippingId),
        );
        if (!record.customerName)
          record.customerName =
            [addr?.firstName, addr?.lastName]
              .filter(Boolean)
              .join(" ")
              .trim() || null;
        if (!record.customerPhone) record.customerPhone = addr?.phone || null;
      } catch {}
    }
    if ((!record.customerName || !record.customerPhone) && billingId) {
      try {
        const addr = await api.shopifyBillingAddress.findOne(String(billingId));
        if (!record.customerName)
          record.customerName =
            [addr?.firstName, addr?.lastName]
              .filter(Boolean)
              .join(" ")
              .trim() || null;
        if (!record.customerPhone) record.customerPhone = addr?.phone || null;
      } catch {}
    }
  }

  await save(record);
};

/** @type { ActionOnSuccess } */
export const onSuccess = async ({ record, logger, api, trigger }) => {
  if (trigger?.type === "api") {
    logger.info({ message: "API-triggered update, skipping n8n webhook", checkoutId: record.id });
    return;
  }

  if (record.completedAt) {
    logger.info({ message: "Checkout skipped: linked to a completed order", checkoutId: record.id, orderId: record.orderId });
    return;
  }

  try {
    if (!record.id) return;

    // ── 1. Idempotency guard ───────────────────────────────────────────────
    if (record.whatsappStatus !== "pending" && record.whatsappStatus !== "sending error") {
      logger.info({ message: "Skipping: already processed", checkoutId: record.id, whatsappStatus: record.whatsappStatus });
      return;
    }

    // ── 2. Resolve customer fields ─────────────────────────────────────────
    let customerName = record.customerName || "";
    let customerPhone = record.customerPhone || null;
    const shippingId = record.shippingAddressId;
    const billingId = record.billingAddressId;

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

    // ── 3. Resolve breeze checkout URL ─────────────────────────────────────
    const breezeAttr =
      (record.noteAttributes || []).find((a) => a.name === "breeze_checkout_url") ||
      (record.noteAttributes || []).find((a) => a.name === "breeze_abandoned_checkout_url");

    const rawBreezeUrl = breezeAttr?.value || record.note || "";
    let checkoutUrl = null;
    if (rawBreezeUrl) {
      try {
        checkoutUrl = new URL(rawBreezeUrl).search || rawBreezeUrl;
      } catch {
        logger.warn({ message: "Invalid breeze checkout URL", checkoutId: record.id, rawBreezeUrl });
      }
    }

    // ── 4. Persist any newly resolved fields ───────────────────────────────
    const needsFieldUpdate =
      (customerName && customerName !== record.customerName) ||
      (customerPhone && customerPhone !== record.customerPhone);

    if (needsFieldUpdate) {
      try {
        await api.internal.shopifyCheckout.update(record.id, {
          customerName: customerName || undefined,
          customerPhone: customerPhone || undefined,
        });
      } catch (e) {
        logger.warn({ message: "Could not persist resolved fields", error: e.message });
      }
    }

    // ── 5. Validate required fields — bail BEFORE locking status ──────────
    // Status stays "pending" so the next update webhook can retry naturally.
    if (!customerPhone) {
      logger.info({ message: "Skipping: missing phone", checkoutId: record.id });
      return;
    }
    if (!checkoutUrl) {
      logger.info({ message: "Skipping: missing breeze URL", checkoutId: record.id });
      return;
    }

    // ── 6. Lock as "sending" then verify no duplicate won the race ─────────
    await api.internal.shopifyCheckout.update(record.id, { whatsappStatus: "sending" });
    const latest = await api.internal.shopifyCheckout.findOne(record.id, { select: { whatsappStatus: true } });
    if (latest.whatsappStatus !== "sending") {
      logger.info({ message: "Duplicate webhook detected, skipping", checkoutId: record.id });
      return;
    }

    // ── 7. Fetch line items ────────────────────────────────────────────────
    let products = [];
    try {
      const items = await api.shopifyCheckoutLineItem.findMany({
        filter: { checkoutId: { equals: record.id } },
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
      logger.warn({ message: "Failed to trigger n8n webhook",checkoutId: record.id, error: error.message });
    }

    // ── 8. Send to n8n ─────────────────────────────────────────────────────
    const payload = {
      checkoutId: record.id,
      customerName,
      email: record.email || null,
      phone: customerPhone,
      checkoutUrl,
      currency: record.currency,
      products,
      totalPrice: record.totalPrice || null,
      token: record.token || null,
      shopifyCreatedAt: record.createdAt,
    };

    logger.info({ message: "Sending to n8n", checkoutId: record.id, customerName });

    const response = await fetch(process.env.N8N_ABANDONED_CHECKOUT_WEBHOOK_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-secret-key": process.env.N8N_WEBHOOK_SECRET,
      },
      body: JSON.stringify(payload),
    });

    try {
      const responseBody = await response.json();
      const message = responseBody?.[0]?.message;
      const messageId = responseBody?.[0]?.message_uuid?.[0] || null;

      if (message === "message(s) queued") {
        await api.internal.shopifyCheckout.update(record.id, { whatsappStatus: "sent", messageId });
      } else {
        await api.internal.shopifyCheckout.update(record.id, { whatsappStatus: "sending error" });
      }
    } catch (error) {
      logger.warn({ message: "Could not parse n8n response", error: error.message });
      await api.internal.shopifyCheckout.update(record.id, { whatsappStatus: "sending error" });
    }

    logger.info({ message: "n8n webhook triggered", status: response.status, checkoutId: record.id });
  } catch (error) {
    logger.error({ message: "Failed to trigger n8n webhook", error: error.message });
  }
};

/** @type { ActionOptions } */
export const options = {
  actionType: "update",
  triggers: {
    api: true,
  },
};
