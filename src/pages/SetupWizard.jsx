import React, { useState, useEffect, useRef } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowRight, Check, HardDrive, Globe, ShieldCheck } from 'lucide-react';
import { apiFetch, setToken } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { PLANS } from '../lib/plans.js';
import { setPublicQrBaseUrl } from '../lib/qr.js';

const COMMON_WEAK_PINS = new Set([
  '0000', '1111', '2222', '3333', '4444', '5555', '6666', '7777', '8888', '9999',
  '1234', '4321', '1212', '2580', '0852', '1000', '2000', '123456', '654321', '000000', '111111',
]);

let turnstileScriptPromise;

function loadTurnstile() {
  if (window.turnstile) return Promise.resolve();
  if (!turnstileScriptPromise) {
    turnstileScriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
      script.async = true;
      script.defer = true;
      script.onload = resolve;
      script.onerror = () => reject(new Error('Could not load the anti-abuse verification service.'));
      document.head.appendChild(script);
    });
  }
  return turnstileScriptPromise;
}

function TurnstileChallenge({ siteKey, onToken }) {
  const containerRef = useRef(null);
  const onTokenRef = useRef(onToken);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    onTokenRef.current = onToken;
  }, [onToken]);

  useEffect(() => {
    let active = true;
    let widgetId;
    loadTurnstile().then(() => {
      if (!active || !containerRef.current) return;
      widgetId = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        action: 'tableflow-provision',
        callback: (token) => onTokenRef.current(token),
        'expired-callback': () => onTokenRef.current(''),
        'error-callback': () => onTokenRef.current(''),
      });
    }).catch(() => {
      if (active) setLoadError(true);
      onTokenRef.current('');
    });

    return () => {
      active = false;
      if (widgetId && window.turnstile) window.turnstile.remove(widgetId);
      onTokenRef.current('');
    };
  }, [siteKey]);

  return (
    <div>
      <div ref={containerRef} className="min-h-[65px]" />
      {loadError && <p role="alert" className="text-xs text-red-700">Verification could not load. Check the internet connection or continue with local-only setup.</p>}
    </div>
  );
}

