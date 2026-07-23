import { randomUUID } from "node:crypto";
import { ActionOptions } from "gadget-server";
import { getOrCreateSettings } from "../lib/settings";
import { normalizePhone } from "../lib/phone";

const N8N_FETCH_TIMEOUT_MS = 15_000;
const TEST_COOLDOWN_MS = 60_000;

// Sends a sample payload to n8n so merchants can verify their WhatsApp
// pipeline from the settings page. `flow` picks the template:
//   "abandoned" → abandoned-cart reminder webhook/template
//   "order"     → order-confirmation webhook/template (uses the shop's saved
//                 coupon settings so the merchant sees the real message)
// Payload shapes are identical to the real dispatches plus an additive
// `isTest: true` flag; no checkout/order records are created or modified.

export const params = {
  phone: { type: "string" },
  flow: { type: "string" },
};

/** @type { ActionRun } */
export const run = async ({ params, logger, api, connections, session }) => {
  const rawPhone = (params.phone || "").trim();
  const digits = rawPhone.replace(/[^\d]/g, "");
  if (!/^\+?[\d\s()-]+$/.test(rawPhone) || digits.length < 8 || digits.length > 15) {
    throw new Error("Enter a valid phone number including the country code, e.g. +919876543210");
  }
  // Adds the default country code (+91) when the merchant enters a bare number
  const phone = normalizePhone(rawPhone);

  const flow = params.flow === "order" ? "order" : "abandoned";
  const webhookUrl =
    flow === "order"
      ? process.env.N8N_ORDER_CONFIRMATION_WEBHOOK_URL?.trim() || ""
      : process.env.N8N_ABANDONED_CHECKOUT_WEBHOOK_URL?.trim() || "";
  if (!webhookUrl) {
    throw new Error(
      flow === "order"
        ? "The order confirmation webhook is not configured (N8N_ORDER_CONFIRMATION_WEBHOOK_URL)"
        : "The abandoned checkout webhook is not configured (N8N_ABANDONED_CHECKOUT_WEBHOOK_URL)"
    );
  }

  const shopId = connections.shopify?.currentShopId
    ? String(connections.shopify.currentShopId)
    : session?.get("shop")
      ? String(session.get("shop"))
      : session?.shopId
        ? String(session.shopId)
        : null;

  // Per-shop cooldown (shared across both flows) so the merchant's messaging
  // pipeline can't be spammed
  let settings = null;
  if (shopId) {
    settings = await getOrCreateSettings(api, shopId, logger);
    if (settings.lastTestAt && Date.now() - new Date(settings.lastTestAt).getTime() < TEST_COOLDOWN_MS) {
      const waitSeconds = Math.ceil((TEST_COOLDOWN_MS - (Date.now() - new Date(settings.lastTestAt).getTime())) / 1000);
      return { success: false, message: `Please wait ${waitSeconds}s before sending another test message` };
    }
  }

  let currency = "INR";
  if (shopId) {
    try {
      const shop = await api.internal.shopifyShop.findOne(shopId, { select: { currency: true } });
      currency = shop?.currency || currency;
    } catch {}
  }

  const payload =
    flow === "order"
      ? {
          orderId: `test-${randomUUID()}`,
          firstName: "Test",
          orderName: "#TEST1001",
          couponCode: settings?.orderCouponCode?.trim() || "FLAT200",
          discountAmount: String(settings?.orderDiscountAmount ?? "").trim() || "200",
          phone,
          email: null,
          shopifyCreatedAt: new Date().toISOString(),
          isTest: true,
        }
      : {
          checkoutId: `test-${randomUUID()}`,
          customerName: "Test Customer",
          email: null,
          phone,
          checkoutUrl: "?test=1",
          currency,
          products: [
            {
              title: "Sample Product",
              variantTitle: null,
              sku: null,
              quantity: 1,
              unitPrice: "499.00",
              linePrice: "499.00",
              compareAtPrice: null,
              vendor: null,
              weightGrams: null,
            },
          ],
          totalPrice: "499.00",
          token: null,
          shopifyCreatedAt: new Date().toISOString(),
          isTest: true,
        };

  logger.info({ message: "Sending test message to n8n", flow, phone });

  if (settings) {
    try {
      await api.internal.appSettings.update(settings.id, { lastTestAt: new Date() });
    } catch {}
  }

  let response;
  try {
    response = await fetch(webhookUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-secret-key": process.env.N8N_WEBHOOK_SECRET,
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(N8N_FETCH_TIMEOUT_MS),
    });
  } catch (error) {
    logger.error({ message: "Test message webhook request failed", flow, error: error.message });
    return { success: false, message: `Could not reach the messaging service: ${error.message}` };
  }

  if (!response.ok) {
    return { success: false, message: `Messaging service returned status ${response.status}` };
  }

  try {
    const responseBody = await response.json();
    const message = responseBody?.[0]?.message;
    if (message === "message(s) queued") {
      return { success: true, message: "Test message queued — check your WhatsApp" };
    }
    return { success: false, message: "Messaging service accepted the request but did not queue a message" };
  } catch {
    // Some n8n workflows return empty/non-JSON bodies on success
    return { success: true, message: "Test request delivered to the messaging service" };
  }
};

/** @type { ActionOptions } */
export const options = {
  triggers: { api: true },
};
