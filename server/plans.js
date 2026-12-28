export const PLAN_FEATURES = {
  starter: ['overview', 'menu', 'qr', 'tables', 'billing', 'settings'],
  growth: ['overview', 'menu', 'qr', 'tables', 'billing', 'settings', 'table_qr', 'table_orders', 'table_alerts', 'kitchen', 'staff'],
  pro: [
    'overview', 'menu', 'qr', 'tables', 'billing', 'settings',
    'table_qr', 'table_orders', 'table_alerts', 'kitchen', 'staff',
    'revenue', 'delivery', 'customers', 'promos', 'inventory',
  ],
};

export function hasPlanFeature(planId, feature) {
  const list = PLAN_FEATURES[planId] || PLAN_FEATURES.starter;
  return list.includes(feature);
}
