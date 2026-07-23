import { applyParams, save, ActionOptions } from "gadget-server";
import { preventCrossShopDataAccess } from "gadget-server/shopify";
import { getOrCreateSettings } from "../../../lib/settings";

/** @type { ActionRun } */
export const run = async ({ params, record, logger, api, connections }) => {
  applyParams(params, record);
  await preventCrossShopDataAccess(params, record);
  await save(record);
};

/** @type { ActionOnSuccess } */
export const onSuccess = async ({ params, record, logger, api, connections }) => {
  // Safety net: ensure the settings record exists after a reinstall
  try {
    await getOrCreateSettings(api, record.id, logger);
  } catch (error) {
    logger.error({ message: "Failed to ensure appSettings on reinstall", shopId: record.id, error: error.message });
  }
};

/** @type { ActionOptions } */
export const options = { actionType: "update" };
