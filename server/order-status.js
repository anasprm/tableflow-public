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

const dineInOrder = ['new', 'preparing', 'ready', 'served', 'cancelled', 'stale_closed'];
const deliveryOrder = ['pending', 'preparing', 'ready', 'out_for_delivery', 'delivered', 'cancelled', 'stale_closed'];
const pickupOrder = ['new', 'preparing', 'ready', 'picked_up', 'cancelled', 'stale_closed'];

export function isValidStatusTransition(channel, fromStatus, toStatus) {
  if (!fromStatus || !toStatus || fromStatus === toStatus) return true;
  if (toStatus === 'cancelled' || toStatus === 'stale_closed') return true;
  if (channel === 'dine_in') {
    return dineInOrder.includes(toStatus) && dineInOrder.indexOf(toStatus) === dineInOrder.indexOf(fromStatus) + 1;
  }
  if (dineInOrder.includes(fromStatus) && dineInOrder.includes(toStatus)) {
    return dineInOrder.indexOf(toStatus) === dineInOrder.indexOf(fromStatus) + 1;
  }
  const fromIndex = deliveryOrder.indexOf(fromStatus);
  const toIndex = deliveryOrder.indexOf(toStatus);
  return fromIndex >= 0 && toIndex >= 0 && toIndex === fromIndex + 1;
}
