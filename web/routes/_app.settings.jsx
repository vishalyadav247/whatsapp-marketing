import { useEffect, useMemo, useRef, useState } from "react";
import { useFindFirst, useAction, useGlobalAction } from "@gadgetinc/react";
import { api } from "../api";
import {
  Banner,
  BlockStack,
  Box,
  Button,
  Card,
  Checkbox,
  InlineStack,
  Layout,
  Page,
  Select,
  Text,
  TextField,
} from "@shopify/polaris";
import { FullPageSpinner } from "../components/FullPageSpinner";
import { SettingSwitch } from "../components/SettingSwitch";

const DELAY_OPTIONS = [
  { label: "Immediately", value: "0" },
  { label: "After 15 minutes", value: "15" },
  { label: "After 30 minutes", value: "30" },
  { label: "After 1 hour", value: "60" },
  { label: "After 2 hours", value: "120" },
  { label: "After 6 hours", value: "360" },
];

const HOUR_OPTIONS = Array.from({ length: 24 }, (_, h) => {
  const twelve = h % 12 === 0 ? 12 : h % 12;
  const suffix = h < 12 ? "AM" : "PM";
  return { label: `${twelve}:00 ${suffix}`, value: String(h) };
});

const SETTINGS_SELECT = {
  id: true,
  abandonedEnabled: true,
  abandonedDelayMinutes: true,
  requireMarketingConsent: true,
  minimumCartValue: true,
  quietHoursEnabled: true,
  quietHoursStart: true,
  quietHoursEnd: true,
  orderConfirmationEnabled: true,
  orderCouponCode: true,
  orderDiscountAmount: true,
  testPhone: true,
};

function toFormState(record) {
  return {
    abandonedEnabled: !!record.abandonedEnabled,
    abandonedDelayMinutes: String(record.abandonedDelayMinutes ?? 30),
    requireMarketingConsent: !!record.requireMarketingConsent,
    minimumCartValue: String(record.minimumCartValue ?? 0),
    quietHoursEnabled: !!record.quietHoursEnabled,
    quietHoursStart: String(record.quietHoursStart ?? 22),
    quietHoursEnd: String(record.quietHoursEnd ?? 9),
    orderConfirmationEnabled: !!record.orderConfirmationEnabled,
    orderCouponCode: record.orderCouponCode ?? "",
    orderDiscountAmount: record.orderDiscountAmount ?? "",
  };
}

