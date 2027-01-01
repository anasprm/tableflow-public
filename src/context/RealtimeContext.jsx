import React, { createContext, useContext, useEffect, useState, useRef, useCallback } from 'react';
import { getToken } from '../lib/api.js';
import { useAuth } from './AuthContext.jsx';
import { playKitchenChime } from '../lib/sound.js';

const RealtimeContext = createContext({
  connected: false,
  soundEnabled: true,
  setSoundEnabled: () => {},
  lastEvent: null,
  toasts: [],
  dismissToast: () => {},
  subscribe: () => () => {},
});

export function RealtimeProvider({ children }) {
  const { user } = useAuth();
  const [connected, setConnected] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [lastEvent, setLastEvent] = useState(null);
  const [toasts, setToasts] = useState([]);
  const listenersRef = useRef(new Set());
  const soundRef = useRef(soundEnabled);
  soundRef.current = soundEnabled;

  const pushToast = useCallback((toast) => {
    const id = `${Date.now()}-${Math.random()}`;
    setToasts((prev) => [{ id, ...toast }, ...prev].slice(0, 4));
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 5500);
  }, []);

  const dismissToast = useCallback((id) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const subscribe = useCallback((fn) => {
    listenersRef.current.add(fn);
    return () => listenersRef.current.delete(fn);
  }, []);

  useEffect(() => {
    if (!user) {
      setConnected(false);
      return;
    }
    const token = getToken();
    const streamUrl = token ? `/api/stream?token=${encodeURIComponent(token)}` : '/api/stream';
    const es = new EventSource(streamUrl, { withCredentials: true });

    const handleEvent = (type) => (evt) => {
      let data = {};
      try {
        data = JSON.parse(evt.data);
      } catch {}
      const payload = { type, data, ts: Date.now() };
      setLastEvent(payload);
      listenersRef.current.forEach((fn) => fn(payload));

      if (type === 'order_created') {
        if (soundRef.current) playKitchenChime('order');
        pushToast({ title: 'New Order Received', body: data.message || `Order ${data.orderNo}`, tone: 'brand' });
      } else if (type === 'alert_created') {
        if (soundRef.current) playKitchenChime('alert');
        pushToast({ title: data.type === 'request_bill' ? 'Bill Requested' : 'Table Alert', body: data.message, tone: 'amber' });
      } else if (type === 'bill_paid') {
        if (soundRef.current) playKitchenChime('paid');
        pushToast({ title: 'Payment Received', body: data.message || `Invoice ${data.invoiceNo} settled`, tone: 'emerald' });
      }
    };

    es.addEventListener('connected', () => {
      setConnected(true);
      // Section 5: Refetch state after any SSE reconnect so no live event is missed
      const payload = { type: 'alert_created', data: { reconnected: true }, ts: Date.now() };
      listenersRef.current.forEach((fn) => fn(payload));
    });
    es.addEventListener('order_created', handleEvent('order_created'));
    es.addEventListener('order_updated', handleEvent('order_updated'));
    es.addEventListener('bill_updated', handleEvent('bill_updated'));
    es.addEventListener('bill_paid', handleEvent('bill_paid'));
    es.addEventListener('alert_created', handleEvent('alert_created'));
    es.addEventListener('alert_resolved', handleEvent('alert_resolved'));
    es.addEventListener('table_updated', handleEvent('table_updated'));
    es.addEventListener('menu_updated', handleEvent('menu_updated'));
    es.onerror = () => setConnected(false);

    return () => {
      es.close();
      setConnected(false);
    };
  }, [user, pushToast]);

  return (
    <RealtimeContext.Provider
      value={{ connected, soundEnabled, setSoundEnabled, lastEvent, toasts, dismissToast, subscribe }}
    >
      {children}
    </RealtimeContext.Provider>
  );
}

export function useRealtime() {
  return useContext(RealtimeContext);
}
