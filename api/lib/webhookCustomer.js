// Breeze checkouts arrive with an empty shipping_address and no synced address
// child records, so the webhook's embedded customer object is often the only
// source of the buyer's identity — Gadget's checkout model doesn't store it,
// so it must be captured from the raw webhook payload while the trigger is
// in scope (shopify_sync and api triggers carry no payload; this is a no-op
// for them and existing values are never overwritten).
export function applyWebhookCustomer(record, trigger) {
  const customer = trigger?.payload?.customer;
  if (!customer) return;

  if (!record.customerName) {
    const name = [customer.first_name, customer.last_name]
      .filter(Boolean)
      .join(" ")
      .trim();
    if (name) record.customerName = name;
  }
  if (!record.customerPhone && customer.phone) {
    record.customerPhone = customer.phone;
  }
  // Customer-level marketing consent — distinct from the checkout-level
  // buyer_accepts_marketing snapshot, which Breeze never populates. Tracks
  // the current value so a later revocation is reflected too. Newer Shopify
  // API versions replace the flat flag with email_marketing_consent.state.
  if (typeof customer.accepts_marketing === "boolean") {
    record.customerAcceptsMarketing = customer.accepts_marketing;
  } else if (typeof customer.email_marketing_consent?.state === "string") {
    record.customerAcceptsMarketing = customer.email_marketing_consent.state === "subscribed";
  }
}
