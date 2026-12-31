import React, { useState, useEffect, useCallback } from 'react';
import { Users, Tag, Plus, Search, X } from 'lucide-react';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { formatMoney, formatDateTime } from '../lib/format.js';
import CustomSelect from '../components/CustomSelect.jsx';

export default function CustomersPromos() {
  const { restaurant } = useAuth();
  const sym = restaurant?.currency_symbol || '₹';
  const [customers, setCustomers] = useState([]);
  const [promos, setPromos] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [customerBills, setCustomerBills] = useState([]);
  const [q, setQ] = useState('');
  const [form, setForm] = useState({ code: '', type: 'percent', value: 10, min_order: 300, max_discount: 200, channel: 'all', starts_at: '', ends_at: '', usage_limit: '' });
  const [error, setError] = useState('');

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
    setError('');
    try {
      await apiFetch('/api/admin/promos', { method: 'POST', body: { ...form, usage_limit: form.usage_limit ? Number(form.usage_limit) : null } });
    } catch (err) {
      setError(err.message);
      return;
    }
    setForm({ code: '', type: 'percent', value: 10, min_order: 300, max_discount: 200, channel: 'all', starts_at: '', ends_at: '', usage_limit: '' });
    load();
  };

  const openCustomer = async (c) => {
    setSelectedCustomer(c);
    try {
      const res = await apiFetch(`/api/admin/customers/${c.id}`);
      setCustomerBills(res.bills || []);
    } catch (err) {
      setError(err.message);
      setCustomerBills([]);
    }
  };

  const anonymizeCustomer = async (c) => {
    if (!window.confirm(`Anonymise "${c.name}"? Personal name, phone, and address will be permanently masked while past invoice numbers remain intact.`)) return;
    await apiFetch(`/api/admin/customers/${c.id}/anonymize`, { method: 'POST' });
    setSelectedCustomer(null);
    load();
  };

  const togglePromo = async (p) => {
    await apiFetch(`/api/admin/promos/${p.id}`, { method: 'PATCH', body: { active: !p.active } });
    load();
  };

  return (
    <div className="tf-page-shell mx-auto max-w-7xl space-y-5 p-4 lg:p-6">
      {error && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</div>}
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
              <thead className="border-b border-zinc-100 bg-[#f5f4f0] text-xs font-medium uppercase text-zinc-600">
                <tr>
                  <th className="px-5 py-2.5">Customer</th>
                  <th className="px-5 py-2.5">Phone</th>
                  <th className="px-5 py-2.5 text-right">Lifetime Orders</th>
                  <th className="px-5 py-2.5 text-right">Lifetime Spend</th>
                  <th className="px-5 py-2.5 text-right">Last Order</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {customers.map((c) => (
                  <tr key={c.id} onClick={() => openCustomer(c)} className="cursor-pointer hover:bg-[#f5f4f0]">
                    <td className="px-5 py-2.5">
                      <p className="font-semibold text-zinc-900">{c.name}</p>
                      {c.address && <p className="truncate text-xs text-zinc-500">{c.address}</p>}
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
          <form onSubmit={addPromo} className="mb-4 grid grid-cols-2 gap-2.5 rounded-lg border border-[#e5e3dc] bg-[#f5f4f0] p-3 text-xs">
            <div className="col-span-2">
              <label className="tf-label">Promo code *</label>
              <input required placeholder="e.g. WELCOME10" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value.toUpperCase() })} className="tf-input font-mono-num px-3 py-1.5 font-semibold uppercase" />
            </div>
            <div>
              <label className="tf-label">Discount type</label>
              <CustomSelect
                ariaLabel="Discount type"
                value={form.type}
                onChange={(val) => setForm({ ...form, type: val })}
                className="w-full"
                options={[
                  { value: 'percent', label: '% Off' },
                  { value: 'flat', label: `Flat ${sym}` },
                ]}
              />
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
              <CustomSelect
                ariaLabel="Promo channel"
                value={form.channel}
                onChange={(val) => setForm({ ...form, channel: val })}
                className="w-full"
                options={[
                  { value: 'all', label: 'All Channels' },
                  { value: 'delivery', label: 'Delivery Only' },
                  { value: 'dine_in', label: 'Dine-In Only' },
                ]}
              />
            </div>
            <div>
              <label className="tf-label">Start date</label>
              <input type="date" value={form.starts_at} onChange={(e) => setForm({ ...form, starts_at: e.target.value })} className="tf-input px-2 py-1.5" />
            </div>
            <div>
              <label className="tf-label">End date</label>
              <input type="date" value={form.ends_at} onChange={(e) => setForm({ ...form, ends_at: e.target.value })} className="tf-input px-2 py-1.5" />
            </div>
            <div className="col-span-2">
              <label className="tf-label">Usage limit (blank = unlimited)</label>
              <input type="number" min={1} placeholder="e.g. 100" value={form.usage_limit} onChange={(e) => setForm({ ...form, usage_limit: e.target.value })} className="tf-input px-3 py-1.5" />
            </div>
            <button type="submit" className="tf-btn-dark col-span-2 py-2"><Plus className="h-3.5 w-3.5" /> Create Promo</button>
          </form>

          <div className="space-y-2">
            {promos.map((p) => (
              <div key={p.id} className="flex items-center justify-between rounded-lg border border-[#e5e3dc] px-3.5 py-2.5 text-xs">
                <div>
                  <span className="font-mono-num font-bold text-zinc-900">{p.code}</span>
                  <span className="ml-2 rounded-md bg-[#fff4ee] px-1.5 py-0.5 text-xs font-semibold text-[#b83c0c]">
                    {p.type === 'percent' ? `${p.value}% OFF` : `${sym}${p.value} OFF`}
                  </span>
                  <p className="mt-0.5 text-xs text-zinc-600">
                    Min {sym}{p.min_order} · {p.channel} · {p.usage_count}{p.usage_limit ? `/${p.usage_limit}` : ''} used
                    {(p.starts_at || p.ends_at) ? ` · ${p.starts_at || 'now'} → ${p.ends_at || '∞'}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => togglePromo(p)} className={`rounded-md border px-2.5 py-1 text-xs font-semibold ${p.active ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-zinc-300 bg-zinc-100 text-zinc-700'}`}>
                    {p.active ? 'Active (Pause)' : 'Paused (Activate)'}
                  </button>
                </div>
              </div>
            ))}
            {promos.length === 0 && (
              <p className="rounded-lg border border-dashed border-[#d0cec6] py-6 text-center text-xs text-zinc-500">No promo codes yet.</p>
            )}
          </div>
        </div>
      </div>

      {/* Customer Detail Drawer (Section 4.11) */}
      {selectedCustomer && (
        <div className="fixed inset-0 z-50 flex justify-end bg-black/50" onClick={() => setSelectedCustomer(null)}>
          <div onClick={(e) => e.stopPropagation()} className="flex h-full w-full max-w-md flex-col border-l border-[#e5e3dc] bg-white shadow-2xl">
            <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4">
              <div>
                <h3 className="text-sm font-bold text-zinc-950">{selectedCustomer.name}</h3>
                <p className="font-mono-num text-xs text-zinc-600">{selectedCustomer.phone}</p>
              </div>
              <button onClick={() => setSelectedCustomer(null)} aria-label="Close"><X className="h-4 w-4 text-zinc-500" /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-5 text-xs">
              {selectedCustomer.address && <p className="mb-3 rounded-lg bg-[#f5f4f0] p-3 text-zinc-700">{selectedCustomer.address}</p>}
              <div className="mb-4 grid grid-cols-2 gap-2">
                <div className="rounded-lg border border-[#e5e3dc] p-3">
                  <p className="text-zinc-500">Lifetime Orders</p>
                  <p className="font-mono-num mt-0.5 text-lg font-bold">{selectedCustomer.order_count}</p>
                </div>
                <div className="rounded-lg border border-[#e5e3dc] p-3">
                  <p className="text-zinc-500">Lifetime Spend</p>
                  <p className="font-mono-num mt-0.5 text-lg font-bold text-emerald-700">{formatMoney(selectedCustomer.total_spent, sym)}</p>
                </div>
              </div>
              <h4 className="mb-2 font-semibold text-zinc-800">Recent Order History</h4>
              <div className="divide-y divide-zinc-100 rounded-lg border border-[#e5e3dc]">
                {customerBills.length === 0 ? (
                  <p className="py-6 text-center text-zinc-500">No linked bills found.</p>
                ) : customerBills.map((b) => (
                  <div key={b.id} className="flex items-center justify-between px-3 py-2.5">
                    <div>
                      <p className="font-mono-num font-semibold text-zinc-900">{b.invoice_no}</p>
                      <p className="text-zinc-500">{formatDateTime(b.closed_at || b.opened_at)} · {b.status}</p>
                    </div>
                    <span className="font-mono-num font-semibold">{formatMoney(b.total_amount, sym)}</span>
                  </div>
                ))}
              </div>
            </div>
            <div className="border-t border-zinc-200 p-4">
              <button type="button" onClick={() => anonymizeCustomer(selectedCustomer)} className="w-full rounded-lg border border-red-300 bg-red-50 py-2 text-xs font-semibold text-red-800 hover:bg-red-100">
                Anonymise Guest Data
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
