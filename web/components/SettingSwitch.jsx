import { BlockStack, InlineStack, Text } from "@shopify/polaris";

/**
 * Shopify-admin-style toggle switch. Polaris 13 has no Switch component
 * (SettingToggle is deprecated), so this is a small accessible custom one:
 * label + helpText on the left, switch on the right.
 */
export function SettingSwitch({ label, helpText, checked, onChange, disabled }) {
  return (
    <InlineStack gap="400" wrap={false} blockAlign="start" align="space-between">
      <BlockStack gap="050">
        <Text variant="bodyMd" as="p">
          {label}
        </Text>
        {helpText && (
          <Text variant="bodySm" tone="subdued" as="p">
            {helpText}
          </Text>
        )}
      </BlockStack>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        style={{
          flexShrink: 0,
          width: "36px",
          height: "20px",
          padding: "2px",
          border: "none",
          borderRadius: "10px",
          cursor: disabled ? "default" : "pointer",
          background: checked ? "#1a1a1a" : "#e3e3e3",
          opacity: disabled ? 0.45 : 1,
          transition: "background 150ms ease",
          display: "inline-flex",
          alignItems: "center",
        }}
      >
        <span
          style={{
            width: "16px",
            height: "16px",
            borderRadius: "50%",
            background: "#ffffff",
            boxShadow: "0 1px 2px rgba(0,0,0,0.25)",
            transform: checked ? "translateX(16px)" : "translateX(0)",
            transition: "transform 150ms ease",
          }}
        />
      </button>
    </InlineStack>
  );
}
