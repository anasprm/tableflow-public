import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Check, HardDrive, Globe, ShieldCheck } from 'lucide-react';
import { apiFetch, setToken } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { PLANS } from '../lib/plans.js';
import { setPublicQrBaseUrl } from '../lib/qr.js';

export default function SetupWizard() {
  const navigate = useNavigate();
  const { refreshAuth } = useAuth();
  const [step, setStep] = useState(1);
  const [storage, setStorage] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    restaurantName: '',
    address: '',
    phone: '',
    openHours: '10:00 AM – 10:30 PM',
    currencySymbol: '₹',
    taxRate: 5,
    taxLabel: 'GST',
    upiId: '',
    ownerName: '',
    email: '',
    password: '',
    plan: 'starter',
    tableCount: 8,
    publicQrUrl: '',
  });

  useEffect(() => {
    apiFetch('/api/setup/status').then((s) => setStorage(s.storage)).catch(() => {});
  }, []);

  const finishSetup = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/setup/initialize', { method: 'POST', body: form });
      setToken(res.token);
      if (form.publicQrUrl) setPublicQrBaseUrl(form.publicQrUrl);
      await refreshAuth();
      navigate('/app');
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const loadDemoInstead = async () => {
    setSubmitting(true);
    try {
      const res = await apiFetch('/api/setup/load-demo', { method: 'POST' });
      setToken(res.token);
      await refreshAuth();
      navigate('/app');
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f6f5f1] px-4 py-10">
      <div className="mx-auto max-w-2xl">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-lg bg-[#122019] text-xs font-bold text-white">TF</span>
            <div>
              <h1 className="text-base font-bold tracking-tight text-[#141715]">TableFlow First-Run Setup</h1>
              <p className="text-xs text-[#6e7671]">Offline SQLite primary storage + optional online QR URL</p>
            </div>
          </div>
          <span className="font-mono-num rounded-md border border-[#e4e1d9] bg-white px-2.5 py-1 text-xs font-medium text-[#4a524d]">
            Step {step} of 3
          </span>
        </div>

        {/* Stepper */}
        <div className="mb-5 grid grid-cols-3 gap-2">
          {['1. Shop & Admin', '2. Package', '3. Offline DB & QR'].map((label, idx) => (
            <button
              key={label}
              type="button"
              onClick={() => idx + 1 <= step && setStep(idx + 1)}
              className={`rounded-lg border px-3 py-2 text-left text-xs font-semibold transition ${
                step === idx + 1
                  ? 'border-[#122019] bg-[#122019] text-white'
                  : step > idx + 1
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-[#e4e1d9] bg-white text-[#6e7671]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <form onSubmit={finishSetup} className="tf-card-elevated p-6">
          {error && (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">
              {error}
            </div>
          )}

          {step === 1 && (
            <div className="space-y-4">
              <h2 className="text-sm font-semibold text-[#141715]">Shop Details &amp; Owner Account</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <label className="tf-label">Restaurant / Shop Name *</label>
                  <input required value={form.restaurantName} onChange={(e) => setForm({ ...form, restaurantName: e.target.value })} placeholder="e.g. Paragon Cafe" className="tf-input px-3 py-2 text-sm" />
                </div>
                <div className="sm:col-span-2">
                  <label className="tf-label">Shop Address</label>
                  <input value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Street, city, pincode" className="tf-input px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="tf-label">Phone</label>
                  <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+91…" className="tf-input px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="tf-label">Opening Hours</label>
                  <input value={form.openHours} onChange={(e) => setForm({ ...form, openHours: e.target.value })} className="tf-input px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="tf-label">Owner Name *</label>
                  <input required value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} placeholder="Full name" className="tf-input px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="tf-label">UPI ID (for payment QR)</label>
                  <input value={form.upiId} onChange={(e) => setForm({ ...form, upiId: e.target.value })} placeholder="shopname@okaxis" className="tf-input px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="tf-label">Owner Email *</label>
                  <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="owner@shop.com" className="tf-input px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="tf-label">Admin Password (6+ chars) *</label>
                  <input required type="password" minLength={6} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="tf-input px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="tf-label">Tax Rate (%)</label>
                  <input type="number" step="0.1" value={form.taxRate} onChange={(e) => setForm({ ...form, taxRate: Number(e.target.value) })} className="tf-input px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="tf-label">Initial Table Count</label>
                  <input type="number" min={1} max={40} value={form.tableCount} onChange={(e) => setForm({ ...form, tableCount: Number(e.target.value) })} className="tf-input px-3 py-2 text-sm" />
                </div>
              </div>
              <div className="flex items-center justify-between border-t border-[#efede7] pt-4">
                <button type="button" onClick={loadDemoInstead} disabled={submitting} className="tf-btn-secondary px-3 py-2 text-xs">
                  Load Sample Demo Instead
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!form.restaurantName.trim() || !form.ownerName.trim() || !form.email.trim() || !form.password || form.password.length < 6) {
                      setError('Enter shop name, owner name, email, and a password of at least 6 characters.');
                      return;
                    }
                    setError('');
                    setStep(2);
                  }}
                  className="tf-btn-dark px-5 py-2 text-xs"
                >
                  Next: Choose Package <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {step === 2 && (
            <div className="space-y-4">
              <h2 className="text-sm font-semibold text-[#141715]">Select Shop Package</h2>
              <div className="grid gap-3 md:grid-cols-3">
                {PLANS.map((p) => {
                  const selected = form.plan === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setForm({ ...form, plan: p.id })}
                      className={`flex flex-col rounded-xl border-2 p-4 text-left transition ${
                        selected ? 'border-[#b84323] bg-[#fbf3f0]/50' : 'border-[#e4e1d9] bg-white hover:bg-[#faf9f6]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-[#141715]">{p.name}</span>
                        {selected && <Check className="h-4 w-4 text-[#b84323]" />}
                      </div>
                      <p className="font-mono-num mt-1 text-base font-bold text-[#141715]">{p.priceLabel}/mo</p>
                      <p className="mt-1 text-[11px] text-[#6e7671]">{p.shortDesc}</p>
                      <ul className="mt-3 space-y-1 text-[11px] text-[#4a524d]">
                        {p.highlights.map((h) => (
                          <li key={h} className="flex items-start gap-1.5">
                            <Check className="mt-0.5 h-3 w-3 shrink-0 text-[#166534]" />
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>
                    </button>
                  );
                })}
              </div>
              <div className="flex items-center justify-between border-t border-[#efede7] pt-4">
                <button type="button" onClick={() => setStep(1)} className="tf-btn-secondary px-4 py-2 text-xs">Back</button>
                <button type="button" onClick={() => setStep(3)} className="tf-btn-dark px-5 py-2 text-xs">
                  Next: Offline Storage &amp; QR <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <h2 className="text-sm font-semibold text-[#141715]">Offline Database &amp; Online QR Setup</h2>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs">
                <div className="flex items-center gap-2 font-semibold text-emerald-900">
                  <HardDrive className="h-4 w-4" /> Primary Storage: Local Offline SQLite
                </div>
                <p className="mt-1 text-emerald-800">
                  All bills, invoices, orders, menu items, expenses, and backups stay on this computer. Billing and kitchen display work even with zero internet.
                </p>
                {storage?.dbPath && (
                  <p className="font-mono-num mt-2 truncate rounded bg-white px-2.5 py-1.5 text-[11px] text-[#141715]">
                    {storage.dbPath}
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-[#e4e1d9] bg-[#faf9f6] p-4 text-xs">
                <div className="flex items-center gap-2 font-semibold text-[#141715]">
                  <Globe className="h-4 w-4 text-[#b84323]" /> Public Online URL for Customer QR Scans (Optional)
                </div>
                <p className="mt-1 text-[#6e7671]">
                  Only QR menu/order links need internet access. Enter your Cloudflare Tunnel or custom domain URL (e.g. <code>https://menu.yourshop.com</code>), or leave blank for local shop Wi-Fi testing and configure later in Settings.
                </p>
                <input
                  value={form.publicQrUrl}
                  onChange={(e) => setForm({ ...form, publicQrUrl: e.target.value })}
                  placeholder="https://menu.yourshop.com"
                  className="tf-input mt-2.5 px-3 py-2 text-sm"
                />
                {storage?.lanUrls?.length > 0 && (
                  <p className="mt-2 text-[11px] text-[#6e7671]">
                    Local LAN address for kitchen/waiter tablets: <span className="font-mono-num font-semibold text-[#141715]">{storage.lanUrls[0]}</span>
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 text-[11px] text-[#6e7671]">
                <ShieldCheck className="h-4 w-4 text-[#166534]" />
                Automatic local database backups are saved on every startup.
              </div>

              <div className="flex items-center justify-between border-t border-[#efede7] pt-4">
                <button type="button" onClick={() => setStep(2)} className="tf-btn-secondary px-4 py-2 text-xs">Back</button>
                <button type="submit" disabled={submitting} className="tf-btn-primary px-6 py-2.5 text-sm disabled:opacity-60">
                  {submitting ? 'Setting up shop…' : 'Complete Setup & Open POS'}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
