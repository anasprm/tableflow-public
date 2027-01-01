export const BILLING_CYCLES = ['monthly', 'annual'];

export const PLANS = [
  {
    id: 'starter',
    name: 'Starter',
    price: 3990,
    priceLabel: '₹3,990',
    monthlyPrice: 399,
    monthlyPriceLabel: '₹399',
    billingPeriod: 'year',
    monthlyEquivalent: '₹333/mo',
    annualSavings: 'Save ₹798/yr',
    shortDesc: 'Affordable daily billing, digital menu and payment QR.',
    features: ['overview', 'menu', 'qr', 'tables', 'billing', 'settings'],
    highlights: [
      'Offline SQLite database + automatic backups',
      'View-only digital QR menu & general menu QR',
      'Counter & table billing, invoices & receipts',
      'UPI & pay-link Payment QR with split bills',
      'Basic menu management, dishes, prices & taxes',
    ],
    excludes: ['No table QR ordering', 'No kitchen display or waiter alerts', 'No delivery, CRM or P&L'],
  },
  {
    id: 'growth',
    name: 'Table Orders',
    price: 7990,
    priceLabel: '₹7,990',
    monthlyPrice: 799,
    monthlyPriceLabel: '₹799',
    billingPeriod: 'year',
    monthlyEquivalent: '₹666/mo',
    annualSavings: 'Save ₹1,598/yr',
    shortDesc: 'Table QR ordering, kitchen display and staff roles.',
    features: [
      'overview', 'menu', 'qr', 'table_qr', 'tables', 'billing',
      'table_orders', 'table_alerts', 'kitchen', 'staff', 'settings',
    ],
    recommended: true,
    highlights: [
      'Everything in Starter',
      'Per-table QR codes & printable tent cards',
      'Customer table-based QR ordering',
      'Call Waiter & Request Bill live alerts',
      'Kitchen Display System + multi-staff roles',
    ],
    excludes: ['No online delivery storefront', 'No revenue P&L, CRM or promos'],
  },
  {
    id: 'pro',
    name: 'Full Suite',
    price: 12990,
    priceLabel: '₹12,990',
    monthlyPrice: 1299,
    monthlyPriceLabel: '₹1,299',
    billingPeriod: 'year',
    monthlyEquivalent: '₹1,083/mo',
    annualSavings: 'Save ₹2,598/yr',
    shortDesc: 'Complete dine-in, delivery, CRM, inventory and P&L.',
    features: [
      'overview', 'menu', 'qr', 'table_qr', 'tables', 'billing',
      'table_orders', 'table_alerts', 'kitchen', 'staff',
      'revenue', 'delivery', 'customers', 'promos', 'inventory', 'settings',
    ],
    highlights: [
      'Everything in Table Orders',
      'Monthly Revenue, Expenses & P&L + CSV export',
      'Online Delivery & Pickup storefront + dispatch',
      'Customer CRM & promo/discount code engine',
      'Low-stock inventory & cost/margin tracking',
    ],
    excludes: [],
  },
  {
    id: 'enterprise',
    name: 'Enterprise',
    price: 21990,
    priceLabel: '₹21,990',
    monthlyPrice: 2199,
    monthlyPriceLabel: '₹2,199',
    billingPeriod: 'year',
    monthlyEquivalent: '₹1,833/mo',
    annualSavings: 'Save ₹4,398/yr',
    shortDesc: 'Full Suite plus CCTV and priority support.',
    features: [
      'overview', 'menu', 'qr', 'table_qr', 'tables', 'billing',
      'table_orders', 'table_alerts', 'kitchen', 'staff',
      'revenue', 'delivery', 'customers', 'promos', 'inventory', 'settings', 'cctv',
    ],
    highlights: [
      'Everything in Full Suite',
      'CCTV overview, live HLS and NVR timeline',
      'Priority support queue',
      'Full software feature set',
    ],
    excludes: [],
  },
];

export function resolveSignupSelection(planId, billingCycle = 'annual') {
  const selectedPlan = PLANS.find((plan) => plan.id === planId) || PLANS[0];
  return {
    selectedPlan,
    billingCycle: BILLING_CYCLES.includes(billingCycle) ? billingCycle : 'annual',
    workspacePlan: selectedPlan.id,
    requiresLicence: true,
  };
}

