// Lightweight Server-Sent Events (SSE) hub scoped per restaurant_id
const channels = new Map(); // restaurantId -> Set<res>

export function addSseClient(restaurantId, res) {
  const key = String(restaurantId);
  if (!channels.has(key)) channels.set(key, new Set());
  channels.get(key).add(res);

  res.on('close', () => {
    const set = channels.get(key);
    if (set) {
      set.delete(res);
      if (set.size === 0) channels.delete(key);
    }
  });
}

export function emitToRestaurant(restaurantId, event, data = {}) {
  const key = String(restaurantId);
  const set = channels.get(key);
  if (!set || set.size === 0) return;

  const payload = `event: ${event}\ndata: ${JSON.stringify({ ...data, _ts: Date.now() })}\n\n`;
  for (const res of set) {
    try {
      res.write(payload);
    } catch {
      set.delete(res);
    }
  }
}
