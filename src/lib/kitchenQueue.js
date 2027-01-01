export function preserveKitchenCardPositions(currentOrders, refreshedOrders) {
  const currentPositions = new Map(currentOrders.map((order, index) => [order.id, index]));
  return [...refreshedOrders].sort((a, b) => {
    const aPosition = currentPositions.get(a.id);
    const bPosition = currentPositions.get(b.id);
    if (aPosition === undefined && bPosition === undefined) return 0;
    if (aPosition === undefined) return -1;
    if (bPosition === undefined) return 1;
    return aPosition - bPosition;
  });
}
