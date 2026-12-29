export const PLAN_FEATURES = {
  starter: ['overview', 'menu', 'qr', 'tables', 'billing', 'settings'],
  growth: ['overview', 'menu', 'qr', 'tables', 'billing', 'settings', 'table_qr', 'table_orders', 'table_alerts', 'kitchen', 'staff'],
  pro: [
    'overview', 'menu', 'qr', 'tables', 'billing', 'settings',
    'table_qr', 'table_orders', 'table_alerts', 'kitchen', 'staff',
    'revenue', 'delivery', 'customers', 'promos', 'inventory',
  ],
};

export const PLAN_PRICING_ANNUAL = {
  starter: { price: 9990, monthlyEquivalent: 833, regularAnnual: 11988, savings: 1998, billingCycle: 'annual' },
  growth: { price: 24990, monthlyEquivalent: 2083, regularAnnual: 29988, savings: 4998, billingCycle: 'annual' },
  pro: { price: 39990, monthlyEquivalent: 3333, regularAnnual: 47988, savings: 7998, billingCycle: 'annual' },
};

export function hasPlanFeature(planId, feature) {
  const list = PLAN_FEATURES[planId] || PLAN_FEATURES.starter;
  return list.includes(feature);
}
