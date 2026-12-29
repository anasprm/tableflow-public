export const COMMON_WEAK_PINS = new Set([
  '0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999',
  '1234', '4321', '1212', '2580', '0852', '1000', '2000', '123456', '654321', '000000', '111111',
]);

export function normalizeIndianMobile(raw) {
  const s = String(raw || '').trim();
  const digitsOnly = s.replace(/[\s\-()]/g, '');
  const m = /^(?:\+?91)?([6-9]\d{9})$/.exec(digitsOnly);
  if (!m) return null;
  return `+91${m[1]}`;
}

export function validateContactDetails({ channel, customerName, customerPhone, customerAddress }) {
  const name = String(customerName || '').trim();
  const phoneRaw = String(customerPhone || '').trim();
  const address = String(customerAddress || '').trim();
  const errors = {};

  if (channel === 'delivery' || channel === 'pickup') {
    if (name.length < 2) {
      errors.customerName = 'Please enter a valid name (at least 2 characters).';
    }
    const normalizedPhone = normalizeIndianMobile(phoneRaw);
    if (!normalizedPhone) {
      errors.customerPhone = 'Enter a valid 10-digit Indian mobile number (optional +91).';
    }
    if (channel === 'delivery' && address.length < 8) {
      errors.customerAddress = 'Enter a complete delivery address (at least 8 characters).';
    }
    return {
      ok: Object.keys(errors).length === 0,
      errors,
      cleaned: {
        customerName: name,
        customerPhone: normalizedPhone || phoneRaw,
        customerAddress: address,
      },
    };
  }

  return {
    ok: true,
    errors: {},
    cleaned: {
      customerName: name,
      customerPhone: phoneRaw ? normalizeIndianMobile(phoneRaw) || '' : '',
      customerAddress: address,
    },
  };
}

export function validatePinStrength(rawPin) {
  const pin = String(rawPin || '').trim();
  if (!/^\d{4,6}$/.test(pin)) {
    return { ok: false, error: 'PIN must be 4 to 6 digits.' };
  }
  if (COMMON_WEAK_PINS.has(pin) || /^(\d)\1+$/.test(pin)) {
    return { ok: false, error: 'Choose a stronger PIN. Avoid repeating or common sequences like 1234 or 1111.' };
  }
  return { ok: true, pin };
}

export function isValidGstin(gstin) {
  const clean = String(gstin || '').trim().toUpperCase();
  return /^\d{2}[A-Z]{5}\d{4}[A-Z]{1}[A-Z\d]{1}Z[A-Z\d]{1}$/.test(clean);
}
