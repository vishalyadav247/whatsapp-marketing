import type { GadgetModel } from "gadget-server";

// This file describes the schema for the "appSettings" model, go to https://ai-powered-abandoned-checkout.gadget.app/edit to view/edit your model in Gadget
// For more information on how to update this file http://docs.gadget.dev

export const schema: GadgetModel = {
  type: "gadget/model-schema/v2",
  storageKey: "appSettings",
  fields: {
    abandonedDelayMinutes: {
      type: "number",
      default: 30,
      decimals: 0,
      storageKey: "appSettings-abandonedDelayMinutes",
    },
    abandonedEnabled: {
      type: "boolean",
      default: true,
      storageKey: "appSettings-abandonedEnabled",
    },
    lastTestAt: {
      type: "dateTime",
      includeTime: true,
      storageKey: "appSettings-lastTestAt",
    },
    minimumCartValue: {
      type: "number",
      default: 0,
      storageKey: "appSettings-minimumCartValue",
    },
    orderConfirmationEnabled: {
      type: "boolean",
      default: true,
      storageKey: "appSettings-orderConfirmationEnabled",
    },
    orderCouponCode: {
      type: "string",
      default: "FLAT200",
      storageKey: "appSettings-orderCouponCode",
    },
    orderDiscountAmount: {
      type: "string",
      default: "200",
      storageKey: "appSettings-orderDiscountAmount",
    },
    quietHoursEnabled: {
      type: "boolean",
      default: false,
      storageKey: "appSettings-quietHoursEnabled",
    },
    quietHoursEnd: {
      type: "number",
      default: 9,
      decimals: 0,
      storageKey: "appSettings-quietHoursEnd",
    },
    quietHoursStart: {
      type: "number",
      default: 22,
      decimals: 0,
      storageKey: "appSettings-quietHoursStart",
    },
    requireMarketingConsent: {
      type: "boolean",
      default: true,
      storageKey: "appSettings-requireMarketingConsent",
    },
    shop: {
      type: "belongsTo",
      validations: { unique: true },
      parent: { model: "shopifyShop" },
      storageKey: "appSettings-shop",
    },
    testPhone: {
      type: "string",
      storageKey: "appSettings-testPhone",
    },
  },
};
