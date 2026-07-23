import { randomUUID } from "node:crypto";
import { applyParams, save, ActionOptions } from "gadget-server";
import { preventCrossShopDataAccess } from "gadget-server/shopify";

const ORDER_CONFIRMATION_COUPON_CODE = "FLAT200"; // {{3}} — static for now (TODO: derive from order)
const ORDER_CONFIRMATION_DISCOUNT_AMOUNT = "200"; // {{4}} — static for now (TODO: derive from order)
const N8N_FETCH_TIMEOUT_MS = 15_000;

/** @type { ActionRun } */
export const run = async ({ params, record, logger, api, connections }) => {
  applyParams(params, record);
  await preventCrossShopDataAccess(params, record);
  await save(record);
};

/** @type { ActionOnSuccess } */
export const onSuccess = async ({ params, record, logger, api, connections, trigger }) => {
  try {
    const checkoutToken = record.checkoutToken;
    const cartToken = record.cartToken;
    const token = record.token;

    let matchedCheckout = null;
    let matchedBy = null;

    logger.info({
      message: "Starting checkout match for order recovery detection",
      orderId: record.id,
      hasCheckoutToken: Boolean(checkoutToken),
      hasCartToken: Boolean(cartToken),
      hasToken: Boolean(token),
    });

    if (checkoutToken) {
      logger.info({
        message: "Attempting checkout match using checkoutToken",
        orderId: record.id,
      });

      const results = await api.shopifyCheckout.findMany({
        filter: { token: { equals: checkoutToken }, shopId: { equals: record.shopId } },
        first: 1,
        select: { id: true, whatsappStatus: true },
      });
      matchedCheckout = results[0] || null;
      if (matchedCheckout) matchedBy = "checkoutToken";

      logger.info({
        message: "Checkout match result for checkoutToken",
        orderId: record.id,
        matched: Boolean(matchedCheckout),
        checkoutId: matchedCheckout?.id ?? null,
        checkoutWhatsappStatus: matchedCheckout?.whatsappStatus ?? null,
      });
    } else {
      logger.info({
        message: "Skipping checkoutToken match because token is missing",
        orderId: record.id,
      });
    }

    if (!matchedCheckout && cartToken) {
      logger.info({
        message: "Attempting checkout match using cartToken",
        orderId: record.id,
      });

      const results = await api.shopifyCheckout.findMany({
        filter: { token: { equals: cartToken }, shopId: { equals: record.shopId } },
        first: 1,
        select: { id: true, whatsappStatus: true },
      });
      matchedCheckout = results[0] || null;
      if (matchedCheckout) matchedBy = "cartToken";

      logger.info({
        message: "Checkout match result for cartToken",
        orderId: record.id,
        matched: Boolean(matchedCheckout),
        checkoutId: matchedCheckout?.id ?? null,
        checkoutWhatsappStatus: matchedCheckout?.whatsappStatus ?? null,
      });
    } else if (!matchedCheckout) {
      logger.info({
        message: "Skipping cartToken match because token is missing",
        orderId: record.id,
      });
    }

    if (!matchedCheckout && token) {
      logger.info({
        message: "Attempting checkout match using order token",
        orderId: record.id,
      });

      const results = await api.shopifyCheckout.findMany({
        filter: { token: { equals: token }, shopId: { equals: record.shopId } },
        first: 1,
        select: { id: true, whatsappStatus: true },
      });
      matchedCheckout = results[0] || null;
      if (matchedCheckout) matchedBy = "token";

      logger.info({
        message: "Checkout match result for order token",
        orderId: record.id,
        matched: Boolean(matchedCheckout),
        checkoutId: matchedCheckout?.id ?? null,
        checkoutWhatsappStatus: matchedCheckout?.whatsappStatus ?? null,
      });
    } else if (!matchedCheckout) {
      logger.info({
        message: "Skipping order token match because token is missing",
        orderId: record.id,
      });
    }

    const matchedCheckoutWasMessaged =
      matchedCheckout && ["sent", "delivered", "read", "queued", "sending"].includes(matchedCheckout.whatsappStatus);

    const orderStatus = matchedCheckoutWasMessaged ? "recovered" : "confirmed";

    await api.internal.shopifyOrder.update(record.id, { orderStatus });
    logger.info({
      message: "Assigned final order status after checkout match evaluation",
      orderId: record.id,
      orderStatus,
      matchedCheckoutId: matchedCheckout?.id ?? null,
      matchedBy,
      matchedCheckoutWhatsappStatus: matchedCheckout?.whatsappStatus ?? null,
      matchedCheckoutWasMessaged: Boolean(matchedCheckoutWasMessaged),
      reason: matchedCheckoutWasMessaged
        ? "Matched checkout had a WhatsApp status indicating prior abandoned-checkout outreach"
        : matchedCheckout
          ? "Matched checkout did not have a WhatsApp status indicating prior outreach"
          : "No matching checkout found for checkoutToken, cartToken, or token",
    });

    if (matchedCheckout) {
      try {
        await api.internal.shopifyCheckout.delete(matchedCheckout.id);
        logger.info({ message: "Deleted matched checkout", checkoutId: matchedCheckout.id, orderId: record.id });
      } catch (deleteError) {
        logger.warn({ message: "Failed to delete matched checkout from Gadget DB", error: deleteError.message, orderId: record.id, checkoutId: matchedCheckout.id });
      }
    }
  } catch (error) {
    logger.error({ message: "Failed to update order status based on checkout match", error: error.message, orderId: record.id });
  }

  try {
    const webhookUrl = process.env.N8N_ORDER_CONFIRMATION_WEBHOOK_URL?.trim() || "";
    const triggerType =
      trigger?.type ??
      trigger?.topic ??
      trigger?.name ??
      trigger?.event ??
      null;

    logger.info({
      message: "Starting order-confirmation WhatsApp block",
      orderId: record.id ?? null,
      triggerType,
      recordOrderWhatsappStatus: record.orderWhatsappStatus ?? null,
      recordOrderStatus: record.orderStatus ?? null,
      hasRecordPhone: Boolean(record.phone),
      hasShippingAddress: Boolean(record.shippingAddress),
      hasBillingAddress: Boolean(record.billingAddress),
      isWebhookConfigured: Boolean(webhookUrl),
    });

    if (!record.id) {
      logger.info({
        message: "Order confirmation skip: missing order id",
        reason: "missing_order_id",
      });
      return;
    }

    if (!webhookUrl) {
      logger.info({
        message: "Order confirmation skip: webhook URL not configured",
        orderId: record.id,
        reason: "missing_webhook_url",
      });
      return;
    }

    const normalizedInitialWhatsappStatus = record.orderWhatsappStatus ?? "pending";

    logger.info({
      message: "Order confirmation idempotency status normalized",
      orderId: record.id,
      rawOrderWhatsappStatus: record.orderWhatsappStatus ?? null,
      normalizedOrderWhatsappStatus: normalizedInitialWhatsappStatus,
    });

    if (normalizedInitialWhatsappStatus !== "pending" && normalizedInitialWhatsappStatus !== "sending error") {
      logger.info({
        message: "Order confirmation skip: already processed by idempotency guard",
        orderId: record.id,
        reason: "already_processed",
        normalizedOrderWhatsappStatus: normalizedInitialWhatsappStatus,
      });
      return;
    }

    const latestOrder = await api.internal.shopifyOrder.findOne(record.id, {
      select: {
        id: true,
        orderStatus: true,
        orderWhatsappStatus: true,
        phone: true,
        name: true,
        email: true,
        shopifyCreatedAt: true,
        createdAt: true,
        shippingAddress: true,
        billingAddress: true,
      },
    });

    const normalizedLatestWhatsappStatus = latestOrder.orderWhatsappStatus ?? "pending";

    logger.info({
      message: "Loaded latest order state for order-confirmation send decision",
      orderId: record.id,
      orderStatus: latestOrder.orderStatus ?? null,
      orderWhatsappStatus: latestOrder.orderWhatsappStatus ?? null,
      normalizedOrderWhatsappStatus: normalizedLatestWhatsappStatus,
      hasPhone: Boolean(latestOrder.phone),
      hasShippingAddress: Boolean(latestOrder.shippingAddress),
      hasBillingAddress: Boolean(latestOrder.billingAddress),
    });

    if (normalizedLatestWhatsappStatus !== "pending" && normalizedLatestWhatsappStatus !== "sending error") {
      logger.info({
        message: "Order confirmation skip: latest order already processed",
        orderId: record.id,
        reason: "latest_status_not_sendable",
        normalizedOrderWhatsappStatus: normalizedLatestWhatsappStatus,
      });
      return;
    }

    if (latestOrder.orderStatus === "recovered") {
      logger.info({
        message: "Order confirmation skip: recovered order already messaged",
        orderId: record.id,
        reason: "recovered_order",
      });
      return;
    }

    const shippingAddress = latestOrder.shippingAddress ?? {};
    const billingAddress = latestOrder.billingAddress ?? {};
    const resolvedOrderName = latestOrder.name || null;
    const resolvedFullName =
      shippingAddress.firstName ||
      billingAddress.firstName ||
      shippingAddress.name ||
      billingAddress.name ||
      resolvedOrderName ||
      null;

    const derivedFirstName =
      typeof resolvedFullName === "string"
        ? resolvedFullName
            .trim()
            .split(/\s+/)
            .find(Boolean) || null
        : null;

    const firstName =
      latestOrder.phone && shippingAddress.firstName
        ? shippingAddress.firstName
        : latestOrder.phone && billingAddress.firstName
          ? billingAddress.firstName
          : shippingAddress.firstName ||
            billingAddress.firstName ||
            derivedFirstName ||
            null;

    const phone =
      latestOrder.phone ||
      shippingAddress.phone ||
      billingAddress.phone ||
      null;

    logger.info({
      message: "Resolved order-confirmation recipient fields",
      orderId: record.id,
      hasPhone: Boolean(phone),
      resolvedFirstName: firstName,
      usedOrderPhone: Boolean(latestOrder.phone),
      usedShippingPhone: !latestOrder.phone && Boolean(shippingAddress.phone),
      usedBillingPhone: !latestOrder.phone && !shippingAddress.phone && Boolean(billingAddress.phone),
      usedShippingFirstName: Boolean(shippingAddress.firstName),
      usedBillingFirstName: !shippingAddress.firstName && Boolean(billingAddress.firstName),
      usedDerivedFirstName: !shippingAddress.firstName && !billingAddress.firstName && Boolean(derivedFirstName),
    });

    if (!phone) {
      logger.info({
        message: "Order confirmation skip: missing phone after resolution",
        orderId: record.id,
        reason: "missing_phone",
      });
      return;
    }

    if (!firstName) {
      logger.info({
        message: "Order confirmation skip: missing first name after resolution",
        orderId: record.id,
        reason: "missing_first_name",
      });
      return;
    }

    // Claim the send lock with a unique token so a concurrent duplicate
    // webhook (which would write its own token) can be detected below.
    const lockId = randomUUID();
    await api.internal.shopifyOrder.update(record.id, { orderWhatsappStatus: "sending", orderSendLockId: lockId });

    const lockedOrder = await api.internal.shopifyOrder.findOne(record.id, {
      select: {
        id: true,
        orderWhatsappStatus: true,
        orderSendLockId: true,
        orderStatus: true,
        phone: true,
        name: true,
        email: true,
        shopifyCreatedAt: true,
        createdAt: true,
        shippingAddress: true,
        billingAddress: true,
      },
    });

    if (lockedOrder.orderWhatsappStatus !== "sending" || lockedOrder.orderSendLockId !== lockId) {
      logger.info({
        message: "Order confirmation skip: send lock not held after status update",
        orderId: record.id,
        reason: "sending_lock_not_held",
        currentOrderWhatsappStatus: lockedOrder.orderWhatsappStatus ?? null,
      });
      return;
    }

    const payload = {
      orderId: record.id,
      firstName,
      orderName: lockedOrder.name || null,
      couponCode: ORDER_CONFIRMATION_COUPON_CODE,
      discountAmount: ORDER_CONFIRMATION_DISCOUNT_AMOUNT,
      phone,
      email: lockedOrder.email || null,
      shopifyCreatedAt: lockedOrder.shopifyCreatedAt ?? lockedOrder.createdAt,
    };

    logger.info({
      message: "Sending order confirmation to n8n",
      orderId: record.id,
      resolvedFirstName: firstName,
      hasPhone: Boolean(phone),
      hasEmail: Boolean(lockedOrder.email),
      hasOrderName: Boolean(lockedOrder.name),
    });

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
      // Release the lock into a retryable state — otherwise a network
      // failure leaves the order stuck in "sending" forever.
      logger.error({ message: "Order confirmation webhook request errored", orderId: record.id, error: error.message });
      await api.internal.shopifyOrder.update(record.id, { orderWhatsappStatus: "sending error" });
      return;
    }

    if (!response.ok) {
      logger.warn({
        message: "Order confirmation webhook request failed",
        orderId: record.id,
      });
      await api.internal.shopifyOrder.update(record.id, { orderWhatsappStatus: "sending error" });
      return;
    }

    try {
      const responseBody = await response.json();
      const message = responseBody?.[0]?.message;
      const messageId = responseBody?.[0]?.message_uuid?.[0] || null;

      if (message === "message(s) queued") {
        await api.internal.shopifyOrder.update(record.id, { orderWhatsappStatus: "sent", orderMessageId:messageId });
      } else {
        await api.internal.shopifyOrder.update(record.id, { orderWhatsappStatus: "sending error" });
      }
      
    } catch (error) {
      logger.warn({
        message: "Could not parse n8n order-confirmation response as JSON",
        orderId: record.id,
        reason: "invalid_json_response",
        error: error.message,
      });
      await api.internal.shopifyOrder.update(record.id, { orderWhatsappStatus: "sending error" });
      return;
    }

    logger.info({ message: "n8n webhook triggered", status: response.status, orderId: record.id });
  } catch (error) {
    logger.error({ message: "Failed to send order-confirmation WhatsApp", error: error.message, orderId: record.id ?? null });
  }
};

/** @type { ActionOptions } */
export const options = {
  actionType: "create",
  triggers: {
    api: true,
  },
};