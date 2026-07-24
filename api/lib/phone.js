// Phone resolution helpers. Third-party checkouts (e.g. Breeze) often leave
// the top-level `phone` empty and stash the number in the shipping/billing
// address JSON or in note attributes, so every consumer walks the full chain
// of possible locations instead of trusting a single field.

// Default country calling code applied when a number arrives without one.
// The store currently targets India; make this configurable per shop if the
// app expands to other markets.
const DEFAULT_COUNTRY_CODE = "91";

const isNonEmpty = (v) => typeof v === "string" && v.trim().length > 0;

export function firstPhone(...candidates) {
  for (const c of candidates) {
    if (isNonEmpty(c)) return c.trim();
  }
  return null;
}

/**
 * Normalize to E.164-ish `+<country><number>`. Numbers that already carry a
 * country code (with "+", or Indian numbers prefixed 91/0) are cleaned up;
 * bare 10-digit numbers get the default country code.
 */
export function normalizePhone(raw) {
  if (!isNonEmpty(raw)) return null;
  const trimmed = raw.trim();
  const digits = trimmed.replace(/[^\d]/g, "");
  if (!digits) return null;

  if (trimmed.startsWith("+")) return `+${digits}`;
  if (digits.length === 10) return `+${DEFAULT_COUNTRY_CODE}${digits}`;
  if (digits.length === 11 && digits.startsWith("0")) {
    return `+${DEFAULT_COUNTRY_CODE}${digits.slice(1)}`;
  }
  if (digits.length === 12 && digits.startsWith(DEFAULT_COUNTRY_CODE)) {
    return `+${digits}`;
  }
  // Anything else already includes some country code — just prefix "+"
  return `+${digits}`;
}

export function phoneFromNoteAttributes(noteAttributes) {
  const attr = (noteAttributes || []).find(
    (a) => a && /phone|mobile|whatsapp|contact[_ -]?(no|number)/i.test(a.name || "")
  );
  return attr?.value || null;
}

// Breeze-style checkouts may carry the buyer's name only in note attributes,
// mirroring how they stash the phone there.
export function nameFromNoteAttributes(noteAttributes) {
  const attrs = (noteAttributes || []).filter((a) => a && isNonEmpty(a.value));
  const byKey = (re) => attrs.find((a) => re.test(a.name || ""))?.value.trim() || null;

  const full = byKey(/^(customer[_ -]?)?(full[_ -]?)?name$/i);
  if (full) return full;

  const first = byKey(/first[_ -]?name/i);
  const last = byKey(/last[_ -]?name/i);
  return [first, last].filter(Boolean).join(" ").trim() || null;
}

/**
 * Resolve a phone number for a shopifyOrder record from every place Shopify
 * (or a third-party checkout) might have put it: the order itself, the
 * embedded shipping/billing address JSON (camelCase or snake_case keys),
 * embedded customer JSON if present, and note attributes.
 */
export function resolveOrderPhone(order) {
  const ship = order.shippingAddress ?? {};
  const bill = order.billingAddress ?? {};
  const customer = order.customer ?? {};
  return normalizePhone(
    firstPhone(
      order.phone,
      ship.phone,
      ship.phone_number,
      bill.phone,
      bill.phone_number,
      customer.phone,
      customer.defaultAddress?.phone,
      customer.default_address?.phone,
      phoneFromNoteAttributes(order.noteAttributes)
    )
  );
}
