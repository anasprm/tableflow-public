import React, { useState, useEffect } from 'react';
import { Save, Users, Plus, Trash2, Check, HardDrive, Globe, Download, RefreshCw, Lock } from 'lucide-react';
import { apiFetch, getToken } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { PLANS, planHasFeature } from '../lib/plans.js';
import { setPublicQrBaseUrl } from '../lib/qr.js';

export default function SettingsSaaS() {
  const { updateRestaurant } = useAuth();
  const [form, setForm] = useState(null);
  const [staff, setStaff] = useState([]);
  const [savedMsg, setSavedMsg] = useState('');
  const [storage, setStorage] = useState(null);
  const [syncing, setSyncing] = useState(false);
  const [newStaff, setNewStaff] = useState({ name: '', email: '', role: 'waiter', pin: '1234' });

  const load = async () => {
    const [res, st] = await Promise.all([apiFetch('/api/admin/settings'), apiFetch('/api/admin/storage')]);
    setForm(res.restaurant);
    setStaff(res.staff || []);
    setStorage(st);
    setPublicQrBaseUrl(res.restaurant?.public_qr_url || '');
  };

  useEffect(() => {
    load();
  }, []);

  const saveSettings = async (e) => {
    e.preventDefault();
    const res = await apiFetch('/api/admin/settings', { method: 'PATCH', body: form });
    setForm(res.restaurant);
    updateRestaurant(res.restaurant);
    setPublicQrBaseUrl(res.restaurant?.public_qr_url || '');
    setSavedMsg('Settings saved.');
    setTimeout(() => setSavedMsg(''), 3000);
    load();
  };

  const downloadBackup = async () => {
    const res = await fetch('/api/admin/backup', {
      method: 'POST',
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `tableflow-backup-${new Date().toISOString().slice(0, 10)}.sqlite`;
    a.click();
    URL.revokeObjectURL(url);
    load();
  };

  const flushSync = async () => {
    setSyncing(true);
    try {
      const result = await apiFetch('/api/admin/sync/flush', { method: 'POST' });
      setSavedMsg(`QR sync complete (${result.synced} item${result.synced === 1 ? '' : 's'} synced, mode: ${result.mode}).`);
      setTimeout(() => setSavedMsg(''), 3500);
      load();
    } finally {
      setSyncing(false);
    }
  };

  const addStaff = async (e) => {
    e.preventDefault();
    await apiFetch('/api/admin/staff', { method: 'POST', body: newStaff });
    setNewStaff({ name: '', email: '', role: 'waiter', pin: '1234' });
    load();
  };

  const removeStaff = async (id) => {
    try {
      await apiFetch(`/api/admin/staff/${id}`, { method: 'DELETE' });
      load();
    } catch (err) {
      alert(err.message);
    }
  };

  if (!form) return <div className="p-8 text-sm text-zinc-500">Loading settings…</div>;

  return (
    <div className="mx-auto max-w-4xl space-y-5 p-4 lg:p-6">
      <div>
        <h1 className="text-xl font-bold tracking-tight text-zinc-950">Settings</h1>
        <p className="text-xs text-zinc-500">Restaurant details, UPI ID, tax, delivery fees, staff, and plan</p>
      </div>

      {savedMsg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-medium text-emerald-800">{savedMsg}</div>}

      <form onSubmit={saveSettings} className="space-y-5">
        <div className="tf-card p-5">
          <h2 className="mb-4 text-sm font-semibold text-zinc-900">Restaurant Profile</h2>
          <div className="grid gap-4 text-xs sm:grid-cols-2">
            <div>
              <label className="mb-1 block font-medium text-zinc-600">Name</label>
              <input value={form.name || ''} onChange={(e) => setForm({ ...form, name: e.target.value })} className="tf-input px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-zinc-600">Tagline</label>
              <input value={form.tagline || ''} onChange={(e) => setForm({ ...form, tagline: e.target.value })} className="tf-input px-3 py-2 text-sm" />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-zinc-600">Address</label>
              <input value={form.address || ''} onChange={(e) => setForm({ ...form, address: e.target.value })} className="tf-input px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-zinc-600">Phone</label>
              <input value={form.phone || ''} onChange={(e) => setForm({ ...form, phone: e.target.value })} className="tf-input px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-zinc-600">Opening Hours</label>
              <input value={form.open_hours || ''} onChange={(e) => setForm({ ...form, open_hours: e.target.value })} className="tf-input px-3 py-2 text-sm" />
            </div>
          </div>
        </div>

        <div className="tf-card p-5">
          <h2 className="mb-4 text-sm font-semibold text-zinc-900">Payments, Tax &amp; Delivery</h2>
          <div className="grid gap-4 text-xs sm:grid-cols-3">
            <div>
              <label className="mb-1 block font-medium text-zinc-600">UPI ID</label>
              <input value={form.upi_id || ''} onChange={(e) => setForm({ ...form, upi_id: e.target.value })} placeholder="name@okaxis" className="tf-input px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-zinc-600">UPI Display Name</label>
              <input value={form.upi_name || ''} onChange={(e) => setForm({ ...form, upi_name: e.target.value })} className="tf-input px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-zinc-600">Monthly Target ({form.currency_symbol})</label>
              <input type="number" value={form.monthly_target || 0} onChange={(e) => setForm({ ...form, monthly_target: Number(e.target.value) })} className="tf-input px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-zinc-600">Tax Rate (%)</label>
              <input type="number" step="0.1" value={form.tax_rate ?? 5} onChange={(e) => setForm({ ...form, tax_rate: Number(e.target.value) })} className="tf-input px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-zinc-600">Service Charge (%)</label>
              <input type="number" step="0.1" value={form.service_charge_rate ?? 0} onChange={(e) => setForm({ ...form, service_charge_rate: Number(e.target.value) })} className="tf-input px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-zinc-600">Delivery Fee ({form.currency_symbol})</label>
              <input type="number" value={form.delivery_fee ?? 0} onChange={(e) => setForm({ ...form, delivery_fee: Number(e.target.value) })} className="tf-input px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-zinc-600">Free Delivery Min ({form.currency_symbol})</label>
              <input type="number" value={form.free_delivery_min ?? 0} onChange={(e) => setForm({ ...form, free_delivery_min: Number(e.target.value) })} className="tf-input px-3 py-2 text-sm" />
            </div>
            <label className="flex items-center gap-2 self-end pb-2 font-medium text-zinc-700 sm:col-span-2">
              <input type="checkbox" checked={!!form.split_tax} onChange={(e) => setForm({ ...form, split_tax: e.target.checked ? 1 : 0 })} className="accent-[#b84323]" />
              Split GST into CGST + SGST on printed receipts
            </label>
          </div>
          <button type="submit" className="tf-btn-primary mt-5 px-4 py-2 text-xs">
            <Save className="h-3.5 w-3.5" /> Save Settings
          </button>
        </div>
      </form>

      <div className="tf-card p-5">
        <div className="mb-3">
          <h2 className="text-sm font-semibold text-zinc-900">Package</h2>
          <p className="text-xs text-zinc-500">Switch between packages anytime to enable or hide modules.</p>
        </div>
        <div className="grid gap-3 md:grid-cols-3">
          {PLANS.map((p) => {
            const active = (form.plan || 'starter') === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={async () => {
                  const res = await apiFetch('/api/admin/settings', { method: 'PATCH', body: { plan: p.id } });
                  setForm(res.restaurant);
                  updateRestaurant(res.restaurant);
                  setSavedMsg(`Switched package to ${p.name}.`);
                  setTimeout(() => setSavedMsg(''), 3000);
                }}
                className={`flex flex-col rounded-lg border-2 p-4 text-left transition ${
                  active ? 'border-[#b84323] bg-[#fbf3f0]/40' : 'border-[#e4e1d9] hover:bg-[#faf9f6]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-zinc-900">{p.name}</span>
                  {active && <Check className="h-4 w-4 text-[#b84323]" />}
                </div>
                <p className="font-mono-num mt-1 text-base font-bold text-zinc-900">
                  {p.priceLabel}<span className="text-[11px] font-normal text-zinc-500">/mo</span>
                </p>
                <p className="mt-1 text-[11px] text-zinc-500">{p.shortDesc}</p>
                <ul className="mt-3 space-y-1 text-[11px] text-zinc-700">
                  {p.highlights.slice(0, 4).map((h) => (
                    <li key={h} className="flex items-start gap-1.5">
                      <Check className="mt-0.5 h-3 w-3 shrink-0 text-emerald-700" />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              </button>
            );
          })}
        </div>
      </div>

      <div className="tf-card p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#141715]">
              <HardDrive className="h-4 w-4 text-[#166534]" /> Offline Database &amp; Online QR Bridge
            </h2>
            <p className="text-xs text-[#6e7671]">Primary storage stays offline in local SQLite. Only customer QR URLs go online.</p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={flushSync} disabled={syncing} className="tf-btn-secondary px-3 py-1.5 text-xs">
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} /> Sync QR ({storage?.pendingSync || 0})
            </button>
            <button type="button" onClick={downloadBackup} className="tf-btn-dark px-3 py-1.5 text-xs">
              <Download className="h-3.5 w-3.5" /> Backup SQLite
            </button>
          </div>
        </div>
        <div className="grid gap-3 text-xs sm:grid-cols-2">
          <div className="rounded-lg border border-[#e4e1d9] bg-[#faf9f6] p-3">
            <p className="text-[11px] font-medium text-[#6e7671]">Local SQLite Database</p>
            <p className="font-mono-num mt-1 truncate font-medium text-[#141715]">{storage?.dbPath}</p>
            <p className="font-mono-num mt-1 text-[11px] text-[#6e7671]">
              Size: {((storage?.sizeBytes || 0) / 1024).toFixed(0)} KB · Backups stored: {storage?.backups?.length || 0}
            </p>
          </div>
          <div className="rounded-lg border border-[#e4e1d9] bg-[#faf9f6] p-3">
            <p className="text-[11px] font-medium text-[#6e7671]">Shop Wi-Fi URL (for kitchen/waiter tablets)</p>
            <p className="font-mono-num mt-1 font-semibold text-[#141715]">{storage?.lanUrls?.[0] || storage?.localUrl}</p>
            <p className="mt-1 text-[11px] text-[#6e7671]">Works offline across local Wi-Fi</p>
          </div>
          <div className="sm:col-span-2">
            <label className="tf-label flex items-center gap-1.5">
              <Globe className="h-3.5 w-3.5 text-[#b84323]" /> Public Online QR Base URL (optional)
            </label>
            <div className="flex gap-2">
              <input
                value={form.public_qr_url || ''}
                onChange={(e) => setForm({ ...form, public_qr_url: e.target.value })}
                placeholder="https://menu.yourshop.com (leave blank to use current host)"
                className="tf-input px-3 py-2 text-sm"
              />
              <button type="button" onClick={saveSettings} className="tf-btn-primary shrink-0 px-4 py-2 text-xs">
                Apply URL
              </button>
            </div>
            <p className="mt-1 text-[11px] text-[#6e7671]">
              Every QR code in QR Codes &amp; Payment QR links will use this online address when set.
            </p>
          </div>
        </div>
      </div>

      <div className="tf-card p-5">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-900">
          <Users className="h-4 w-4 text-zinc-500" /> Staff
        </h2>
        {!planHasFeature(form.plan, 'staff') ? (
          <div className="flex items-center gap-2 rounded-lg border border-dashed border-[#cfcac0] bg-[#faf9f6] p-4 text-xs text-[#6e7671]">
            <Lock className="h-4 w-4 shrink-0" />
            Multi-staff accounts and role switching require the <strong>Table Orders</strong> or <strong>Full Suite</strong> package.
          </div>
        ) : (
        <>
        <form onSubmit={addStaff} className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-5">
          <input required placeholder="Name" value={newStaff.name} onChange={(e) => setNewStaff({ ...newStaff, name: e.target.value })} className="tf-input px-3 py-1.5 text-xs" />
          <input required type="email" placeholder="Email" value={newStaff.email} onChange={(e) => setNewStaff({ ...newStaff, email: e.target.value })} className="tf-input px-3 py-1.5 text-xs" />
          <select value={newStaff.role} onChange={(e) => setNewStaff({ ...newStaff, role: e.target.value })} className="tf-input px-2 py-1.5 text-xs">
            <option value="manager">Manager</option>
            <option value="kitchen">Kitchen</option>
            <option value="waiter">Waiter</option>
            <option value="cashier">Cashier</option>
          </select>
          <input placeholder="PIN" value={newStaff.pin} onChange={(e) => setNewStaff({ ...newStaff, pin: e.target.value })} className="tf-input px-3 py-1.5 text-xs" />
          <button type="submit" className="tf-btn-dark py-1.5 text-xs"><Plus className="h-3.5 w-3.5" /> Add</button>
        </form>
        <div className="divide-y divide-zinc-100">
          {staff.map((s) => (
            <div key={s.id} className="flex items-center justify-between py-2.5 text-xs">
              <div>
                <p className="font-semibold text-zinc-900">{s.name}</p>
                <p className="text-zinc-400">{s.email}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className="rounded-md bg-zinc-100 px-2 py-0.5 text-[10px] font-semibold uppercase text-zinc-700">{s.role}</span>
                <span className="font-mono-num text-zinc-400">PIN {s.pin}</span>
                <button onClick={() => removeStaff(s.id)} className="text-zinc-400 hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            </div>
          ))}
        </div>
        </>
        )}
      </div>
    </div>
  );
}
