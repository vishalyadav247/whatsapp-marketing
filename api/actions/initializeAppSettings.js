import { ActionOptions } from "gadget-server";
import { getOrCreateSettings } from "../lib/settings";

// Called by the settings page when no appSettings record exists yet
// (shops installed before this feature). Creation is server-side only so
// two open admin tabs can't race each other into duplicates.

/** @type { ActionRun } */
export const run = async ({ params, logger, api, connections, session }) => {
  const shopId = connections.shopify?.currentShopId
    ? String(connections.shopify.currentShopId)
    : session?.get("shop")
      ? String(session.get("shop"))
      : session?.shopId
        ? String(session.shopId)
        : null;

  if (!shopId) {
    throw new Error("Could not resolve the current shop from the session");
  }

  const settings = await getOrCreateSettings(api, shopId, logger);
  return { settingsId: settings.id };
};

/** @type { ActionOptions } */
export const options = {
  triggers: { api: true },
};
