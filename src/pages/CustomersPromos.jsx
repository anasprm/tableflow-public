import React, { useState, useEffect, useCallback } from 'react';
import { Users, Tag, Plus, Trash2, Search } from 'lucide-react';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { formatMoney, formatDateTime } from '../lib/format.js';

export default function CustomersPromos() {
  const { restaurant } = useAuth();
  const sym = restaurant?.currency_symbol || '₹';
  const [customers, setCustomers] = useState([]);
  const [promos, setPromos] = useState([]);
  const [q, setQ] = useState('');
  const [form, setForm] = useState({ code: '', type: 'percent', value: 10, min_order: 300, max_discount: 200, channel: 'all' });

  const load = useCallback(async () => {
    const [cRes, pRes] = await Promise.all([
      apiFetch(`/api/admin/customers${q ? `?q=${encodeURIComponent(q)}` : ''}`),
      apiFetch('/api/admin/promos'),
    ]);
    setCustomers(cRes.customers || []);
    setPromos(pRes.promos || []);
  }, [q]);

  useEffect(() => {
    load();
  }, [load]);

  const addPromo = async (e) => {
    e.preventDefault();
    await apiFetch('/api/admin/promos', { method: 'POST', body: form });
    setForm({ code: '', type: 'percent', value: 10, min_order: 300, max_discount: 200, channel: 'all' });
    load();
  };

  const togglePromo = async (p) => {
    await apiFetch(`/api/admin/promos/${p.id}`, { method: 'PATCH', body: { active: !p.active } });
    load();
  };

  const deletePromo = async (id, code) => {
    if (!window.confirm(`Delete promo code ${code}?`)) return;
    await apiFetch(`/api/admin/promos/${id}`, { method: 'DELETE' });
    load();
  };

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 lg:p-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-zinc-950">Customers &amp; Promos</h1>
        <p className="text-xs text-zinc-500">Guest history and discount codes</p>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="tf-card overflow-hidden lg:col-span-7">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-100 px-5 py-3.5">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-zinc-900">
              <Users className="h-4 w-4 text-zinc-500" /> Guests ({customers.length})
            </h2>
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search guest…" className="tf-input w-48 py-1.5 pl-8 pr-3 text-xs" />
            </div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-100 bg-[#faf9f6] text-[11px] font-medium uppercase text-zinc-400">
                <tr>
                  <th className="px-5 py-2.5">Customer</th>
                  <th className="px-5 py-2.5">Phone</th>
                  <th className="px-5 py-2.5 text-right">Orders</th>
                  <th className="px-5 py-2.5 text-right">Spend</th>
                  <th className="px-5 py-2.5 text-right">Last Order</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {customers.map((c) => (
                  <tr key={c.id} className="hover:bg-[#faf9f6]">
                    <td className="px-5 py-2.5">
                      <p className="font-semibold text-zinc-900">{c.name}</p>
                      {c.address && <p className="truncate text-[10px] text-zinc-400">{c.address}</p>}
                    </td>
                    <td className="font-mono-num px-5 py-2.5 text-zinc-600">{c.phone}</td>
                    <td className="font-mono-num px-5 py-2.5 text-right">{c.order_count}</td>
                    <td className="font-mono-num px-5 py-2.5 text-right font-semibold text-emerald-700">{formatMoney(c.total_spent, sym)}</td>
                    <td className="px-5 py-2.5 text-right text-zinc-400">{formatDateTime(c.last_order_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="tf-card p-5 lg:col-span-5">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-900">
            <Tag className="h-4 w-4 text-zinc-500" /> Promo Codes
          </h2>
          <form onSubmit={addPromo} className="mb-4 grid grid-cols-2 gap-2.5 rounded-lg border border-[#e4e1d9] bg-[#faf9f6] p-3 text-xs">
            <div className="col-span-2">
              <label className="tf-label">Promo code *</label>
              <input required placeholder="e.g. WELCOME10" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} className="tf-input font-mono-num px-3 py-1.5 font-semibold uppercase" />
            </div>
            <div>
              <label className="tf-label">Discount type</label>
              <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value })} className="tf-input px-2 py-1.5">
                <option value="percent">% Off</option>
                <option value="flat">Flat {sym}</option>
              </select>
            </div>
            <div>
              <label className="tf-label">Value ({form.type === 'percent' ? '%' : sym}) *</label>
              <input required type="number" min={1} value={form.value} onChange={(e) => setForm({ ...form, value: Number(e.target.value) })} className="tf-input px-3 py-1.5" />
            </div>
            <div>
              <label className="tf-label">Min order ({sym})</label>
              <input type="number" min={0} value={form.min_order} onChange={(e) => setForm({ ...form, min_order: Number(e.target.value) })} className="tf-input px-3 py-1.5" />
            </div>
            <div>
              <label className="tf-label">Channel</label>
              <select value={form.channel} onChange={(e) => setForm({ ...form, channel: e.target.value })} className="tf-input px-2 py-1.5">
                <option value="all">All Channels</option>
                <option value="delivery">Delivery Only</option>
                <option value="dine_in">Dine-In Only</option>
              </select>
            </div>
            <button type="submit" className="tf-btn-dark col-span-2 py-2"><Plus className="h-3.5 w-3.5" /> Create Promo</button>
          </form>

          <div className="space-y-2">
            {promos.map((p) => (
              <div key={p.id} className="flex items-center justify-between rounded-lg border border-[#e4e1d9] px-3.5 py-2.5 text-xs">
                <div>
                  <span className="font-mono-num font-bold text-zinc-900">{p.code}</span>
                  <span className="ml-2 rounded-md bg-[#fbf3f0] px-1.5 py-0.5 text-[10px] font-semibold text-[#b84323]">
                    {p.type === 'percent' ? `${p.value}% OFF` : `${sym}${p.value} OFF`}
                  </span>
                  <p className="mt-0.5 text-[10px] text-zinc-500">Min {sym}{p.min_order} · {p.channel} · {p.usage_count} used</p>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => togglePromo(p)} className={`rounded-md border px-2 py-1 text-[10px] font-semibold ${p.active ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-zinc-200 bg-zinc-50 text-zinc-500'}`}>
                    {p.active ? 'Active' : 'Paused'}
                  </button>
                  <button onClick={() => deletePromo(p.id, p.code)} aria-label={`Delete ${p.code}`} className="text-zinc-500 hover:text-red-700"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            ))}
            {promos.length === 0 && (
              <p className="rounded-lg border border-dashed border-[#cfcac0] py-6 text-center text-xs text-zinc-500">No promo codes yet.</p>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
