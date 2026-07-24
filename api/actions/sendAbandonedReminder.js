import { ActionOptions } from "gadget-server";
import { performAbandonedSend } from "../lib/abandonedSend";
import { getOrCreateSettings } from "../lib/settings";
import { computeSendAt, hourInTimezone, isQuietHour } from "../lib/quietHours";

// Fires a delayed abandoned-checkout reminder. Enqueued by the shared
// scheduler (lib/abandonedSchedule.js, called from shopifyCheckout create.js
// and update.js) with startAt = webhook time + configured delay (adjusted for
// quiet hours). Settings are re-read at fire time, so
// disabling the feature mid-delay cancels the send (status reverts to
// "pending" and nothing is dispatched).

export const params = {
  checkoutId: { type: "string" },
};

/** @type { ActionRun } */
export const run = async ({ params, logger, api }) => {
  const checkoutId = params.checkoutId;
  if (!checkoutId) return;

  let checkout;
  try {
    checkout = await api.internal.shopifyCheckout.findOne(checkoutId, {
      select: {
        id: true,
        completedAt: true,
        whatsappStatus: true,
        buyerAcceptsMarketing: true,
        customerAcceptsMarketing: true,
        totalPrice: true,
        shopId: true,
      },
    });
  } catch {
    logger.info({ message: "Scheduled reminder: checkout gone (recovered/deleted)", checkoutId });
    return;
  }
  if (!checkout) return;

  const revertToPending = async (reason) => {
    logger.info({ message: `Scheduled reminder cancelled: ${reason}`, checkoutId });
    if (checkout.whatsappStatus === "scheduled") {
      try {
        await api.internal.shopifyCheckout.update(checkoutId, { whatsappStatus: "pending" });
      } catch {}
    }
  };

  // A "scheduled" record must never strand: any unexpected throw below
  // (settings load, shop lookup, re-enqueue) reverts it to "pending" so
  // future webhooks can re-process. performAbandonedSend manages its own
  // status transitions internally and never throws past a status write.
  try {
    if (checkout.completedAt) {
      // completedAt gates every send path, so "pending" is inert here —
      // reverting just keeps the dashboard status honest
      return await revertToPending("checkout completed");
    }

    const settings = await getOrCreateSettings(api, checkout.shopId, logger);

    // Re-check gates with current settings — merchant may have changed them
    // while this job was queued
    if (!settings.abandonedEnabled) return await revertToPending("reminders disabled");
    // Checkout-level OR customer-level consent satisfies the gate (Breeze
    // never populates the checkout-level buyer_accepts_marketing snapshot)
    if (
      settings.requireMarketingConsent &&
      !checkout.buyerAcceptsMarketing &&
      !checkout.customerAcceptsMarketing
    ) {
      return await revertToPending("customer has not accepted marketing");
    }
    const cartValue = parseFloat(checkout.totalPrice ?? "0") || 0;
    if (settings.minimumCartValue > 0 && cartValue < settings.minimumCartValue) {
      return await revertToPending("cart below minimum value");
    }

    // Quiet hours re-check at fire time (window may have been widened since
    // scheduling). Timestamped id: the original fixed id may still be held
    // by this very run.
    if (settings.quietHoursEnabled) {
      const shop = await api.internal.shopifyShop.findOne(String(checkout.shopId), {
        select: { ianaTimezone: true },
      });
      const tz = shop?.ianaTimezone || "UTC";
      const nowHour = hourInTimezone(new Date(), tz);
      if (isQuietHour(nowHour, settings.quietHoursStart, settings.quietHoursEnd)) {
        const nextSendAt = computeSendAt(new Date(), 0, settings, tz);
        logger.info({ message: "Scheduled reminder inside quiet hours, re-enqueueing", checkoutId, nextSendAt });
        await api.enqueue(
          api.sendAbandonedReminder,
          { checkoutId },
          { id: `abandoned-reminder-${checkoutId}-${nextSendAt.getTime()}`, startAt: nextSendAt, retries: { retryCount: 2 } }
        );
        return;
      }
    }

    await performAbandonedSend({
      api,
      logger,
      checkoutId,
      allowedStatuses: ["scheduled", "sending error"],
    });
  } catch (error) {
    logger.error({ message: "Scheduled reminder failed, reverting to pending", checkoutId, error: error.message });
    await revertToPending("unexpected error");
  }
};

/** @type { ActionOptions } */
export const options = {
  triggers: { api: true },
};
