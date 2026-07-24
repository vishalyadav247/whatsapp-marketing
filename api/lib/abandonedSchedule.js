import { performAbandonedSend } from "./abandonedSend";
import { getOrCreateSettings } from "./settings";
import { computeSendAt } from "./quietHours";

/**
 * Gate evaluation + immediate-send / delayed-schedule for an abandoned
 * checkout. Shared by shopifyCheckout create.js and update.js onSuccess —
 * Breeze checkouts often arrive complete on the checkouts/create webhook and
 * never receive a follow-up update, so the create action must evaluate too.
 *
 * Safe to call from both entry points: the idempotency guard only lets
 * "pending" / "sending error" records through, so a create followed by an
 * update cannot double-schedule.
 */
export async function evaluateAndScheduleAbandonedSend({ api, logger, record, trigger }) {
  // API-triggered actions skip dispatch to prevent loops — the send path
  // itself writes back via api.internal.shopifyCheckout.update()
  if (trigger?.type === "api") {
    logger.info({ message: "API-triggered action, skipping n8n webhook", checkoutId: record.id });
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
    // A just-created record may not have the schema default applied on the
    // in-memory instance yet, so a missing status counts as "pending".
    const status = record.whatsappStatus ?? "pending";
    if (status !== "pending" && status !== "sending error") {
      logger.info({ message: "Skipping: already processed", checkoutId: record.id, whatsappStatus: status });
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
    // Consent is satisfied by EITHER the checkout-level snapshot OR the
    // customer-level flag from the webhook payload — Breeze never populates
    // the checkout-level one, so the customer flag is the real signal there.
    const hasConsent = record.buyerAcceptsMarketing || record.customerAcceptsMarketing;
    if (settings.requireMarketingConsent && !hasConsent) {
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
}
