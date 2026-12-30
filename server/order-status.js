export function deliveryStatusForKitchen(channel, kitchenStatus) {
  if (channel === 'dine_in') return null;
  if (kitchenStatus === 'new') return 'pending';
  if (kitchenStatus === 'preparing') return 'preparing';
  if (kitchenStatus === 'ready') return 'ready';
  if (kitchenStatus === 'served') return channel === 'pickup' ? 'delivered' : 'out_for_delivery';
  if (kitchenStatus === 'cancelled') return 'cancelled';
  return undefined;
}

export function kitchenStatusForDelivery(channel, deliveryStatus) {
  if (channel === 'dine_in') return undefined;
  if (deliveryStatus === 'pending') return 'new';
  if (deliveryStatus === 'preparing') return 'preparing';
  if (deliveryStatus === 'ready') return 'ready';
  if (deliveryStatus === 'out_for_delivery' || deliveryStatus === 'delivered') return 'served';
  if (deliveryStatus === 'cancelled') return 'cancelled';
  return undefined;
}
