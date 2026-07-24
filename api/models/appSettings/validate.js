import { ABANDONED_DELAY_OPTIONS } from "../../lib/settings";

const clampHour = (value, fallback) => {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0 || n > 23) return fallback;
  return n;
};

// Shared by create/update. Clamps recoverable values and throws on
// combinations that would silently break the messaging flows.
export function validateSettings(record) {
  record.quietHoursStart = clampHour(record.quietHoursStart, 22);
  record.quietHoursEnd = clampHour(record.quietHoursEnd, 9);

  if (record.minimumCartValue == null || Number(record.minimumCartValue) < 0) {
    record.minimumCartValue = 0;
  }

  if (!ABANDONED_DELAY_OPTIONS.includes(Number(record.abandonedDelayMinutes))) {
    throw new Error(
      `abandonedDelayMinutes must be one of ${ABANDONED_DELAY_OPTIONS.join(", ")}`
    );
  }

  if (typeof record.orderCouponCode === "string") {
    record.orderCouponCode = record.orderCouponCode.trim();
  }
  if (record.orderConfirmationEnabled && !record.orderCouponCode) {
    throw new Error("orderCouponCode is required when order confirmations are enabled");
  }
  if (typeof record.orderDiscountAmount === "string") {
    record.orderDiscountAmount = record.orderDiscountAmount.trim();
  }
}