export default function SetupWizard() {
  const navigate = useNavigate();
  const { refreshAuth } = useAuth();
  const [step, setStep] = useState(1);
  const [storage, setStorage] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [recoveryCodes, setRecoveryCodes] = useState([]);
  const [cloudStatus, setCloudStatus] = useState(null);
  const [turnstileToken, setTurnstileToken] = useState('');
  const turnstileSiteKey = import.meta.env.VITE_TURNSTILE_SITE_KEY || '';
  const [form, setForm] = useState({
    restaurantName: '',
    address: '',
    phone: '',
    businessEmail: '',
    openTime: '10:00',
    closeTime: '22:30',
    enforceHours: true,
    currencySymbol: '₹',
    taxRate: 5,
    taxLabel: 'GST',
    gstin: '',
    gstType: 'unregistered',
    upiId: '',
    upiName: '',
    ownerName: '',
    email: '',
    password: '',
    passwordConfirm: '',
    ownerPin: '',
    ownerPinConfirm: '',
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
      const { passwordConfirm, ownerPin, ownerPinConfirm, ...setupForm } = form;
      const res = await apiFetch('/api/setup/initialize', {
        method: 'POST',
        body: { ...setupForm, pin: ownerPin, turnstileToken },
      });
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
      const res = await apiFetch('/api/setup/provision-cloud', { method: 'POST', body: { turnstileToken } });
      setCloudStatus({ phase: 'success', ...res });
    } catch (err) {
      setCloudStatus({ phase: 'failed', error: err.message });
    } finally {
      setTurnstileToken('');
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
              {turnstileSiteKey && (
                <div className="mt-3">
                  <p className="mb-1 text-xs">Verify before retrying online setup:</p>
                  <TurnstileChallenge siteKey={turnstileSiteKey} onToken={setTurnstileToken} />
                </div>
              )}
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
                  <input type="tel" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+91…" className="tf-input px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="tf-label">Business Email</label>
                  <input type="email" value={form.businessEmail} onChange={(e) => setForm({ ...form, businessEmail: e.target.value })} placeholder="Contact email customers can use" className="tf-input px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="tf-label">Opening Time</label>
                  <input type="time" value={form.openTime} onChange={(e) => setForm({ ...form, openTime: e.target.value })} className="tf-input px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="tf-label">Closing Time</label>
                  <input type="time" value={form.closeTime} onChange={(e) => setForm({ ...form, closeTime: e.target.value })} className="tf-input px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="tf-label">Owner Name *</label>
                  <input required value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} placeholder="Full name" className="tf-input px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="tf-label">Owner Email *</label>
                  <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="owner@shop.com" className="tf-input px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="tf-label">Admin Password (6+ chars) *</label>
                  <input required type="password" minLength={6} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="tf-input px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="tf-label">Confirm Password *</label>
                  <input required type="password" minLength={6} autoComplete="new-password" value={form.passwordConfirm} onChange={(e) => setForm({ ...form, passwordConfirm: e.target.value })} className="tf-input px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="tf-label">Owner POS PIN (4–6 digits) *</label>
                  <input required type="password" inputMode="numeric" pattern="[0-9]{4,6}" maxLength={6} value={form.ownerPin} onChange={(e) => setForm({ ...form, ownerPin: e.target.value.replace(/\D/g, '').slice(0, 6) })} className="tf-input px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="tf-label">Confirm Owner PIN *</label>
                  <input required type="password" inputMode="numeric" pattern="[0-9]{4,6}" maxLength={6} value={form.ownerPinConfirm} onChange={(e) => setForm({ ...form, ownerPinConfirm: e.target.value.replace(/\D/g, '').slice(0, 6) })} className="tf-input px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="tf-label">Tax Rate (%)</label>
                  <input type="number" min={0} max={100} step="0.1" value={form.taxRate} onChange={(e) => setForm({ ...form, taxRate: Number(e.target.value) })} className="tf-input px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="tf-label">Tax Label</label>
                  <input value={form.taxLabel} onChange={(e) => setForm({ ...form, taxLabel: e.target.value })} placeholder="GST" className="tf-input px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="tf-label">GST Registration</label>
                  <select value={form.gstType} onChange={(e) => setForm({ ...form, gstType: e.target.value })} className="tf-input px-3 py-2 text-sm">
                    <option value="unregistered">Unregistered</option>
                    <option value="regular">Regular GST</option>
                    <option value="composition">Composition Scheme</option>
                  </select>
                </div>
                <div>
                  <label className="tf-label">GSTIN {form.gstType !== 'unregistered' ? '*' : '(optional)'}</label>
                  <input required={form.gstType !== 'unregistered'} value={form.gstin} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} maxLength={15} placeholder="32ABCDE1234F1Z5" className="tf-input font-mono-num px-3 py-2 text-sm uppercase" />
                </div>
                <div>
                  <label className="tf-label">UPI ID (for every payment QR)</label>
                  <input value={form.upiId} onChange={(e) => setForm({ ...form, upiId: e.target.value.trim() })} placeholder="shopname@okaxis" className="tf-input px-3 py-2 text-sm" />
                </div>
                <div>
                  <label className="tf-label">UPI Display Name</label>
                  <input value={form.upiName} onChange={(e) => setForm({ ...form, upiName: e.target.value })} placeholder={form.restaurantName || 'Name shown in UPI app'} className="tf-input px-3 py-2 text-sm" />
                </div>
                <p className="sm:col-span-2 rounded-lg border border-indigo-100 bg-indigo-50 px-3 py-2 text-xs text-indigo-900">
                  Every bill QR, payment QR, and customer payment page will use this UPI ID. Leave it blank if you do not accept UPI yet.
                </p>
                <div>
                  <label className="tf-label">Initial Table Count</label>
                  <input type="number" min={1} max={40} value={form.tableCount} onChange={(e) => setForm({ ...form, tableCount: Number(e.target.value) })} className="tf-input px-3 py-2 text-sm" />
                </div>
              </div>
              <label className="flex items-center gap-2 text-xs font-medium text-zinc-700">
                <input type="checkbox" checked={form.enforceHours} onChange={(e) => setForm({ ...form, enforceHours: e.target.checked })} className="accent-[#d9480f]" />
                Limit public orders to these opening hours
              </label>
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
                    if (form.password !== form.passwordConfirm) {
                      setError('The password entries do not match.');
                      return;
                    }
                    if (!/^\d{4,6}$/.test(form.ownerPin) || form.ownerPin !== form.ownerPinConfirm || COMMON_WEAK_PINS.has(form.ownerPin) || /^(\d)\1+$/.test(form.ownerPin)) {
                      setError('Enter matching 4–6 digit PINs. Avoid common or repeated sequences.');
                      return;
                    }
                    if (form.upiId.trim() && !/^[^\s@]+@[^\s@]+$/.test(form.upiId.trim())) {
                      setError('Enter a valid UPI ID in name@bank format.');
                      return;
                    }
                    if (form.gstType !== 'unregistered' && !/^\d{2}[A-Z]{5}\d{4}[A-Z][A-Z\d]Z[A-Z\d]$/.test(form.gstin.trim().toUpperCase())) {
                      setError('Enter a valid 15-character GSTIN or choose Unregistered.');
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

              <section aria-label="Review business details" className="rounded-xl border border-[#d8dced] bg-white p-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-[#344054]">Review your business setup</h3>
                <dl className="mt-3 grid gap-x-5 gap-y-3 text-xs sm:grid-cols-2">
                  <div>
                    <dt className="text-[#667085]">Restaurant</dt>
                    <dd className="mt-0.5 font-semibold text-[#18202f]">{form.restaurantName}</dd>
                  </div>
                  <div>
                    <dt className="text-[#667085]">Owner account</dt>
                    <dd className="mt-0.5 font-semibold text-[#18202f]">{form.ownerName} · {form.email}</dd>
                  </div>
                  <div>
                    <dt className="text-[#667085]">Business contact</dt>
                    <dd className="mt-0.5 font-semibold text-[#18202f]">{form.phone || 'Phone not provided'} · {form.businessEmail || 'Business email not provided'}</dd>
                  </div>
                  <div>
                    <dt className="text-[#667085]">GST</dt>
                    <dd className="mt-0.5 font-semibold text-[#18202f]">{form.gstType === 'unregistered' ? 'Unregistered' : `${form.gstType === 'composition' ? 'Composition' : 'Regular'} · ${form.gstin}`}</dd>
                  </div>
                  <div>
                    <dt className="text-[#667085]">Business hours · {form.enforceHours ? 'enforced online' : 'display only'}</dt>
                    <dd className="mt-0.5 font-semibold text-[#18202f]">{form.openTime} – {form.closeTime}</dd>
                  </div>
                  <div>
                    <dt className="text-[#667085]">Payment QR destination</dt>
                    <dd className="mt-0.5 font-semibold text-[#18202f]">{form.upiId || 'UPI not configured'}{form.upiId && ` · ${form.upiName || form.restaurantName}`}</dd>
                  </div>
                </dl>
              </section>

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

              {turnstileSiteKey ? (
                <div className="rounded-xl border border-[#e5e3dc] bg-white p-4">
                  <p className="mb-2 text-xs font-medium text-[#344054]">Verify online tenant setup</p>
                  <TurnstileChallenge siteKey={turnstileSiteKey} onToken={setTurnstileToken} />
                </div>
              ) : (
                <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                  Online setup verification is not configured in this build. You can continue with local-only setup and configure online services later.
                </p>
              )}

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
