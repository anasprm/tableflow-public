export const BILLING_CYCLE = 'annual';

export const PLANS = [
  {
    id: 'starter',
    name: 'Menu & Billing',
    price: 9990,
    priceLabel: '₹9,990',
    billingPeriod: 'year',
    monthlyEquivalent: '₹833/mo',
    annualSavings: 'Save ₹1,998/yr',
    shortDesc: 'Offline POS billing, digital QR menu, and UPI payment QR.',
    features: ['overview', 'menu', 'qr', 'tables', 'billing', 'settings'],
    highlights: [
      'Offline SQLite database + automatic backups',
      'View-only digital QR menu & general menu QR',
      'Counter & table billing, invoices & receipts',
      'UPI & pay-link Payment QR (with split bills)',
      'Basic menu management (dishes, prices & taxes)',
    ],
    excludes: [
      'No customer table-based QR ordering',
      'No kitchen display or waiter alerts',
      'No delivery storefront, CRM or P&L analytics',
    ],
  },
  {
    id: 'growth',
    name: 'Table Orders',
    price: 24990,
    priceLabel: '₹24,990',
    billingPeriod: 'year',
    monthlyEquivalent: '₹2,083/mo',
    annualSavings: 'Save ₹4,998/yr',
    shortDesc: 'Adds table QR ordering, kitchen display, and multi-staff roles.',
    features: [
      'overview', 'menu', 'qr', 'table_qr', 'tables', 'billing',
      'table_orders', 'table_alerts', 'kitchen', 'staff', 'settings',
    ],
    recommended: true,
    highlights: [
      'Everything in Menu & Billing',
      'Per-table QR codes & printable tent cards',
      'Customer table-based QR ordering (auto-billed)',
      'Call Waiter & Request Bill live alerts',
      'Kitchen Display System (KDS) & multi-staff roles',
    ],
    excludes: [
      'No online delivery storefront or dispatch',
      'No revenue P&L, customer CRM or promos',
    ],
  },
  {
    id: 'pro',
    name: 'Full Suite',
    price: 39990,
    priceLabel: '₹39,990',
    billingPeriod: 'year',
    monthlyEquivalent: '₹3,333/mo',
    annualSavings: 'Save ₹7,998/yr',
    shortDesc: 'Complete offline + online QR suite with delivery, CRM, and P&L.',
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
];

export function resolveSignupSelection(planId) {
  const selectedPlan = PLANS.find((plan) => plan.id === planId) || PLANS[0];
  return {
    selectedPlan,
    workspacePlan: 'starter',
    requiresLicence: selectedPlan.id !== 'starter',
  };
}

export const COMPARISON_ROWS = [
  { label: 'Annual licence (2 months free vs monthly)', starter: true, growth: true, pro: true },
  { label: 'Offline SQLite storage & daily backups', starter: true, growth: true, pro: true },
  { label: 'Online QR menu sync (public URL)', starter: true, growth: true, pro: true },
  { label: 'View-only QR digital menu & general QR', starter: true, growth: true, pro: true },
  { label: 'Counter billing, invoices & receipts', starter: true, growth: true, pro: true },
  { label: 'UPI & pay-link Payment QR (split bills)', starter: true, growth: true, pro: true },
  { label: 'Per-table QR codes & tent cards', starter: false, growth: true, pro: true },
  { label: 'Customer table-based QR ordering', starter: false, growth: true, pro: true },
  { label: 'Call Waiter & Request Bill live alerts', starter: false, growth: true, pro: true },
  { label: 'Kitchen Display System (KDS) + SLA timers', starter: false, growth: true, pro: true },
  { label: 'Staff accounts with PIN-protected roles', starter: false, growth: true, pro: true },
  { label: 'Monthly Revenue, Expenses & P&L + CSV', starter: false, growth: false, pro: true },
  { label: 'Online Delivery & Pickup storefront', starter: false, growth: false, pro: true },
  { label: 'Delivery & pickup dispatch board', starter: false, growth: false, pro: true },
  { label: 'Customer CRM & promo codes', starter: false, growth: false, pro: true },
  { label: 'Low-stock inventory & dish margins', starter: false, growth: false, pro: true },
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
