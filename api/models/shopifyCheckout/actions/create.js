import { applyParams, save, ActionOptions } from "gadget-server";
import { preventCrossShopDataAccess } from "gadget-server/shopify";
import { normalizePhone, phoneFromNoteAttributes } from "../../../lib/phone";

/** @type { ActionRun } */
export const run = async ({ params, record, logger, api }) => {

  applyParams(params, record);
  await preventCrossShopDataAccess(params, record);

  // Skip save entirely for confirmed orders — not abandoned checkouts
  if (record.completedAt) {
    logger.info({ message: "Skipping save: checkout is a confirmed order, not an abandoned checkout", checkoutId: record.id });
    return;
  }

  // Attempt to resolve customer name + phone from addresses (may not be synced yet;
    // onSuccess will re-resolve if needed)
    const shippingId = record.shippingAddressId;
    const billingId = record.billingAddressId;

    logger.info({ message: "Address IDs for lookup", shippingAddressId: shippingId, billingAddressId: billingId });

    let resolvedName = "";
    let resolvedPhone = null;

    if (shippingId) {
      try {
        const addr = await api.shopifyShippingAddress.findOne(String(shippingId));
        resolvedName = [addr?.firstName, addr?.lastName].filter(Boolean).join(" ").trim();
        if (!resolvedPhone) resolvedPhone = addr?.phone || null;
      } catch {
        // address not yet synced; onSuccess will resolve it
      }
    }

    if ((!resolvedPhone || !resolvedName) && billingId) {
      try {
        const addr = await api.shopifyBillingAddress.findOne(String(billingId));
        if (!resolvedPhone) resolvedPhone = addr?.phone || null;
        if (!resolvedName) resolvedName = [addr?.firstName, addr?.lastName].filter(Boolean).join(" ").trim();
      } catch {
        // address not yet synced; onSuccess will resolve it
      }
    }

    if (resolvedName) record.customerName = resolvedName;
    if (resolvedPhone) record.customerPhone = resolvedPhone;
    if (!record.customerPhone)
      record.customerPhone = phoneFromNoteAttributes(record.noteAttributes);
    record.customerPhone = normalizePhone(record.customerPhone);

  await save(record);
};

/** @type { ActionOnSuccess } */
export const onSuccess = async ({ record, logger, api }) => {
  if (record.completedAt) {
    logger.info({ message: "Checkout linked to order, skipping WhatsApp flow", checkoutId: record.id });
    return;
  }
};

/** @type { ActionOptions } */
export const options = {
  actionType: "create",
  triggers: {
    api: true,
  },
};