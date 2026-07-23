import { applyParams, save, ActionOptions } from "gadget-server";
import { preventCrossShopDataAccess } from "gadget-server/shopify";
import { resolveOrderPhone } from "../../../lib/phone";

/** @type { ActionRun } */
export const run = async ({ params, record, logger, api, connections }) => {
  applyParams(params, record);
  await preventCrossShopDataAccess(params, record);
  // Later order webhooks may carry address/customer data the create webhook
  // didn't — backfill the resolved phone whenever it's still missing
  if (!record.customerPhone) {
    record.customerPhone = resolveOrderPhone(record);
  }
  await save(record);
};

/** @type { ActionOnSuccess } */
export const onSuccess = async ({ params, record, logger, api, connections }) => {
  // Your logic goes here
};

/** @type { ActionOptions } */
export const options = {
  actionType: "update",
  triggers: {
    api: true,
  },
};
