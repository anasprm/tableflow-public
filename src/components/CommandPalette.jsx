import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { Search, X, UtensilsCrossed, ReceiptText, ChefHat, BookOpen, Users } from 'lucide-react';
import { apiFetch } from '../lib/api.js';
import { formatMoney } from '../lib/format.js';

export default function CommandPalette({ open, onClose, currencySymbol = '₹' }) {
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const [results, setResults] = useState({ tables: [], orders: [], bills: [], items: [], customers: [] });
  const [loading, setLoading] = useState(false);
  const inputRef = useRef(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setResults({ tables: [], orders: [], bills: [], items: [], customers: [] });
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (!q) {
      setResults({ tables: [], orders: [], bills: [], items: [], customers: [] });
      return;
    }
    const timer = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await apiFetch(`/api/admin/search?q=${encodeURIComponent(q)}`);
        setResults(res);
      } catch {
      } finally {
        setLoading(false);
      }
    }, 150);
    return () => clearTimeout(timer);
  }, [open, query]);

  if (!open) return null;

  const go = (to) => {
    onClose();
    navigate(to);
  };

  const total =
    (results.tables?.length || 0) +
    (results.orders?.length || 0) +
    (results.bills?.length || 0) +
    (results.items?.length || 0) +
    (results.customers?.length || 0);

  return (
    <div
      className="tf-animate-fade no-print fixed inset-0 z-50 flex items-start justify-center bg-black/55 p-4 pt-16 backdrop-blur-[1px] sm:pt-20"
      role="dialog"
      aria-modal="true"
      aria-label="Global search"
      onClick={onClose}
    >
      <div
        className="tf-animate-modal w-full max-w-xl overflow-hidden rounded-xl border border-[#e4e1d9] bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2.5 border-b border-[#efede7] px-4 py-3">
          <Search className="h-4 w-4 shrink-0 text-zinc-500" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search tables, invoices, orders, dishes, or customers…"
            className="flex-1 bg-transparent text-sm text-zinc-900 outline-none placeholder:text-zinc-400"
          />
          <kbd className="hidden rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-xs text-zinc-500 sm:inline">Esc</kbd>
          <button onClick={onClose} aria-label="Close search" className="rounded p-1 text-zinc-500 hover:bg-zinc-100">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[60vh] overflow-y-auto p-2 text-xs">
          {!query.trim() ? (
            <div className="px-3 py-6 text-center text-zinc-500">
              Type a table code (e.g. <strong>T-01</strong>), invoice (<strong>INV-</strong>), dish, or guest name.
            </div>
          ) : loading ? (
            <div className="px-3 py-6 text-center text-zinc-500">Searching…</div>
          ) : total === 0 ? (
            <div className="px-3 py-6 text-center text-zinc-500">No matches for &ldquo;{query}&rdquo;.</div>
          ) : (
            <div className="space-y-3 p-1">
              {results.tables?.length > 0 && (
                <div>
                  <p className="mb-1 px-2 text-xs font-semibold uppercase text-zinc-500">Tables</p>
                  {results.tables.map((t) => (
                    <button key={t.id} onClick={() => go('/app/tables')} className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left hover:bg-[#faf9f6]">
                      <span className="flex items-center gap-2 font-medium text-zinc-900">
                        <UtensilsCrossed className="h-3.5 w-3.5 text-[#b84323]" /> {t.code} · {t.name}
                      </span>
                      <span className="capitalize text-zinc-500">{t.status}</span>
                    </button>
                  ))}
                </div>
              )}
              {results.bills?.length > 0 && (
                <div>
                  <p className="mb-1 px-2 text-xs font-semibold uppercase text-zinc-500">Bills &amp; Invoices</p>
                  {results.bills.map((b) => (
                    <button key={b.id} onClick={() => go('/app/billing')} className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left hover:bg-[#faf9f6]">
                      <span className="flex items-center gap-2 font-medium text-zinc-900">
                        <ReceiptText className="h-3.5 w-3.5 text-zinc-500" /> <span className="font-mono-num">{b.invoice_no}</span> · {b.customer_name}
                      </span>
                      <span className="font-mono-num text-zinc-700">{formatMoney(b.total_amount, currencySymbol)}</span>
                    </button>
                  ))}
                </div>
              )}
              {results.orders?.length > 0 && (
                <div>
                  <p className="mb-1 px-2 text-xs font-semibold uppercase text-zinc-500">Orders</p>
                  {results.orders.map((o) => (
                    <button key={o.id} onClick={() => go(o.channel === 'dine_in' ? '/app/kitchen' : '/app/delivery')} className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left hover:bg-[#faf9f6]">
                      <span className="flex items-center gap-2 font-medium text-zinc-900">
                        <ChefHat className="h-3.5 w-3.5 text-zinc-500" /> <span className="font-mono-num">{o.order_no}</span> · {o.customer_name}
                      </span>
                      <span className="capitalize text-zinc-500">{o.kitchen_status}</span>
                    </button>
                  ))}
                </div>
              )}
              {results.items?.length > 0 && (
                <div>
                  <p className="mb-1 px-2 text-xs font-semibold uppercase text-zinc-500">Menu Dishes</p>
                  {results.items.map((it) => (
                    <button key={it.id} onClick={() => go('/app/menu')} className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left hover:bg-[#faf9f6]">
                      <span className="flex items-center gap-2 font-medium text-zinc-900">
                        <BookOpen className="h-3.5 w-3.5 text-zinc-500" /> {it.short_code ? `[${it.short_code}] ` : ''}{it.name}
                      </span>
                      <span className="font-mono-num text-zinc-700">{formatMoney(it.price, currencySymbol)}</span>
                    </button>
                  ))}
                </div>
              )}
              {results.customers?.length > 0 && (
                <div>
                  <p className="mb-1 px-2 text-xs font-semibold uppercase text-zinc-500">Customers</p>
                  {results.customers.map((c) => (
                    <button key={c.id} onClick={() => go('/app/customers')} className="flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-left hover:bg-[#faf9f6]">
                      <span className="flex items-center gap-2 font-medium text-zinc-900">
                        <Users className="h-3.5 w-3.5 text-zinc-500" /> {c.name} · {c.phone}
                      </span>
                      <span className="font-mono-num text-zinc-700">{formatMoney(c.total_spent, currencySymbol)}</span>
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
