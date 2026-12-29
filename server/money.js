/**
 * Exact integer-paise money utilities (1 INR = 100 paise).
 * Eliminates IEEE-754 floating-point drift across billing, discounts, GST, round-off, and payments.
 */

export function toPaise(rupees) {
  const n = Number(rupees || 0);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100);
}

export function fromPaise(paise) {
  const p = Math.round(Number(paise || 0));
  return p / 100;
}

/**
 * Computes integer-paise percentage of a base paise amount using standard half-up rounding.
 */
export function percentOfPaise(basePaise, percent) {
  const base = Math.max(0, Math.round(Number(basePaise || 0)));
  const rate = Number(percent || 0);
  if (!Number.isFinite(rate) || rate <= 0) return 0;
  // Convert rate with 4 decimal precision (basis points / 100) to avoid float error
  const rateScaled = Math.round(rate * 100); // e.g. 5% -> 500, 2.5% -> 250
  return Math.round((base * rateScaled) / 10000);
}

/**
 * Rounds paise total to the nearest whole rupee (multiple of 100 paise) and returns both total and round-off diff.
 */
export function roundToRupeePaise(rawTotalPaise) {
  const raw = Math.round(Number(rawTotalPaise || 0));
  const rounded = Math.round(raw / 100) * 100;
  return {
    totalPaise: rounded,
    roundOffPaise: rounded - raw,
  };
}

/**
 * Computes a complete bill breakdown using pure integer paise math.
 * GST is ALWAYS calculated on taxable value (subtotal - discount), NEVER on service charge.
 */
export function computeBillPaise({
  items = [],
  discountType = 'flat',
  discountValue = 0,
  taxRate = 0,
  applyServiceCharge = false,
  serviceChargeRate = 0,
  channel = 'dine_in',
  deliveryFeePaise = 0,
  tipPaise = 0,
  roundOffEnabled = true,
  paidPaise = 0,
}) {
  let subtotalPaise = 0;
  for (const item of items) {
    let modPaise = 0;
    for (const m of item.modifiers || []) {
      modPaise += toPaise(m.price || 0);
    }
    const unitPaise = Number.isInteger(item.unit_price_paise) ? item.unit_price_paise : toPaise(item.unit_price || 0);
    const qty = Math.max(0, Number(item.quantity || 0));
    subtotalPaise += (unitPaise + modPaise) * qty;
  }

  let discountPaise = 0;
  if (discountType === 'percent' && Number(discountValue) > 0) {
    discountPaise = percentOfPaise(subtotalPaise, Math.min(100, Number(discountValue)));
  } else if (Number(discountValue) > 0) {
    discountPaise = Math.min(subtotalPaise, toPaise(discountValue));
  }

  const taxablePaise = Math.max(0, subtotalPaise - discountPaise);
  const taxPaise = percentOfPaise(taxablePaise, taxRate);

  const scPaise =
    channel === 'dine_in' && applyServiceCharge && Number(serviceChargeRate || 0) > 0
      ? percentOfPaise(taxablePaise, serviceChargeRate)
      : 0;

  const delPaise = channel === 'delivery' ? Math.max(0, Math.round(Number(deliveryFeePaise || 0))) : 0;
  const safeTipPaise = Math.max(0, Math.round(Number(tipPaise || 0)));

  const rawTotalPaise = taxablePaise + taxPaise + scPaise + delPaise + safeTipPaise;
  const { totalPaise, roundOffPaise } = roundOffEnabled
    ? roundToRupeePaise(rawTotalPaise)
    : { totalPaise: rawTotalPaise, roundOffPaise: 0 };

  const safePaidPaise = Math.max(0, Math.round(Number(paidPaise || 0)));
  const balanceDuePaise = Math.max(0, totalPaise - safePaidPaise);

  return {
    subtotalPaise,
    discountPaise,
    taxablePaise,
    taxPaise,
    serviceChargePaise: scPaise,
    deliveryFeePaise: delPaise,
    tipPaise: safeTipPaise,
    roundOffPaise,
    totalPaise,
    paidPaise: safePaidPaise,
    balanceDuePaise,
  };
}
