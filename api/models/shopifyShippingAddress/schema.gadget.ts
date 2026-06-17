import type { GadgetModel } from "gadget-server";

// This file describes the schema for the "shopifyShippingAddress" model, go to https://ai-powered-abandoned-checkout.gadget.app/edit to view/edit your model in Gadget
// For more information on how to update this file http://docs.gadget.dev

export const schema: GadgetModel = {
  type: "gadget/model-schema/v2",
  storageKey: "DataModel-Shopify-ShippingAddress",
  fields: {},
  searchIndex: false,
  shopify: {
    fields: {
      address1: { filterIndex: false, searchIndex: false },
      address2: { filterIndex: false, searchIndex: false },
      checkouts: true,
      city: { filterIndex: false, searchIndex: false },
      company: { filterIndex: false, searchIndex: false },
      country: { filterIndex: false, searchIndex: false },
      countryCode: { filterIndex: false, searchIndex: false },
      firstName: { filterIndex: false, searchIndex: false },
      lastName: { filterIndex: false, searchIndex: false },
      phone: { filterIndex: false, searchIndex: false },
      province: { filterIndex: false, searchIndex: false },
      provinceCode: { filterIndex: false, searchIndex: false },
      shop: { searchIndex: false },
      zipCode: { filterIndex: false, searchIndex: false },
    },
  },
};
