export const PLAN_FEATURES = {
  starter: ['overview', 'menu', 'qr', 'tables', 'billing', 'settings'],
  growth: ['overview', 'menu', 'qr', 'tables', 'billing', 'settings', 'table_qr', 'table_orders', 'table_alerts', 'kitchen', 'staff'],
  pro: [
    'overview', 'menu', 'qr', 'tables', 'billing', 'settings',
    'table_qr', 'table_orders', 'table_alerts', 'kitchen', 'staff',
    'revenue', 'delivery', 'customers', 'promos', 'inventory',
  ],
  enterprise: [
    'overview', 'menu', 'qr', 'tables', 'billing', 'settings',
    'table_qr', 'table_orders', 'table_alerts', 'kitchen', 'staff',
    'revenue', 'delivery', 'customers', 'promos', 'inventory', 'cctv',
  ],
};

export const PLAN_PRICING_ANNUAL = {
  starter: { price: 3990, monthlyEquivalent: 333, regularAnnual: 4788, savings: 798, billingCycle: 'annual' },
  growth: { price: 7990, monthlyEquivalent: 666, regularAnnual: 9588, savings: 1598, billingCycle: 'annual' },
  pro: { price: 12990, monthlyEquivalent: 1083, regularAnnual: 15588, savings: 2598, billingCycle: 'annual' },
  enterprise: { price: 21990, monthlyEquivalent: 1833, regularAnnual: 26388, savings: 4398, billingCycle: 'annual' },
};

export function hasPlanFeature(planId, feature) {
  const list = PLAN_FEATURES[planId] || PLAN_FEATURES.starter;
  return list.includes(feature);
}