export function getPlanPrice(plan, billingCycle = 'annual') {
  return billingCycle === 'monthly'
    ? { label: plan.monthlyPriceLabel, period: 'month' }
    : { label: plan.priceLabel, period: 'year' };
}

export function isSubscriptionExpired(restaurant, now = new Date()) {
  const expiryValue = String(restaurant?.licence_expires_at || '');
  if (!restaurant) return false;
  if (restaurant.billing_cycle === 'trial' && expiryValue.includes('T')) {
    const expiryTime = Date.parse(expiryValue);
    return !Number.isFinite(expiryTime) ||
      new Date(expiryTime).toISOString() !== expiryValue ||
      expiryTime <= now.getTime();
  }
  const expiresAt = expiryValue.slice(0, 10);
  const expiryTime = Date.parse(`${expiresAt}T00:00:00.000Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(expiresAt) ||
    !Number.isFinite(expiryTime) ||
    new Date(expiryTime).toISOString().slice(0, 10) !== expiresAt
  ) {
    return true;
  }
  return expiresAt < now.toISOString().slice(0, 10);
}

export const COMPARISON_ROWS = [
  { label: 'Offline SQLite storage & daily backups', starter: true, growth: true, pro: true, enterprise: true },
  { label: 'Online QR menu sync (public URL)', starter: true, growth: true, pro: true, enterprise: true },
  { label: 'View-only QR digital menu & general QR', starter: true, growth: true, pro: true, enterprise: true },
  { label: 'Counter billing, invoices & receipts', starter: true, growth: true, pro: true, enterprise: true },
  { label: 'UPI & pay-link Payment QR (split bills)', starter: true, growth: true, pro: true, enterprise: true },
  { label: 'Per-table QR codes & tent cards', starter: false, growth: true, pro: true, enterprise: true },
  { label: 'Customer table-based QR ordering', starter: false, growth: true, pro: true, enterprise: true },
  { label: 'Call Waiter & Request Bill live alerts', starter: false, growth: true, pro: true, enterprise: true },
  { label: 'Kitchen Display System (KDS) + SLA timers', starter: false, growth: true, pro: true, enterprise: true },
  { label: 'Staff accounts with PIN-protected roles', starter: false, growth: true, pro: true, enterprise: true },
  { label: 'Monthly Revenue, Expenses & P&L + CSV', starter: false, growth: false, pro: true, enterprise: true },
  { label: 'Online Delivery & Pickup storefront', starter: false, growth: false, pro: true, enterprise: true },
  { label: 'Delivery & pickup dispatch board', starter: false, growth: false, pro: true, enterprise: true },
  { label: 'Customer CRM & promo codes', starter: false, growth: false, pro: true, enterprise: true },
  { label: 'Low-stock inventory & dish margins', starter: false, growth: false, pro: true, enterprise: true },
  { label: 'CCTV overview & NVR timeline', starter: false, growth: false, pro: false, enterprise: true },
  { label: 'Priority support queue', starter: false, growth: false, pro: false, enterprise: true },
];

export const FEATURE_MIN_PLAN = {
  overview: 'starter',
  menu: 'starter',
  qr: 'starter',
  tables: 'starter',
  billing: 'starter',
  settings: 'starter',
  table_qr: 'growth',
  table_orders: 'growth',
  table_alerts: 'growth',
  kitchen: 'growth',
  staff: 'growth',
  revenue: 'pro',
  delivery: 'pro',
  customers: 'pro',
  promos: 'pro',
  inventory: 'pro',
  cctv: 'enterprise',
};

export function getPlan(planId) {
  return PLANS.find((p) => p.id === planId) || PLANS[0];
}

export function planHasFeature(planId, featureKey) {
  const plan = getPlan(planId);
  return plan.features.includes(featureKey);
}

export function getRequiredPlan(featureKey) {
  const id = FEATURE_MIN_PLAN[featureKey] || 'pro';
  return getPlan(id);
}