export default function Settings() {
  const [{ data: settings, fetching, error }, refetchSettings] = useFindFirst(
    api.appSettings,
    { select: SETTINGS_SELECT }
  );
  const [{ data: shop }] = useFindFirst(api.shopifyShop, {
    select: { ianaTimezone: true, currency: true },
  });

  const [{ fetching: initializing }, initialize] = useGlobalAction(
    api.initializeAppSettings
  );
  const [{ fetching: saving, error: saveError }, updateSettings] = useAction(
    api.appSettings.update
  );
  const [{ fetching: sendingTest }, sendTest] = useGlobalAction(
    api.sendTestMessage
  );

  const [form, setForm] = useState(null);
  const [testPhone, setTestPhone] = useState("");
  const [testFlow, setTestFlow] = useState("abandoned");
  const [testResult, setTestResult] = useState(null);
  const [initError, setInitError] = useState(null);
  const initializedRef = useRef(false);

  // Shops installed before this feature have no settings record yet —
  // create it server-side once, then refetch. Gadget hooks resolve with
  // {error} rather than throwing, so surface failures explicitly.
  useEffect(() => {
    if (!fetching && !settings && !error && !initializedRef.current) {
      initializedRef.current = true;
      initialize().then((result) => {
        if (result.error) {
          setInitError(result.error);
        } else {
          refetchSettings();
        }
      });
    }
  }, [fetching, settings, error, initialize, refetchSettings]);

  // Seed form state whenever a fresh record arrives
  useEffect(() => {
    if (settings) {
      setForm(toFormState(settings));
      setTestPhone(settings.testPhone ?? "");
    }
  }, [settings]);

  const savedState = useMemo(
    () => (settings ? toFormState(settings) : null),
    [settings]
  );
  const dirty =
    form && savedState && JSON.stringify(form) !== JSON.stringify(savedState);

  const setField = (key) => (value) =>
    setForm((prev) => ({ ...prev, [key]: value }));

  const handleSave = async () => {
    const result = await updateSettings({
      id: settings.id,
      abandonedEnabled: form.abandonedEnabled,
      abandonedDelayMinutes: Number(form.abandonedDelayMinutes),
      requireMarketingConsent: form.requireMarketingConsent,
      minimumCartValue: Math.max(0, Number(form.minimumCartValue) || 0),
      quietHoursEnabled: form.quietHoursEnabled,
      quietHoursStart: Number(form.quietHoursStart),
      quietHoursEnd: Number(form.quietHoursEnd),
      orderConfirmationEnabled: form.orderConfirmationEnabled,
      orderCouponCode: form.orderCouponCode.trim(),
      orderDiscountAmount: form.orderDiscountAmount.trim(),
    });
    if (!result.error) {
      if (typeof shopify !== "undefined" && shopify?.toast) {
        shopify.toast.show("Settings saved");
      }
      refetchSettings();
    }
  };

  const handleSendTest = async () => {
    setTestResult(null);
    const { data, error: testError } = await sendTest({ phone: testPhone, flow: testFlow });
    if (testError) {
      setTestResult({ success: false, message: testError.message });
      return;
    }
    const result = data?.result ?? data;
    setTestResult(result);
    if (result?.success && typeof shopify !== "undefined" && shopify?.toast) {
      shopify.toast.show(result.message);
    }
    // Remember the phone for next time (best effort)
    if (settings?.id) {
      updateSettings({ id: settings.id, testPhone: testPhone.trim() });
    }
  };

  if (error || initError) {
    return (
      <Page title="Settings">
        <Banner tone="critical" title="Couldn't load settings">
          <p>{(error || initError).message}</p>
        </Banner>
      </Page>
    );
  }

  if (!form || fetching || initializing) {
    return <FullPageSpinner />;
  }

  const couponMissing =
    form.orderConfirmationEnabled && !form.orderCouponCode.trim();
  const overnightWindow =
    Number(form.quietHoursStart) > Number(form.quietHoursEnd);
  const currencyPrefix = shop?.currency === "INR" ? "₹" : shop?.currency || "";

  return (
    <Page
      title="Settings"
      subtitle="Control how and when WhatsApp messages are sent for this store"
      primaryAction={{
        content: "Save",
        disabled: !dirty || couponMissing,
        loading: saving,
        onAction: handleSave,
      }}
      secondaryActions={
        dirty
          ? [{ content: "Discard", onAction: () => setForm(toFormState(settings)) }]
          : []
      }
    >
      <BlockStack gap="400">
        {saveError && (
          <Banner tone="critical" title="Couldn't save settings">
            <p>{saveError.message}</p>
          </Banner>
        )}

        <Layout>
          <Layout.Section>
            <BlockStack gap="400">
              <Card>
                <BlockStack gap="400">
                  <Text variant="headingMd" as="h2">
                    Abandoned cart reminders
                  </Text>
                  <SettingSwitch
                    label="Send WhatsApp reminders for abandoned checkouts"
                    checked={form.abandonedEnabled}
                    onChange={setField("abandonedEnabled")}
                    helpText="Changes apply to new checkouts. Reminders already queued re-check settings before sending, so turning this off also cancels them."
                  />
                  <Box paddingInlineStart="600">
                    <BlockStack gap="400">
                      <Select
                        label="Send reminder"
                        options={DELAY_OPTIONS}
                        value={form.abandonedDelayMinutes}
                        onChange={setField("abandonedDelayMinutes")}
                        disabled={!form.abandonedEnabled}
                        helpText="How long after a checkout is abandoned before the reminder goes out. A short delay avoids messaging customers who were about to finish anyway."
                      />
                      <Checkbox
                        label="Only message customers who accepted marketing"
                        checked={form.requireMarketingConsent}
                        onChange={setField("requireMarketingConsent")}
                        disabled={!form.abandonedEnabled}
                        helpText="Recommended. Skips customers who didn't opt in to marketing at checkout — safer for WhatsApp policy and privacy compliance."
                      />
                      <TextField
                        label="Minimum cart value"
                        type="number"
                        min={0}
                        prefix={currencyPrefix}
                        value={form.minimumCartValue}
                        onChange={setField("minimumCartValue")}
                        disabled={!form.abandonedEnabled}
                        autoComplete="off"
                        helpText="Carts below this value won't receive a reminder. Set 0 to message every cart."
                      />
                    </BlockStack>
                  </Box>
                </BlockStack>
              </Card>

              <Card>
                <BlockStack gap="400">
                  <Text variant="headingMd" as="h2">
                    Order confirmations
                  </Text>
                  <SettingSwitch
                    label="Send WhatsApp order confirmations"
                    checked={form.orderConfirmationEnabled}
                    onChange={setField("orderConfirmationEnabled")}
                    helpText="Sent for new orders that weren't recovered from an abandoned-cart reminder (recovered customers already received a message)."
                  />
                  <Box paddingInlineStart="600">
                    <BlockStack gap="400">
                      <TextField
                        label="Coupon code"
                        value={form.orderCouponCode}
                        onChange={setField("orderCouponCode")}
                        disabled={!form.orderConfirmationEnabled}
                        autoComplete="off"
                        error={couponMissing ? "A coupon code is required while order confirmations are enabled" : undefined}
                        helpText="Included in the confirmation message as a thank-you offer for the next purchase."
                      />
                      <TextField
                        label="Discount amount"
                        type="number"
                        min={0}
                        prefix={currencyPrefix}
                        value={form.orderDiscountAmount}
                        onChange={setField("orderDiscountAmount")}
                        disabled={!form.orderConfirmationEnabled}
                        autoComplete="off"
                        helpText="The value of the coupon shown in the message."
                      />
                    </BlockStack>
                  </Box>
                </BlockStack>
              </Card>
            </BlockStack>
          </Layout.Section>

          <Layout.Section variant="oneThird">
            <BlockStack gap="400">
              <Card>
                <BlockStack gap="400">
                  <Text variant="headingMd" as="h2">
                    Quiet hours
                  </Text>
                  <SettingSwitch
                    label="Pause reminders during quiet hours"
                    checked={form.quietHoursEnabled}
                    onChange={setField("quietHoursEnabled")}
                    disabled={!form.abandonedEnabled}
                    helpText={`Reminders that would land in this window are held and sent when it ends. Store timezone: ${shop?.ianaTimezone || "UTC"}.`}
                  />
                  <InlineStack gap="400">
                    <Box minWidth="45%">
                      <Select
                        label="From"
                        options={HOUR_OPTIONS}
                        value={form.quietHoursStart}
                        onChange={setField("quietHoursStart")}
                        disabled={!form.abandonedEnabled || !form.quietHoursEnabled}
                      />
                    </Box>
                    <Box minWidth="45%">
                      <Select
                        label="Until"
                        options={HOUR_OPTIONS}
                        value={form.quietHoursEnd}
                        onChange={setField("quietHoursEnd")}
                        disabled={!form.abandonedEnabled || !form.quietHoursEnabled}
                      />
                    </Box>
                  </InlineStack>
                  {form.quietHoursEnabled && overnightWindow && (
                    <Text variant="bodySm" tone="subdued" as="p">
                      Overnight window: messages pause at{" "}
                      {HOUR_OPTIONS[Number(form.quietHoursStart)].label} and resume at{" "}
                      {HOUR_OPTIONS[Number(form.quietHoursEnd)].label} the next day.
                    </Text>
                  )}
                  {form.quietHoursEnabled &&
                    form.quietHoursStart === form.quietHoursEnd && (
                      <Text variant="bodySm" tone="caution" as="p">
                        Start and end are the same hour — quiet hours will have no effect.
                      </Text>
                    )}
                </BlockStack>
              </Card>

              <Card>
              <BlockStack gap="400">
                <Text variant="headingMd" as="h2">
                  Send a test message
                </Text>
                <Text variant="bodyMd" tone="subdued" as="p">
                  Sends a sample WhatsApp message so you can verify your
                  messaging pipeline end to end.
                </Text>
                <Select
                  label="Template"
                  options={[
                    { label: "Abandoned cart reminder", value: "abandoned" },
                    { label: "Order confirmation", value: "order" },
                  ]}
                  value={testFlow}
                  onChange={setTestFlow}
                  helpText={
                    testFlow === "order"
                      ? "Uses your saved coupon code and discount amount."
                      : "Uses a sample product and recovery link."
                  }
                />
                <TextField
                  label="Phone number"
                  value={testPhone}
                  onChange={setTestPhone}
                  autoComplete="off"
                  placeholder="+919876543210"
                  helpText="Include the country code."
                />
                <InlineStack>
                  <Button
                    onClick={handleSendTest}
                    loading={sendingTest}
                    disabled={!testPhone.trim() || dirty}
                  >
                    Send test
                  </Button>
                </InlineStack>
                {dirty && (
                  <Text variant="bodySm" tone="subdued" as="p">
                    Save your settings before sending a test.
                  </Text>
                )}
                {testResult && !testResult.success && (
                  <Banner tone="critical" title="Test failed">
                    <p>{testResult.message}</p>
                  </Banner>
                )}
                {testResult?.success && (
                  <Banner tone="success" title="Test sent">
                    <p>{testResult.message}</p>
                  </Banner>
                )}
              </BlockStack>
              </Card>
            </BlockStack>
          </Layout.Section>
        </Layout>
      </BlockStack>
    </Page>
  );
}
