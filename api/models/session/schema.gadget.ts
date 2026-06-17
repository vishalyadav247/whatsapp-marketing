import type { GadgetModel } from "gadget-server";

// This file describes the schema for the "session" model, go to https://ai-powered-abandoned-checkout.gadget.app/edit to view/edit your model in Gadget
// For more information on how to update this file http://docs.gadget.dev

export const schema: GadgetModel = {
  type: "gadget/model-schema/v2",
  storageKey: "Qfb0L-II5xJ0",
  fields: {
    roles: {
      type: "roleList",
      default: ["unauthenticated"],
      storageKey: "jk4ve64txFm-",
    },
  },
  shopify: { fields: { shop: true, shopifySID: true } },
};
