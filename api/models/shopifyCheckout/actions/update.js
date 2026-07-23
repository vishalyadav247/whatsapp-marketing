import { applyParams, save, ActionOptions } from "gadget-server";
import { preventCrossShopDataAccess } from "gadget-server/shopify";
import { performAbandonedSend } from "../../../lib/abandonedSend";
import { getOrCreateSettings } from "../../../lib/settings";
import { computeSendAt } from "../../../lib/quietHours";
import { normalizePhone, phoneFromNoteAttributes } from "../../../lib/phone";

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
  if (!record.customerPhone)
    record.customerPhone = phoneFromNoteAttributes(record.noteAttributes);
  record.customerPhone = normalizePhone(record.customerPhone);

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
    // "scheduled" is deliberately not sendable here: a queued reminder already
    // exists, and repeated Shopify webhooks must not re-enqueue or reset its
    // timer. The delay stays anchored to the first qualifying webhook.
    if (record.whatsappStatus !== "pending" && record.whatsappStatus !== "sending error") {
      logger.info({ message: "Skipping: already processed", checkoutId: record.id, whatsappStatus: record.whatsappStatus });
      return;
    }

    // ── 2. Per-shop settings gates — all bail BEFORE any status write, so
    //       the record stays "pending" and later webhooks re-evaluate (cart
    //       may grow past the minimum, merchant may enable the feature) ─────
    const settings = await getOrCreateSettings(api, record.shopId, logger);

    if (!settings.abandonedEnabled) {
      logger.info({ message: "Skipping: abandoned reminders disabled for shop", checkoutId: record.id });
      return;
    }
    if (settings.requireMarketingConsent && !record.buyerAcceptsMarketing) {
      logger.info({ message: "Skipping: customer has not accepted marketing", checkoutId: record.id });
      return;
    }
    const cartValue = parseFloat(record.totalPrice ?? "0") || 0;
    if (settings.minimumCartValue > 0 && cartValue < settings.minimumCartValue) {
      logger.info({ message: "Skipping: cart below minimum value", checkoutId: record.id, cartValue, minimum: settings.minimumCartValue });
      return;
    }

    // ── 3. Immediate send or schedule for later ────────────────────────────
    let tz = "UTC";
    try {
      const shop = await api.internal.shopifyShop.findOne(String(record.shopId), { select: { ianaTimezone: true } });
      tz = shop?.ianaTimezone || "UTC";
    } catch {}

    const now = new Date();
    const sendAt = computeSendAt(now, settings.abandonedDelayMinutes, settings, tz);

    if (sendAt.getTime() <= now.getTime()) {
      await performAbandonedSend({
        api,
        logger,
        checkoutId: record.id,
        allowedStatuses: ["pending", "sending error"],
      });
      return;
    }

    // Delayed path: enqueue first, then mark "scheduled". The fixed id
    // dedupes concurrent webhooks — the loser's enqueue throws. But an id
    // rejection can also mean a PREVIOUS job with this id finished and the
    // platform won't reuse it (e.g. the record was reverted to "pending" and
    // is being rescheduled), so on failure re-read the status: if it's
    // "scheduled" a concurrent webhook won; otherwise retry with a unique id.
    const enqueueOpts = { startAt: sendAt, retries: { retryCount: 2 } };
    try {
      await api.enqueue(api.sendAbandonedReminder, { checkoutId: record.id }, {
        ...enqueueOpts,
        id: `abandoned-reminder-${record.id}`,
      });
    } catch (error) {
      const current = await api.internal.shopifyCheckout.findOne(record.id, { select: { whatsappStatus: true } });
      if (current.whatsappStatus === "scheduled") {
        logger.info({ message: "Reminder already enqueued by a concurrent webhook", checkoutId: record.id });
        return;
      }
      logger.info({ message: "Fixed enqueue id unavailable, rescheduling with unique id", checkoutId: record.id, error: error.message });
      await api.enqueue(api.sendAbandonedReminder, { checkoutId: record.id }, {
        ...enqueueOpts,
        id: `abandoned-reminder-${record.id}-${sendAt.getTime()}`,
      });
    }

    await api.internal.shopifyCheckout.update(record.id, { whatsappStatus: "scheduled" });
    logger.info({ message: "Abandoned reminder scheduled", checkoutId: record.id, sendAt, delayMinutes: settings.abandonedDelayMinutes });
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
