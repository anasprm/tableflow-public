import React, { useState, useEffect, useCallback } from 'react';
import { Users, Tag, Plus, Search, X } from 'lucide-react';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { formatMoney, formatDateTime } from '../lib/format.js';
import { PremiumDrawer } from '../components/PremiumOverlay.jsx';
import { PremiumModal } from '../components/PremiumOverlay.jsx';
import CustomSelect from '../components/CustomSelect.jsx';

export default function CustomersPromos() {
  const { restaurant } = useAuth();
  const sym = restaurant?.currency_symbol || '₹';
  const [customers, setCustomers] = useState([]);
  const [promos, setPromos] = useState([]);
  const [selectedCustomer, setSelectedCustomer] = useState(null);
  const [anonymiseConfirm, setAnonymiseConfirm] = useState(null);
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
    setAnonymiseConfirm(c);
  };

  const confirmAnonymiseCustomer = async () => {
    const c = anonymiseConfirm;
    if (!c) return;
    await apiFetch(`/api/admin/customers/${c.id}/anonymize`, { method: 'POST' });
    setAnonymiseConfirm(null);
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
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#635bdb]">Guest intelligence</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#18202f]">Customers &amp; Promos</h1>
          <p className="mt-1 text-sm text-[#667085]">Know who returns, what they spend, and which offers bring them back.</p>
        </div>
        <div className="rounded-xl border border-[#e5e8ef] bg-white px-4 py-3 text-xs shadow-sm">
          <span className="text-[#667085]">Active promo codes</span>
          <span className="ml-2 font-mono-num text-lg font-bold text-[#18202f]">{promos.filter((p) => p.active).length}</span>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ['Guests', customers.length, 'Profiles'],
          ['Lifetime orders', customers.reduce((s, c) => s + Number(c.order_count || 0), 0), 'Recorded'],
          ['Lifetime spend', formatMoney(customers.reduce((s, c) => s + Number(c.total_spent || 0), 0), sym), 'Across guests'],
          ['Active promos', promos.filter((p) => p.active).length, 'Live offers'],
        ].map(([label, value, sub], idx) => (
          <div key={label} className={`rounded-2xl border p-5 ${idx === 0 ? 'border-[#635bdb]/20 bg-[#635bdb] text-white' : 'border-[#e5e8ef] bg-white text-[#18202f]'}`}>
            <p className={`text-[11px] font-semibold uppercase tracking-[0.12em] ${idx === 0 ? 'text-white/70' : 'text-[#667085]'}`}>{label}</p>
            <p className="font-mono-num mt-3 text-2xl font-bold">{value}</p>
            <p className={`mt-1 text-xs ${idx === 0 ? 'text-white/65' : 'text-[#667085]'}`}>{sub}</p>
          </div>
        ))}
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
          <div className="grid gap-2 p-3 sm:grid-cols-2">
            {customers.map((c) => (
              <button key={c.id} onClick={() => openCustomer(c)} className="group rounded-xl border border-[#e7e9ef] bg-white p-4 text-left transition hover:-translate-y-0.5 hover:border-[#cfd2e3] hover:shadow-[0_12px_28px_-22px_rgba(24,32,47,.3)]">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#efefff] text-sm font-bold text-[#635bdb]">
                      {String(c.name || '?').split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-[#18202f]">{c.name}</p>
                      <p className="font-mono-num mt-0.5 break-all text-xs leading-relaxed text-[#667085]">{c.phone}</p>
                    </div>
                  </div>
                  <span className="text-[#98a2b3] transition group-hover:text-[#635bdb]">→</span>
                </div>
                <div className="mt-4 grid grid-cols-1 gap-2 border-t border-[#eceef4] pt-3 text-xs sm:grid-cols-3">
                  <div><p className="text-[#98a2b3]">Orders</p><p className="font-mono-num mt-1 font-bold text-[#18202f]">{c.order_count}</p></div>
                  <div><p className="text-[#98a2b3]">Spend</p><p className="font-mono-num mt-1 font-bold text-emerald-700">{formatMoney(c.total_spent, sym)}</p></div>
                  <div><p className="text-[#98a2b3]">Last</p><p className="mt-1 text-[#667085]">{formatDateTime(c.last_order_at)}</p></div>
                </div>
              </button>
            ))}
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
        <PremiumDrawer
          open
          onClose={() => setSelectedCustomer(null)}
          title={selectedCustomer.name}
          description={selectedCustomer.phone}
          footer={
            <button type="button" onClick={() => anonymizeCustomer(selectedCustomer)} className="w-full rounded-lg border border-red-300 bg-red-50 py-2 text-xs font-semibold text-red-800 hover:bg-red-100">
              Anonymise Guest Data
            </button>
          }
        >
            <div className="text-xs">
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
        </PremiumDrawer>
      )}
      {anonymiseConfirm && (
        <PremiumModal open onClose={() => setAnonymiseConfirm(null)} title={`Anonymise ${anonymiseConfirm.name}?`} description="Personal name, phone, and address will be permanently masked." tone="danger" size="sm" footer={
          <div className="flex gap-2">
            <button type="button" onClick={() => setAnonymiseConfirm(null)} className="tf-btn-secondary flex-1 py-2 text-xs">Cancel</button>
            <button type="button" onClick={confirmAnonymiseCustomer} className="flex-1 rounded-lg bg-red-700 py-2 text-xs font-semibold text-white">Anonymise Guest</button>
          </div>
        }>
          <p className="text-xs leading-relaxed text-zinc-600">Past invoice numbers and paid totals remain intact for audit/history purposes.</p>
        </PremiumModal>
      )}
    </div>
  );
}
