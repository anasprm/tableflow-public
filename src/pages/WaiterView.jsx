import React, { useState, useEffect, useCallback } from 'react';
import { Minus, Send, Grid3X3, ArrowLeft } from 'lucide-react';
import { Link } from 'react-router-dom';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useRealtime } from '../context/RealtimeContext.jsx';
import { formatMoney } from '../lib/format.js';
import { StatusPill, DietaryDot } from '../components/Badges.jsx';

export default function WaiterView() {
  const { restaurant } = useAuth();
  const { subscribe } = useRealtime();
  const sym = restaurant?.currency_symbol || '₹';

  const [tables, setTables] = useState([]);
  const [menu, setMenu] = useState({ categories: [], items: [] });
  const [selectedTable, setSelectedTable] = useState(null);
  const [cart, setCart] = useState([]);
  const [cat, setCat] = useState('all');
  const [sending, setSending] = useState(false);
  const [msg, setMsg] = useState('');

  const load = useCallback(async () => {
    const [tRes, mRes] = await Promise.all([apiFetch('/api/admin/tables'), apiFetch('/api/admin/menu')]);
    setTables(tRes.tables || []);
    setMenu(mRes);
  }, []);

  useEffect(() => {
    load();
    return subscribe(() => load());
  }, [load, subscribe]);

  const addQty = (item, delta) => {
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.menuItemId === item.id);
      if (idx >= 0) {
        const next = [...prev];
        const q = next[idx].quantity + delta;
        if (q <= 0) return next.filter((_, i) => i !== idx);
        next[idx] = { ...next[idx], quantity: q };
        return next;
      }
      if (delta <= 0) return prev;
      return [...prev, { menuItemId: item.id, name: item.name, price: item.price, quantity: 1 }];
    });
  };

  const sendOrder = async () => {
    if (!selectedTable || cart.length === 0) return;
    setSending(true);
    try {
      const res = await apiFetch('/api/admin/orders', {
        method: 'POST',
        body: {
          channel: 'dine_in',
          tableId: selectedTable.id,
          items: cart.map((c) => ({ menuItemId: c.menuItemId, quantity: c.quantity })),
        },
      });
      setCart([]);
      setMsg(`Sent ${res.orderNo} to kitchen for ${selectedTable.code}.`);
      setTimeout(() => setMsg(''), 3500);
      setSelectedTable(null);
      load();
    } catch (err) {
      setMsg(err.message);
    } finally {
      setSending(false);
    }
  };

  const visibleItems = (menu.items || []).filter((i) => i.is_available && (cat === 'all' || String(i.category_id) === String(cat)));
  const total = cart.reduce((s, c) => s + Number(c.price) * c.quantity, 0);

  return (
    <div className="tf-page-shell mx-auto max-w-xl space-y-4 p-4 pb-24">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-[#18202f]">
            <Send className="h-5 w-5 text-[#d9480f]" />
            {selectedTable ? `Order · ${selectedTable.code}` : 'Waiter Handheld'}
          </h1>
          <p className="text-xs text-[#667085]">{selectedTable ? selectedTable.name : 'Tap a table to take a fast order'}</p>
        </div>
        {selectedTable ? (
          <button onClick={() => { setSelectedTable(null); setCart([]); }} className="tf-btn-secondary px-3 py-1.5 text-xs">
            <ArrowLeft className="h-3.5 w-3.5" /> Tables
          </button>
        ) : (
          <Link to="/app/tables" className="tf-btn-secondary px-3 py-1.5 text-xs">
            <Grid3X3 className="h-3.5 w-3.5" /> Full POS
          </Link>
        )}
      </div>

      {msg && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-medium text-emerald-800">{msg}</div>
      )}

      {!selectedTable ? (
        <div className="grid grid-cols-2 gap-3">
          {tables.map((t) => (
            <button
              key={t.id}
              onClick={() => setSelectedTable(t)}
              className="tf-card tf-card-interactive flex flex-col items-start p-4 text-left"
            >
              <div className="flex w-full items-center justify-between gap-1">
                <span className="font-mono-num text-base font-bold text-zinc-950">{t.code}</span>
                <StatusPill status={t.status} />
              </div>
              <p className="mt-1 truncate text-xs text-zinc-600">{t.name}</p>
              <p className="font-mono-num mt-2 text-xs font-semibold text-[#d9480f]">
                {t.activeBill ? formatMoney(t.activeBill.total_amount, sym) : 'Tap to seat'}
              </p>
            </button>
          ))}
        </div>
      ) : (
        <>
          <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-1">
            <button onClick={() => setCat('all')} className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-medium ${cat === 'all' ? 'border-[#171a1c] bg-[#171a1c] text-white' : 'border-[#e5e3dc] bg-white text-zinc-700'}`}>All</button>
            {(menu.categories || []).map((c) => (
              <button key={c.id} onClick={() => setCat(c.id)} className={`shrink-0 rounded-lg border px-3 py-1.5 text-xs font-medium ${String(cat) === String(c.id) ? 'border-[#171a1c] bg-[#171a1c] text-white' : 'border-[#e5e3dc] bg-white text-zinc-700'}`}>
                {c.name}
              </button>
            ))}
          </div>

          <div className="space-y-2">
            {visibleItems.map((it) => {
              const inCart = cart.find((c) => c.menuItemId === it.id);
              return (
                <div key={it.id} className="tf-card flex items-center justify-between gap-3 p-3.5">
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <DietaryDot dietary={it.dietary} />
                      <p className="truncate text-sm font-semibold text-zinc-950">{it.name}</p>
                    </div>
                    <p className="font-mono-num mt-0.5 text-xs text-zinc-600">{formatMoney(it.price, sym)}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {inCart && (
                      <>
                        <button type="button" aria-label={`Remove one ${it.name}`} onClick={() => addQty(it, -1)} className="tf-btn-secondary h-9 w-9 p-0"><Minus className="h-4 w-4" /></button>
                        <span className="font-mono-num w-6 text-center text-sm font-bold">{inCart.quantity}</span>
                      </>
                    )}
                    <button type="button" aria-label={`Add ${it.name} to order`} onClick={() => addQty(it, 1)} className="tf-btn-primary h-9 w-9 shrink-0 p-0 text-white">
                      <span aria-hidden="true" className="text-xl font-medium leading-none">+</span>
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {cart.length > 0 && (
            <div className="fixed inset-x-0 bottom-14 z-30 border-t border-[#e5e3dc] bg-white p-3 shadow-lg lg:bottom-0">
              <div className="mx-auto flex max-w-lg items-center justify-between gap-3">
                <div>
                  <p className="text-xs text-zinc-600">{cart.reduce((s, c) => s + c.quantity, 0)} item(s)</p>
                  <p className="font-mono-num text-base font-bold text-zinc-950">{formatMoney(total, sym)}</p>
                </div>
                <button onClick={sendOrder} disabled={sending} className="tf-btn-primary px-5 py-2.5 text-sm">
                  <Send className="h-4 w-4" /> {sending ? 'Sending…' : 'Send to Kitchen'}
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
