import type { GadgetModel } from "gadget-server";

// This file describes the schema for the "shopifyCheckout" model, go to https://ai-powered-abandoned-checkout.gadget.app/edit to view/edit your model in Gadget
// For more information on how to update this file http://docs.gadget.dev

export const schema: GadgetModel = {
  type: "gadget/model-schema/v2",
  storageKey: "DataModel-Shopify-Checkout",
  fields: {
    customerAcceptsMarketing: {
      type: "boolean",
      storageKey: "customerAcceptsMarketing-field",
    },
    customerName: { type: "string", storageKey: "gvNPuxa-2mUh" },
    customerPhone: { type: "string", storageKey: "W_shHVm9lWyI" },
    messageId: { type: "string", storageKey: "zgQkphrNubLq" },
    sendLockId: { type: "string", storageKey: "sendLockId-field" },
    whatsappStatus: {
      type: "enum",
      default: "pending",
      acceptMultipleSelections: false,
      acceptUnlistedOptions: false,
      options: [
        "sent",
        "delivered",
        "failed",
        "read",
        "queued",
        "pending",
        "scheduled",
        "sending error",
        "sending",
        "cancelled",
      ],
      storageKey: "WDj-z_H2t9Vx",
    },
  },
  shopify: {
    fields: {
      billingAddress: { searchIndex: false },
      buyerAcceptsMarketing: {
        filterIndex: false,
        searchIndex: false,
      },
      completedAt: { filterIndex: false, searchIndex: false },
      currency: { filterIndex: false, searchIndex: false },
      email: { filterIndex: false, searchIndex: false },
      name: { filterIndex: false, searchIndex: false },
      note: { filterIndex: false, searchIndex: false },
      noteAttributes: { filterIndex: false, searchIndex: false },
      order: { searchIndex: false },
      shippingAddress: { searchIndex: false },
      shop: { searchIndex: false },
      token: { searchIndex: false },
      totalPrice: { filterIndex: false, searchIndex: false },
      userId: { filterIndex: false, searchIndex: false },
    },
  },
};
