import { applyParams, save, ActionOptions } from "gadget-server";
import { preventCrossShopDataAccess } from "gadget-server/shopify";
import { evaluateAndScheduleAbandonedSend } from "../../../lib/abandonedSchedule";
import { nameFromNoteAttributes, normalizePhone, phoneFromNoteAttributes } from "../../../lib/phone";
import { applyWebhookCustomer } from "../../../lib/webhookCustomer";

/** @type { ActionRun } */
export const run = async ({ params, record, logger, api, connections, trigger }) => {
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
  applyWebhookCustomer(record, trigger);
  if (!record.customerName)
    record.customerName = nameFromNoteAttributes(record.noteAttributes);
  if (!record.customerPhone)
    record.customerPhone = phoneFromNoteAttributes(record.noteAttributes);
  record.customerPhone = normalizePhone(record.customerPhone);

  await save(record);
};

/** @type { ActionOnSuccess } */
export const onSuccess = async ({ record, logger, api, trigger }) => {
  await evaluateAndScheduleAbandonedSend({ api, logger, record, trigger });
};

/** @type { ActionOptions } */
export const options = {
  actionType: "update",
  triggers: {
    api: true,
  },
};
