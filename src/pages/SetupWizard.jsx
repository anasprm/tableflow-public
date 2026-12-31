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
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [cloudStatus, setCloudStatus] = useState(null);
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
    setCloudStatus({ phase: 'setting' });
    try {
      const res = await apiFetch('/api/setup/initialize', { method: 'POST', body: form });
      setToken(res.token);
      if (form.publicQrUrl) setPublicQrBaseUrl(form.publicQrUrl);
      await refreshAuth();
      setRecoveryCodes(res.recoveryCodes || []);
      setCloudStatus(res.cloudProvision?.ok ? { phase: 'success', ...res.cloudProvision } : { phase: 'failed', error: res.cloudProvision?.error || 'Cloud setup failed.' });
    } catch (err) {
      setError(err.message);
      setCloudStatus({ phase: 'failed', error: err.message });
    } finally {
      setSubmitting(false);
    }
  };

  const retryCloud = async () => {
    setCloudStatus({ phase: 'setting' });
    try {
      const res = await apiFetch('/api/setup/provision-cloud', { method: 'POST' });
      setCloudStatus({ phase: 'success', ...res });
    } catch (err) {
      setCloudStatus({ phase: 'failed', error: err.message });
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

  if (recoveryCodes.length > 0) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f7fb] p-4">
        <div className="tf-card-elevated w-full max-w-lg p-8">
          <h1 className="text-2xl font-bold tracking-tight text-zinc-950">Save offline recovery codes</h1>
          <p className="mt-2 text-sm text-zinc-600">No external email is configured. Store these one-time codes offline; they are your only password recovery method.</p>
          <div className="mt-5 grid grid-cols-2 gap-2">
            {recoveryCodes.map((code) => <code key={code} className="rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-center text-sm font-bold tracking-widest text-violet-900">{code}</code>)}
          </div>
          {cloudStatus?.phase === 'setting' && <p className="mt-5 rounded-lg border border-violet-200 bg-violet-50 p-3 text-sm font-medium text-violet-900">Setting up online storefront…</p>}
          {cloudStatus?.phase === 'failed' && (
            <div className="mt-5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
              <p className="font-semibold">Online storefront setup failed.</p>
              <p className="mt-1 text-xs">{cloudStatus.error}</p>
              <div className="mt-3 flex gap-2">
                <button type="button" onClick={retryCloud} className="tf-btn-dark px-3 py-2 text-xs">Retry cloud setup</button>
                <button type="button" onClick={() => navigate('/app')} className="tf-btn-secondary px-3 py-2 text-xs">Continue local-only</button>
              </div>
            </div>
          )}
          {cloudStatus?.phase === 'success' && (
            <p className="mt-5 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm font-medium text-emerald-900">
              Online storefront ready: <a className="underline" href={`${cloudStatus.publicUrl}/menu/${cloudStatus.slug}`} target="_blank" rel="noreferrer">{cloudStatus.publicUrl}/menu/{cloudStatus.slug}</a>
            </p>
          )}
          <button onClick={() => navigate('/app')} className="tf-btn-primary mt-6 w-full py-2.5 text-sm">I saved them — open workspace <ArrowRight className="h-4 w-4" /></button>
        </div>
      </div>
    );
  }

  return (
    <main className="grid min-h-screen bg-[#f5f7fb] lg:grid-cols-[.85fr_1.15fr]">
      <div className="hidden min-h-screen flex-col justify-between bg-[#18202f] p-10 text-white lg:flex">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-sm font-bold text-[#18202f]">TF</span>
          <span className="text-lg font-bold tracking-tight">TableFlow</span>
        </div>
        <div className="max-w-lg">
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.16em] text-[#aaa5ff]">One-click client setup</p>
          <h1 className="text-4xl font-bold leading-[1.08] tracking-tight">Your local POS and online storefront, configured together.</h1>
          <p className="mt-5 text-base leading-relaxed text-slate-300">The setup wizard creates the local database, owner account, tables, public tenant, relay secret, and backup secret.</p>
        </div>
        <p className="text-xs text-slate-400">Local-first · Free public setup · Offline recovery</p>
      </div>
      <div className="flex min-h-screen items-center justify-center p-5 sm:p-8">
      <div className="mx-auto w-full max-w-2xl">
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#635bdb] text-xs font-bold text-white">TF</span>
            <div>
              <h1 className="text-base font-bold tracking-tight text-[#141618]">TableFlow First-Run Setup</h1>
              <p className="text-xs text-[#636b73]">Offline SQLite primary storage + optional online QR URL</p>
            </div>
          </div>
          <span className="font-mono-num rounded-md border border-[#e5e3dc] bg-white px-2.5 py-1 text-xs font-medium text-[#495057]">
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
                  ? 'border-[#171a1c] bg-[#171a1c] text-white'
                  : step > idx + 1
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-[#e5e3dc] bg-white text-[#636b73]'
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
              <h2 className="text-sm font-semibold text-[#141618]">Shop Details &amp; Owner Account</h2>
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
              <div className="flex items-center justify-between border-t border-[#efede8] pt-4">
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
              <h2 className="text-sm font-semibold text-[#141618]">Select Shop Package</h2>
              <div className="grid gap-3 md:grid-cols-3">
                {PLANS.filter((p) => p.id === 'starter').map((p) => {
                  const selected = form.plan === p.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => setForm({ ...form, plan: p.id })}
                      className={`flex flex-col rounded-xl border-2 p-4 text-left transition ${
                        selected ? 'border-[#d9480f] bg-[#fff4ee]/50' : 'border-[#e5e3dc] bg-white hover:bg-[#f5f4f0]'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-semibold text-[#141618]">{p.name}</span>
                        {selected && <Check className="h-4 w-4 text-[#d9480f]" />}
                      </div>
                      <p className="font-mono-num mt-1 text-base font-bold text-[#141618]">{p.priceLabel}<span className="text-xs font-normal text-zinc-600">/year</span></p>
                      <p className="mt-1 text-xs text-[#636b73]">{p.shortDesc}</p>
                      <ul className="mt-3 space-y-1 text-xs text-[#495057]">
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
              <p className="rounded-lg border border-violet-200 bg-violet-50 p-3 text-xs text-violet-900">
                Paid packages require an annual licence. First-run setup starts with Starter; activate Growth/Pro in Settings after setup.
              </p>
              <div className="flex items-center justify-between border-t border-[#efede8] pt-4">
                <button type="button" onClick={() => setStep(1)} className="tf-btn-secondary px-4 py-2 text-xs">Back</button>
                <button type="button" onClick={() => setStep(3)} className="tf-btn-dark px-5 py-2 text-xs">
                  Next: Offline Storage &amp; QR <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="space-y-4">
              <h2 className="text-sm font-semibold text-[#141618]">Offline Database &amp; Online QR Setup</h2>

              <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 text-xs">
                <div className="flex items-center gap-2 font-semibold text-emerald-900">
                  <HardDrive className="h-4 w-4" /> Primary Storage: Local Offline SQLite
                </div>
                <p className="mt-1 text-emerald-800">
                  All bills, invoices, orders, menu items, expenses, and backups stay on this computer. Billing and kitchen display work even with zero internet.
                </p>
                {storage?.dbPath && (
                  <p className="font-mono-num mt-2 truncate rounded bg-white px-2.5 py-1.5 text-xs text-[#141618]">
                    {storage.dbPath}
                  </p>
                )}
              </div>

              <div className="rounded-xl border border-[#e5e3dc] bg-[#f5f4f0] p-4 text-xs">
                <div className="flex items-center gap-2 font-semibold text-[#141618]">
                  <Globe className="h-4 w-4 text-[#d9480f]" /> Public Online URL for Customer QR Scans (Optional)
                </div>
                <p className="mt-1 text-[#636b73]">
                  Only QR menu/order links need internet access. Enter your Cloudflare Tunnel or custom domain URL (e.g. <code>https://menu.yourshop.com</code>), or leave blank for local shop Wi-Fi testing and configure later in Settings.
                </p>
                <input
                  value={form.publicQrUrl}
                  onChange={(e) => setForm({ ...form, publicQrUrl: e.target.value })}
                  placeholder="https://menu.yourshop.com"
                  className="tf-input mt-2.5 px-3 py-2 text-sm"
                />
                {storage?.lanUrls?.length > 0 && (
                  <p className="mt-2 text-xs text-[#636b73]">
                    Local LAN address for kitchen/waiter tablets: <span className="font-mono-num font-semibold text-[#141618]">{storage.lanUrls[0]}</span>
                  </p>
                )}
              </div>

              <div className="flex items-center gap-2 text-xs text-[#636b73]">
                <ShieldCheck className="h-4 w-4 text-[#166534]" />
                Automatic local database backups are saved on every startup.
              </div>

              <div className="flex items-center justify-between border-t border-[#efede8] pt-4">
                <button type="button" onClick={() => setStep(2)} className="tf-btn-secondary px-4 py-2 text-xs">Back</button>
                <button type="submit" disabled={submitting} className="tf-btn-primary px-6 py-2.5 text-sm disabled:opacity-60">
                  {submitting ? (cloudStatus?.phase === 'setting' ? 'Setting up online storefront…' : 'Setting up shop…') : 'Complete Setup & Open POS'}
                  <ArrowRight className="h-4 w-4" />
                </button>
              </div>
            </div>
          )}
        </form>
      </div>
      </div>
    </main>
  );
}
