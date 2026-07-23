import { applyParams, save, ActionOptions } from "gadget-server";
import { getOrCreateSettings } from "../../../lib/settings";

/** @type { ActionRun } */
export const run = async ({ params, record, logger, api, connections }) => {
  applyParams(params, record);
  await save(record);
};

/** @type { ActionOnSuccess } */
export const onSuccess = async ({ params, record, logger, api, connections }) => {
  // Seed per-shop settings; must never fail the install itself
  try {
    await getOrCreateSettings(api, record.id, logger);
  } catch (error) {
    logger.error({ message: "Failed to create appSettings on install", shopId: record.id, error: error.message });
  }
};

/** @type { ActionOptions } */
export const options = { actionType: "create" };
