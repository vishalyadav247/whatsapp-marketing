// Per-shop settings access for server-side actions.
// Every server consumer (checkout update, order create, global actions) goes
// through getOrCreateSettings, so shops installed before this feature existed
// self-heal a settings record on their first event.

export const ABANDONED_DELAY_OPTIONS = [0, 15, 30, 60, 120, 360];

export const DEFAULT_SETTINGS = {
  abandonedEnabled: true,
  abandonedDelayMinutes: 30,
  requireMarketingConsent: true,
  minimumCartValue: 0,
  quietHoursEnabled: false,
  quietHoursStart: 22,
  quietHoursEnd: 9,
  orderConfirmationEnabled: true,
  orderCouponCode: "FLAT200",
  orderDiscountAmount: "200",
};

export async function getOrCreateSettings(api, shopId, logger) {
  // maybeFindFirst, not findFirst — findFirst throws GGT_RECORD_NOT_FOUND
  // when no record matches, and "no record yet" is the expected case here
  const existing = await api.internal.appSettings.maybeFindFirst({
    filter: { shopId: { equals: shopId } },
  });
  if (existing) return existing;

  try {
    return await api.internal.appSettings.create({
      shop: { _link: shopId },
      ...DEFAULT_SETTINGS,
    });
  } catch (error) {
    // A concurrent event may have created the record first; the unique
    // validation on `shop` rejects the loser — re-read and use the winner.
    logger?.warn({
      message: "appSettings create raced, re-reading",
      shopId,
      error: error.message,
    });
    const winner = await api.internal.appSettings.maybeFindFirst({
      filter: { shopId: { equals: shopId } },
    });
    if (winner) return winner;
    throw error;
  }
}
