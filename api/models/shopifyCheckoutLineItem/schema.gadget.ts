import type { GadgetModel } from "gadget-server";

// This file describes the schema for the "shopifyCheckoutLineItem" model, go to https://ai-powered-abandoned-checkout.gadget.app/edit to view/edit your model in Gadget
// For more information on how to update this file http://docs.gadget.dev

export const schema: GadgetModel = {
  type: "gadget/model-schema/v2",
  storageKey: "DataModel-Shopify-CheckoutLineItem",
  fields: {},
  shopify: {
    fields: {
      appliedDiscounts: { filterIndex: false, searchIndex: false },
      checkout: true,
      compareAtPrice: { filterIndex: false, searchIndex: false },
      discountAllocations: { filterIndex: false, searchIndex: false },
      fulfillmentService: { filterIndex: false, searchIndex: false },
      grams: { filterIndex: false, searchIndex: false },
      key: { searchIndex: false },
      linePrice: { filterIndex: false, searchIndex: false },
      price: { filterIndex: false, searchIndex: false },
      quantity: { filterIndex: false, searchIndex: false },
      requiresShipping: { filterIndex: false, searchIndex: false },
      shop: { searchIndex: false },
      sku: { filterIndex: false, searchIndex: false },
      taxable: { filterIndex: false, searchIndex: false },
      title: { filterIndex: false, searchIndex: false },
      variantTitle: { filterIndex: false, searchIndex: false },
      vendor: { filterIndex: false, searchIndex: false },
    },
  },
};
