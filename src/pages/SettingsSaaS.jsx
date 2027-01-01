import React, { useState, useEffect } from 'react';
import { Save, Users, Plus, Trash2, Check, HardDrive, Globe, Download, RefreshCw, Lock } from 'lucide-react';
import { apiFetch, getToken } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { getPlanPrice, isSubscriptionExpired, PLANS, planHasFeature } from '../lib/plans.js';
import { setPublicQrBaseUrl } from '../lib/qr.js';
import CustomSelect from '../components/CustomSelect.jsx';
import { PremiumModal } from '../components/PremiumOverlay.jsx';

export default function SettingsSaaS() {
  const { restaurant, updateRestaurant } = useAuth();
  const subscriptionExpired = isSubscriptionExpired(restaurant);
  const [form, setForm] = useState(null);
  const [savedSnapshot, setSavedSnapshot] = useState('');
  const [activeSection, setActiveSection] = useState('profile');
  const [loadError, setLoadError] = useState('');
  const [staff, setStaff] = useState([]);
  const [savedMsg, setSavedMsg] = useState('');
  const [storage, setStorage] = useState(null);
  const [cloudBackupMsg, setCloudBackupMsg] = useState('');
  const [syncing, setSyncing] = useState(false);
  const [newStaff, setNewStaff] = useState({ name: '', email: '', role: 'waiter', pin: '' });
  const [staffConfirm, setStaffConfirm] = useState(null);
  const [unpaidScBills, setUnpaidScBills] = useState([]);
  const [planForm, setPlanForm] = useState({ plan: 'starter', billingCycle: 'annual', licenceKey: '', error: '', busy: false });
  const [subscription, setSubscription] = useState(null);
  const [auditLogs, setAuditLogs] = useState([]);
  const [upiPassword, setUpiPassword] = useState('');
  const [settingsError, setSettingsError] = useState('');
  const [mfaSecret, setMfaSecret] = useState('');
  const [mfaUri, setMfaUri] = useState('');
  const [mfaOtp, setMfaOtp] = useState('');
  const [mfaPassword, setMfaPassword] = useState('');
  const [mfaMessage, setMfaMessage] = useState('');
  const [printers, setPrinters] = useState([]);
  const [printJobs, setPrintJobs] = useState([]);
  const [printerMsg, setPrinterMsg] = useState('');
  const [newPrinter, setNewPrinter] = useState({ name: '', role: 'receipt', host: '', port: 9100, paper_width: 80, is_default: 1 });

  const loadPrinters = async () => {
    try {
      const [pRes, jRes] = await Promise.all([
        apiFetch('/api/admin/printers'),
        apiFetch('/api/admin/print/jobs'),
      ]);
      setPrinters(pRes.printers || []);
      setPrintJobs(jRes.jobs || []);
    } catch (err) {
      setPrinterMsg(err.message);
    }
  };

  const addPrinter = async (e) => {
    e.preventDefault();
    setPrinterMsg('');
    try {
      await apiFetch('/api/admin/printers', { method: 'POST', body: newPrinter });
      setNewPrinter({ name: '', role: 'receipt', host: '', port: 9100, paper_width: 80, is_default: 1 });
      setPrinterMsg('Printer saved.');
      loadPrinters();
    } catch (err) {
      setPrinterMsg(err.message);
    }
  };

  const testPrinter = async (id) => {
    setPrinterMsg('Sending test print…');
    try {
      const res = await apiFetch(`/api/admin/print/test/${id}`, { method: 'POST' });
      setPrinterMsg(`Test printed (${res.bytesSent} bytes).`);
    } catch (err) {
      setPrinterMsg(`Test failed (saved in queue): ${err.message}`);
    } finally {
      loadPrinters();
    }
  };

  const retryPrintJob = async (id) => {
    try {
      await apiFetch(`/api/admin/print/jobs/${id}/retry`, { method: 'POST' });
      setPrinterMsg('Retry printed successfully.');
    } catch (err) {
      setPrinterMsg(`Retry failed: ${err.message}`);
    } finally {
      loadPrinters();
    }
  };

  const load = async () => {
    setLoadError('');
    try {
      const [res, st, scRes] = await Promise.all([
        apiFetch('/api/admin/settings'),
        apiFetch('/api/admin/storage'),
        apiFetch('/api/admin/bills/unpaid-service-charge').catch(() => ({ bills: [] })),
      ]);
      setForm(res.restaurant);
      setSavedSnapshot(JSON.stringify(res.restaurant));
      setSubscription(res.subscription || null);
      setPlanForm((pf) => ({
        ...pf,
        plan: res.restaurant?.plan || 'starter',
        billingCycle: res.subscription?.billingCycle === 'monthly' ? 'monthly' : 'annual',
      }));
      setStaff(res.staff || []);
      setStorage(st);
      setUnpaidScBills(scRes.bills || []);
      setPublicQrBaseUrl(res.restaurant?.public_qr_url || '');
    } catch (err) {
      setLoadError(err.message || 'Unable to load settings.');
    }
  };

  useEffect(() => {
    load();
    if (!subscriptionExpired) loadPrinters();
  }, [subscriptionExpired]);

  const saveSettings = async (e) => {
    e?.preventDefault?.();
    setSettingsError('');
    try {
      const payload = upiPassword ? { ...form, currentPassword: upiPassword } : form;
      const res = await apiFetch('/api/admin/settings', { method: 'PATCH', body: payload });
      setForm(res.restaurant);
      updateRestaurant(res.restaurant);
      setUpiPassword('');
      setPublicQrBaseUrl(res.restaurant?.public_qr_url || '');
      setSavedMsg('Settings saved.');
      setTimeout(() => setSavedMsg(''), 3000);
      load();
    } catch (err) {
      setSettingsError(err.message);
    }
  };

  const loadAuditLogs = async () => {
    try {
      const res = await apiFetch('/api/admin/audit-logs');
      setAuditLogs(res.logs || []);
    } catch (err) {
      setSettingsError(err.message);
    }
  };

  const setupMfa = async () => {
    try {
      const res = await apiFetch('/api/auth/totp/setup', { method: 'POST' });
      setMfaSecret(res.secret);
      setMfaUri(res.uri);
      setMfaMessage('Add the secret to your authenticator app, then enter the 6-digit code.');
    } catch (err) {
      setMfaMessage(err.message);
    }
  };
  const enableMfa = async () => {
    try {
      await apiFetch('/api/auth/totp/enable', { method: 'POST', body: { secret: mfaSecret, otp: mfaOtp } });
      setMfaSecret('');
      setMfaUri('');
      setMfaOtp('');
      setMfaMessage('Authenticator MFA enabled.');
    } catch (err) {
      setMfaMessage(err.message);
    }
  };
  const disableMfa = async () => {
    try {
      await apiFetch('/api/auth/totp/disable', { method: 'POST', body: { password: mfaPassword } });
      setMfaPassword('');
      setMfaMessage('Authenticator MFA disabled.');
    } catch (err) {
      setMfaMessage(err.message);
    }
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

  const cloudBackup = async () => {
    setCloudBackupMsg('Uploading backup chunks…');
    try {
      const res = await apiFetch('/api/admin/cloud-backup', { method: 'POST' });
      setCloudBackupMsg(`Cloud backup complete · ${res.filename} · ${res.chunks} chunks`);
    } catch (err) {
      setCloudBackupMsg(err.message);
    }
  };

  const cloudRestore = async () => {
    setCloudBackupMsg('Downloading latest cloud backup for manual restore…');
    try {
      const res = await fetch('/api/admin/cloud-backup/restore', {
        method: 'POST',
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(body.error || 'Cloud backup download failed.');
      }
      const blob = await res.blob();
      const disposition = res.headers.get('content-disposition') || '';
      const filename = disposition.match(/filename="([^"]+)"/)?.[1] || `hostmesh-cloud-restore-${new Date().toISOString().slice(0, 10)}.sqlite`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
      setCloudBackupMsg('Latest cloud backup downloaded. To restore: stop HostMesh, keep a copy of the current tableflow.sqlite, replace it with the downloaded file, then restart.');
    } catch (err) {
      setCloudBackupMsg(err.message);
    }
  };

  const flushSync = async () => {
    setSyncing(true);
    setSettingsError('');
    try {
      const result = await apiFetch('/api/admin/sync/flush', { method: 'POST' });
      setSavedMsg(`QR sync complete (${result.synced} item${result.synced === 1 ? '' : 's'} synced, mode: ${result.mode}).`);
      setTimeout(() => setSavedMsg(''), 3500);
      load();
    } catch (err) {
      setSettingsError(err.message);
    } finally {
      setSyncing(false);
    }
  };

  const addStaff = async (e) => {
    e.preventDefault();
    setSettingsError('');
    try {
      await apiFetch('/api/admin/staff', { method: 'POST', body: newStaff });
      setNewStaff({ name: '', email: '', role: 'waiter', pin: '' });
      setSavedMsg('Staff member added.');
      setTimeout(() => setSavedMsg(''), 3000);
      load();
    } catch (err) {
      setSettingsError(err.message);
    }
  };

  const removeStaff = async (member) => {
    setStaffConfirm(member);
  };

  const confirmRemoveStaff = async () => {
    const member = staffConfirm;
    if (!member) return;
    try {
      await apiFetch(`/api/admin/staff/${member.id}`, { method: 'DELETE' });
      setStaffConfirm(null);
      load();
    } catch (err) {
      setSettingsError(err.message);
    }
  };

  const isDirty = Boolean(form && savedSnapshot && JSON.stringify(form) !== savedSnapshot);
  const currentBillingCycle = subscription?.billingCycle || form?.billing_cycle || 'annual';
  const isCurrentSubscription = planForm.plan === (form?.plan || 'starter') && planForm.billingCycle === currentBillingCycle;

  useEffect(() => {
    if (!isDirty) return;
    const onUnload = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', onUnload);
    return () => window.removeEventListener('beforeunload', onUnload);
  }, [isDirty]);

  if (loadError) {
    return (
      <div className="mx-auto max-w-2xl p-6">
        <div className="tf-card border-amber-300 bg-amber-50 p-5 text-sm text-amber-950">
          <p className="font-semibold">Settings unavailable</p>
          <p className="mt-1 text-xs">{loadError}</p>
        </div>
      </div>
    );
  }
  if (!form) return <div className="p-8 text-sm text-zinc-500">Loading settings…</div>;

  return (
    <div className="tf-page-shell mx-auto max-w-7xl space-y-5 p-4 lg:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#635bdb]">Workspace control</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#18202f]">Settings</h1>
          <p className="mt-1 text-sm text-[#667085]">Profile, tax, hours, backups, staff, printers, and audit logs.</p>
        </div>
        {isDirty && (
          <span className="rounded-md border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-950">
            Unsaved changes — click Save Settings
          </span>
        )}
      </div>

      {/* Section Tabs (Section 4.12) */}
      <nav aria-label="Settings sections" className="tf-segment-control no-scrollbar flex gap-1 overflow-x-auto rounded-xl border border-[#e2e5ec] bg-white p-1.5 shadow-sm">
        {[
          ['profile', 'Profile'],
          ['tax', 'Tax & Hours'],
          ['licence', 'Licence'],
          ['backup', 'Network & Backup'],
          ['staff', 'Staff'],
          ['printers', 'Printers'],
          ['audit', 'Audit Log'],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            aria-pressed={activeSection === id}
            onClick={() => {
              setActiveSection(id);
              const el = document.getElementById(`settings-${id}`);
              if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
            className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
              activeSection === id ? 'bg-[#635bdb] text-white shadow-sm' : 'text-[#667085] hover:bg-[#f2f3f7] hover:text-[#18202f]'
            }`}
          >
            {label}
          </button>
        ))}
      </nav>

      {savedMsg && <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-medium text-emerald-800">{savedMsg}</div>}

      <form onSubmit={saveSettings} className="space-y-5">
        <div id="settings-profile" className="tf-card scroll-mt-16 p-5">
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
              <label className="mb-1 block font-medium text-zinc-600">Public Business Email</label>
              <input type="email" value={form.business_email || ''} onChange={(e) => setForm({ ...form, business_email: e.target.value })} className="tf-input px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-zinc-600">Generated Opening Hours</label>
              <input
                value={form.open_time && form.close_time ? `${form.open_time} – ${form.close_time}` : (form.open_hours || '')}
                readOnly
                className="tf-input px-3 py-2 text-sm"
              />
            </div>
          </div>
        </div>

        <div id="settings-tax" className="tf-card scroll-mt-16 p-5">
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
              <label className="mb-1 block font-medium text-zinc-700">Optional Service Charge (%)</label>
              <input type="number" step="0.1" value={form.service_charge_rate ?? 0} onChange={(e) => setForm({ ...form, service_charge_rate: Number(e.target.value) })} className="tf-input px-3 py-2 text-sm" />
              <p className="mt-1 text-xs text-zinc-500">Opt-in per bill only (0% default).</p>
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
              <input type="checkbox" checked={!!form.split_tax} onChange={(e) => setForm({ ...form, split_tax: e.target.checked ? 1 : 0 })} className="accent-[#d9480f]" />
              Split GST into CGST + SGST on printed receipts
            </label>
            <label className="flex items-center gap-2 self-end pb-2 font-medium text-zinc-700 sm:col-span-2">
              <input type="checkbox" checked={Number(form.round_off_enabled ?? 1) === 1} onChange={(e) => setForm({ ...form, round_off_enabled: e.target.checked ? 1 : 0 })} className="accent-[#d9480f]" />
              Round bill totals to nearest {form.currency_symbol || '₹'}1 (shown as Round-off line)
            </label>
            <div>
              <label className="mb-1 block font-medium text-zinc-700">GSTIN (optional)</label>
              <input value={form.gstin || ''} onChange={(e) => setForm({ ...form, gstin: e.target.value.toUpperCase() })} placeholder="32ABCDE1234F1Z5" className="tf-input font-mono-num px-3 py-2 text-sm uppercase" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-zinc-700">GST Registration</label>
              <CustomSelect
                ariaLabel="GST Registration"
                value={form.gst_type || 'regular'}
                onChange={(val) => setForm({ ...form, gst_type: val })}
                className="w-full"
                buttonClassName="h-[38px]"
                options={[
                  { value: 'regular', label: 'Regular GST' },
                  { value: 'composition', label: 'Composition Scheme' },
                  { value: 'unregistered', label: 'Unregistered' },
                ]}
              />
            </div>
            <div>
              <label className="mb-1 block font-medium text-zinc-700">Opening Time (IST)</label>
              <input type="time" value={form.open_time || '11:30'} onChange={(e) => setForm({ ...form, open_time: e.target.value })} className="tf-input px-3 py-2 text-sm" />
            </div>
            <div>
              <label className="mb-1 block font-medium text-zinc-700">Closing Time (IST)</label>
              <input type="time" value={form.close_time || '23:00'} onChange={(e) => setForm({ ...form, close_time: e.target.value })} className="tf-input px-3 py-2 text-sm" />
            </div>
            <label className="flex items-center gap-2 self-end pb-2 font-medium text-zinc-700">
              <input type="checkbox" checked={Number(form.enforce_hours ?? 1) === 1} onChange={(e) => setForm({ ...form, enforce_hours: e.target.checked ? 1 : 0 })} className="accent-[#d9480f]" />
              Block public orders outside hours
            </label>
            <div className="sm:col-span-2">
              <label className="mb-1 block font-medium text-zinc-700">Owner password (required only when changing UPI ID)</label>
              <input type="password" value={upiPassword} onChange={(e) => setUpiPassword(e.target.value)} placeholder="Leave blank if UPI ID unchanged" className="tf-input px-3 py-2 text-sm" />
            </div>
          </div>
          {settingsError && <p className="mt-3 text-xs font-medium text-red-700">{settingsError}</p>}
          <button type="submit" className="tf-btn-primary mt-5 px-4 py-2 text-xs">
            <Save className="h-3.5 w-3.5" /> Save Settings
          </button>
        </div>
      </form>

      <div id="settings-licence" className="tf-card scroll-mt-16 p-5">
        <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">Subscription &amp; Licence</h2>
            <p className="text-xs text-zinc-600">Choose a monthly or annual package for shop ID #{form?.id || restaurant?.id}. Payment is handled manually by HostMesh.</p>
            <p className="mt-1 text-xs text-zinc-600">Licence ID: <code className="font-mono-num select-all text-zinc-800">{form?.licence_id || restaurant?.licence_id || 'Not assigned'}</code></p>
          </div>
          {subscription && (
            <div className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
              subscription.state === 'expired'
                ? 'border-red-300 bg-red-50 text-red-800'
                : subscription.state === 'expiring_soon'
                  ? 'border-amber-300 bg-amber-50 text-amber-900'
                  : 'border-emerald-200 bg-emerald-50 text-emerald-800'
            }`}>
              <span className="font-semibold capitalize">{subscription.state.replace('_', ' ')}</span>
            {' · '}{subscription.billingCycle === 'trial' ? '14-day Trial' : subscription.billingCycle === 'monthly' ? 'Monthly' : 'Annual'}
              {subscription.expiresAt && (
                <> · Valid until <span className="font-mono-num font-semibold">{subscription.expiresAt}</span> ({Math.max(0, subscription.daysLeft)} days left)</>
              )}
            </div>
          )}
        </div>
        {subscription?.state === 'expired' && (
          <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            This subscription has expired. Restaurant operations are locked; Settings, licence activation, and backups remain available.
          </p>
        )}
        <label className="mb-3 block max-w-xs tf-label">
          Billing cycle
          <select
            value={planForm.billingCycle}
            onChange={(e) => setPlanForm((pf) => ({ ...pf, billingCycle: e.target.value, error: '' }))}
            className="tf-input mt-1.5 w-full px-3 py-2 text-sm"
          >
            <option value="monthly">Monthly</option>
            <option value="annual">Annual (2 months free)</option>
          </select>
        </label>
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
          {PLANS.map((p) => {
            const active = (form.plan || 'starter') === p.id;
            const selected = planForm.plan === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setPlanForm((pf) => ({ ...pf, plan: p.id, error: '' }))}
                className={`flex flex-col rounded-xl border-2 p-4 text-left transition ${
                  active
                    ? 'border-[#166534] bg-emerald-50/40'
                    : selected
                      ? 'border-[#d9480f] bg-[#fff4ee]/40'
                      : 'border-[#e5e3dc] hover:bg-[#f5f4f0]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-zinc-900">{p.name}</span>
                  {active ? (
                    <span className="rounded bg-emerald-100 px-1.5 py-0.5 text-xs font-semibold text-emerald-800">Active</span>
                  ) : (
                    selected && <Check className="h-4 w-4 text-[#d9480f]" />
                  )}
                </div>
                <p className="font-mono-num mt-1.5 text-xl font-bold text-zinc-950">
                  {getPlanPrice(p, planForm.billingCycle).label}<span className="text-xs font-medium text-zinc-600"> / {getPlanPrice(p, planForm.billingCycle).period}</span>
                </p>
                <p className="text-xs text-zinc-500">
                  {planForm.billingCycle === 'annual'
                    ? `≈ ${p.monthlyEquivalent} · ${p.annualSavings}`
                    : 'Manual monthly renewal'}
                </p>
                <p className="mt-1.5 text-xs text-zinc-600">{p.shortDesc}</p>
                <ul className="mt-3 space-y-1 text-xs text-zinc-700">
                  {p.highlights.slice(0, 4).map((h) => (
                    <li key={h} className="flex items-start gap-1.5">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-700" />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              </button>
            );
          })}
        </div>
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setPlanForm((pf) => ({ ...pf, busy: true, error: '' }));
            try {
              const res = await apiFetch('/api/admin/plan/activate', {
                method: 'POST',
                body: { plan: planForm.plan, billingCycle: planForm.billingCycle, licenceKey: planForm.licenceKey.trim() },
              });
              setForm(res.restaurant);
              setSavedSnapshot(JSON.stringify(res.restaurant));
              if (res.subscription) setSubscription(res.subscription);
              updateRestaurant(res.restaurant);
              setPlanForm((pf) => ({ ...pf, licenceKey: '', busy: false, error: res.warning || '' }));
              setSavedMsg(res.message || `Activated ${planForm.billingCycle} package: ${res.restaurant.plan}.`);
              setTimeout(() => setSavedMsg(''), 4000);
            } catch (err) {
              setPlanForm((pf) => ({ ...pf, busy: false, error: err.message }));
            }
          }}
          className="mt-4 flex flex-wrap items-end gap-2 rounded-xl border border-[#e5e3dc] bg-[#f5f4f0] p-3.5"
        >
          <div className="min-w-[240px] flex-1">
            <label className="tf-label">
              {isCurrentSubscription
                ? `Renew ${planForm.plan.toUpperCase()} · ${planForm.billingCycle}`
                : `Activate ${planForm.billingCycle} ${planForm.plan.toUpperCase()} package`}
            </label>
            <input
              required
              value={planForm.licenceKey}
              onChange={(e) => setPlanForm((pf) => ({ ...pf, licenceKey: e.target.value, error: '' }))}
              placeholder="Paste the signed licence key (case-sensitive)"
              className="tf-input font-mono-num px-3 py-2 text-xs"
            />
          </div>
          <button type="submit" disabled={planForm.busy} className="tf-btn-primary px-4 py-2 text-xs disabled:opacity-60">
            {planForm.busy
              ? 'Verifying…'
              : isCurrentSubscription
                ? `Renew ${planForm.billingCycle === 'monthly' ? 'Monthly' : 'Annual'} Plan`
                : `Activate ${planForm.billingCycle === 'monthly' ? 'Monthly' : 'Annual'} Package`}
          </button>
          {planForm.error && <p className="w-full text-xs font-medium text-red-700">{planForm.error}</p>}
        </form>
      </div>

      <div id="settings-backup" className="tf-card scroll-mt-16 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="flex items-center gap-2 text-sm font-semibold text-[#141618]">
              <HardDrive className="h-4 w-4 text-[#166534]" /> Offline Database &amp; Online QR Bridge
            </h2>
            <p className="text-xs text-[#636b73]">Primary storage stays offline in local SQLite. Only customer QR URLs go online.</p>
          </div>
          <div className="flex gap-2">
            <button type="button" onClick={flushSync} disabled={syncing} className="tf-btn-secondary px-3 py-1.5 text-xs">
              <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} /> Sync QR ({storage?.pendingSync || 0})
            </button>
            <button type="button" onClick={downloadBackup} className="tf-btn-dark px-3 py-1.5 text-xs">
              <Download className="h-3.5 w-3.5" /> Backup SQLite
            </button>
            <button type="button" onClick={cloudBackup} className="tf-btn-primary px-3 py-1.5 text-xs">
              <Globe className="h-3.5 w-3.5" /> Online Backup
            </button>
            <button type="button" onClick={cloudRestore} className="tf-btn-secondary px-3 py-1.5 text-xs">
              <RefreshCw className="h-3.5 w-3.5" /> Download Latest Backup
            </button>
          </div>
        </div>
        <div className="grid min-w-0 gap-3 text-xs sm:grid-cols-2">
          <div className="min-w-0 rounded-lg border border-[#e5e3dc] bg-[#f5f4f0] p-3">
            <p className="text-xs font-medium text-[#636b73]">Local SQLite Database</p>
            <p className="font-mono-num mt-1 break-all font-medium text-[#141618]">{storage?.dbPath}</p>
            <p className="font-mono-num mt-1 text-xs text-[#636b73]">
              Size: {((storage?.sizeBytes || 0) / 1024).toFixed(0)} KB · Backups stored: {storage?.backups?.length || 0}
            </p>
            <p className="mt-1 text-xs font-medium text-emerald-800">
              Last backup: {storage?.lastBackupAt ? new Date(storage.lastBackupAt).toLocaleString('en-IN') : 'None yet'}
            </p>
            {cloudBackupMsg && <p className="mt-2 text-xs font-medium text-violet-700">{cloudBackupMsg}</p>}
          </div>
          <div className="min-w-0 rounded-lg border border-[#e5e3dc] bg-[#f5f4f0] p-3">
            <p className="text-xs font-medium text-[#636b73]">Shop Wi-Fi URL (for kitchen/waiter tablets)</p>
            <p className="font-mono-num mt-1 font-semibold text-[#141618]">{storage?.lanUrls?.[0] || storage?.localUrl}</p>
            <p className="mt-1 text-xs text-[#636b73]">Works offline across local Wi-Fi</p>
          </div>
          <div className="min-w-0 sm:col-span-2">
            <label className="tf-label flex items-center gap-1.5">
              <Globe className="h-3.5 w-3.5 text-[#d9480f]" /> Public Online QR Base URL (optional)
            </label>
            <div className="flex min-w-0 gap-2">
              <input
                value={form.public_qr_url || ''}
                onChange={(e) => setForm({ ...form, public_qr_url: e.target.value })}
                placeholder="https://menu.yourshop.com (leave blank to use current host)"
                className="tf-input min-w-0 px-3 py-2 text-sm"
              />
              <button type="button" onClick={saveSettings} className="tf-btn-primary shrink-0 px-4 py-2 text-xs">
                Apply URL
              </button>
            </div>
            <p className="mt-1 text-xs text-[#5c646c]">
              Every QR code in QR Codes &amp; Payment QR links will use this online address when set.
            </p>
          </div>
          <div className="min-w-0 sm:col-span-2">
            <label className="tf-label">External Backup Folder (optional absolute path)</label>
            <div className="flex min-w-0 gap-2">
              <input
                value={form.backup_dir || ''}
                onChange={(e) => setForm({ ...form, backup_dir: e.target.value })}
                placeholder="e.g. D:\\HostMeshBackups or /mnt/backup"
                className="tf-input min-w-0 font-mono-num px-3 py-2 text-xs"
              />
              <button type="button" onClick={saveSettings} className="tf-btn-secondary shrink-0 px-4 py-2 text-xs">
                Save Folder
              </button>
            </div>
            <p className="mt-1 text-xs text-[#5c646c]">
              Active folder: <code className="break-all rounded bg-[#efede8] px-1">{storage?.backupDir}</code>
            </p>
          </div>
          <div className="min-w-0 sm:col-span-2">
            <label className="tf-label">Save Relay / Cloud Backup URL (HTTPS)</label>
            <div className="flex min-w-0 gap-2">
              <input
                value={form.cloud_sync_endpoint || ''}
                onChange={(e) => setForm({ ...form, cloud_sync_endpoint: e.target.value })}
                placeholder="https://project.vercel.app/api/public-storefront"
                className="tf-input min-w-0 flex-1 px-3 py-2 text-sm"
              />
              <button type="button" onClick={saveSettings} className="tf-btn-secondary shrink-0 px-4 py-2 text-xs">
                Save Relay
              </button>
            </div>
            <p className="mt-1 text-xs text-[#5c646c]">
              Relay authentication is provisioned per tenant and kept in the local database. Status: {form.cloud_sync_endpoint ? 'Cloud relay configured — Sync publishes this tenant menu and order updates.' : 'Local direct mode — QR pages read directly from this computer over Wi-Fi or tunnel.'}
            </p>
          </div>
          <div className="rounded-xl border border-[#e2e5ec] bg-[#f8f9fc] p-4">
            <p className="text-xs font-semibold text-[#18202f]">Free online backup (Neon + Vercel)</p>
            <div className="mt-2 grid gap-2 sm:grid-cols-2">
              <input
                value={form.cloud_backup_endpoint || ''}
                onChange={(e) => setForm({ ...form, cloud_backup_endpoint: e.target.value })}
                placeholder="https://project.vercel.app/api/cloud-backup"
                className="tf-input px-3 py-2 text-sm"
              />
            </div>
            <p className="mt-1 text-xs text-[#667085]">The per-tenant backup secret is stored locally and is not shown in Settings. Backups are AES-256-GCM encrypted before upload; keep protected copies of your local database backups.</p>
          </div>
        </div>
      </div>

      <div id="settings-staff" className="tf-card scroll-mt-16 p-5">
        <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-900">
          <Users className="h-4 w-4 text-zinc-500" /> Staff
        </h2>
        {!planHasFeature(form.plan, 'staff') ? (
          <div className="flex items-center gap-2 rounded-lg border border-dashed border-[#d0cec6] bg-[#f5f4f0] p-4 text-xs text-[#636b73]">
            <Lock className="h-4 w-4 shrink-0" />
            Multi-staff accounts and role switching require the <strong>Table Orders</strong> or <strong>Full Suite</strong> package.
          </div>

        ) : (
        <>
        <form onSubmit={addStaff} className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-5">
          <input required placeholder="Name" value={newStaff.name} onChange={(e) => setNewStaff({ ...newStaff, name: e.target.value })} className="tf-input px-3 py-1.5 text-xs" />
          <input required type="email" placeholder="Email" value={newStaff.email} onChange={(e) => setNewStaff({ ...newStaff, email: e.target.value })} className="tf-input px-3 py-1.5 text-xs" />
          <CustomSelect
            ariaLabel="Staff role"
            value={newStaff.role}
            onChange={(val) => setNewStaff({ ...newStaff, role: val })}
            className="w-full"
            options={[
              { value: 'manager', label: 'Manager' },
              { value: 'kitchen', label: 'Kitchen' },
              { value: 'waiter', label: 'Waiter' },
              { value: 'cashier', label: 'Cashier' },
            ]}
          />
          <input required type="password" inputMode="numeric" placeholder="PIN (4–6 digits) *" value={newStaff.pin} onChange={(e) => setNewStaff({ ...newStaff, pin: e.target.value })} className="tf-input font-mono-num px-3 py-1.5 text-xs" />
          <button type="submit" className="tf-btn-dark py-1.5 text-xs"><Plus className="h-3.5 w-3.5" /> Add</button>
        </form>
        <div className="divide-y divide-zinc-100">
          {staff.map((s) => (
            <div key={s.id} className="flex items-center justify-between py-2.5 text-xs">
              <div>
                <p className="font-semibold text-zinc-900">{s.name}</p>
                <p className="text-zinc-500">{s.email}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className="rounded-md bg-zinc-100 px-2 py-0.5 text-xs font-semibold uppercase text-zinc-700">{s.role}</span>
                <span className="text-xs text-zinc-600">{s.hasPin ? 'PIN set' : 'No PIN'}</span>
                <button onClick={() => removeStaff(s)} aria-label={`Delete ${s.name}`} className="text-zinc-500 hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>
              </div>
            </div>
          ))}
        </div>
        </>
        )}
      </div>

      <div className="tf-card p-5">
        <h2 className="text-sm font-semibold text-zinc-900">Owner Authenticator MFA</h2>
        <p className="mt-1 text-xs text-zinc-600">Optional TOTP protection for Owner login. Works with Google Authenticator, Authy, or similar apps.</p>
        {mfaMessage && <p className="mt-3 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs text-violet-900">{mfaMessage}</p>}
        {!mfaSecret ? (
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" onClick={setupMfa} className="tf-btn-primary px-3 py-2 text-xs">Set up MFA</button>
            <input type="password" value={mfaPassword} onChange={(e) => setMfaPassword(e.target.value)} placeholder="Owner password to disable" className="tf-input px-3 py-2 text-xs" />
            <button type="button" onClick={disableMfa} className="tf-btn-secondary px-3 py-2 text-xs">Disable MFA</button>
          </div>
        ) : (
          <div className="mt-3 rounded-lg border border-violet-200 bg-violet-50 p-3 text-xs">
            <p className="font-semibold text-violet-900">Add this secret to your authenticator app</p>
            <code className="mt-2 block break-all rounded bg-white px-3 py-2 font-mono text-sm tracking-widest">{mfaSecret}</code>
            <p className="mt-2 break-all text-violet-700">{mfaUri}</p>
            <div className="mt-3 flex gap-2">
              <input inputMode="numeric" value={mfaOtp} onChange={(e) => setMfaOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6-digit code" className="tf-input px-3 py-2" />
              <button type="button" onClick={enableMfa} className="tf-btn-primary px-3 py-2">Enable MFA</button>
            </div>
          </div>
        )}
      </div>

      {/* Thermal ESC/POS Printers & Print Queue */}
      <div id="settings-printers" className="tf-card scroll-mt-16 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">Thermal Printers (ESC/POS)</h2>
            <p className="text-xs text-zinc-600">Raw TCP port 9100 printing for 58mm and 80mm receipt &amp; kitchen printers. Failed jobs stay queued for retry.</p>
          </div>
          <button type="button" onClick={loadPrinters} className="tf-btn-secondary px-3 py-1.5 text-xs">
            Refresh Queue
          </button>
        </div>
        <form onSubmit={addPrinter} className="mb-4 grid grid-cols-1 gap-2 sm:grid-cols-12">
          <input required placeholder="Name (e.g. Counter)" value={newPrinter.name} onChange={(e) => setNewPrinter({ ...newPrinter, name: e.target.value })} className="tf-input px-3 py-1.5 text-xs sm:col-span-3" />
          <input required placeholder="Printer IP (192.168.1.x)" value={newPrinter.host} onChange={(e) => setNewPrinter({ ...newPrinter, host: e.target.value })} className="tf-input font-mono-num px-3 py-1.5 text-xs sm:col-span-4" />
          <CustomSelect
            ariaLabel="Printer role"
            value={newPrinter.role}
            onChange={(val) => setNewPrinter({ ...newPrinter, role: val })}
            className="w-full sm:col-span-2"
            options={[
              { value: 'receipt', label: 'Receipt' },
              { value: 'kitchen', label: 'Kitchen KOT' },
            ]}
          />
          <CustomSelect
            ariaLabel="Paper width"
            value={newPrinter.paper_width}
            onChange={(val) => setNewPrinter({ ...newPrinter, paper_width: Number(val) })}
            className="w-full sm:col-span-2"
            options={[
              { value: 80, label: '80mm' },
              { value: 58, label: '58mm' },
            ]}
          />
          <button type="submit" className="tf-btn-dark py-1.5 text-xs sm:col-span-1">Add</button>
        </form>
        {printerMsg && <p className="mb-3 text-xs font-medium text-[#d9480f]">{printerMsg}</p>}
        {printers.length > 0 && (
          <div className="mb-4 divide-y divide-zinc-100 text-xs">
            {printers.map((p) => (
              <div key={p.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <span className="font-semibold text-zinc-900">{p.name}</span>
                  <span className="ml-2 rounded bg-zinc-100 px-1.5 py-0.5 text-xs font-medium text-zinc-700">{p.role} · {p.paper_width}mm</span>
                  <span className="ml-2 font-mono text-zinc-600">{p.host}:{p.port}</span>
                </div>
                <div className="flex items-center gap-2">
                  <button type="button" onClick={() => testPrinter(p.id)} className="tf-btn-secondary px-2.5 py-1 text-xs">Test Print</button>
                  <button type="button" onClick={async () => { await apiFetch(`/api/admin/printers/${p.id}`, { method: 'DELETE' }); loadPrinters(); }} className="text-zinc-500 hover:text-red-700"><Trash2 className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            ))}
          </div>
        )}
        {printJobs.length > 0 && (
          <div className="border-t border-zinc-100 pt-3">
            <p className="mb-2 text-xs font-semibold text-zinc-700">Recent Print Queue ({printJobs.length})</p>
            <div className="max-h-48 space-y-1.5 overflow-y-auto text-xs">
              {printJobs.map((j) => (
                <div key={j.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-[#e5e3dc] bg-[#f5f4f0] px-3 py-2">
                  <div>
                    <span className="font-semibold uppercase text-zinc-900">{j.job_type}</span>
                    <span className="ml-2 font-mono text-zinc-700">{j.ref_id}</span>
                    <span className={`ml-2 rounded px-1.5 py-0.5 text-xs font-medium ${j.status === 'printed' ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'}`}>{j.status}</span>
                    {j.error_message && <p className="mt-0.5 text-xs text-red-700">{j.error_message}</p>}
                  </div>
                  {j.status === 'failed' && (
                    <button type="button" onClick={() => retryPrintJob(j.id)} className="tf-btn-secondary px-2.5 py-1 text-xs">Retry</button>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* C4: Unpaid bills carrying legacy service charge (Owner only) */}
      {unpaidScBills.length > 0 && (
        <div className="tf-card border-amber-300 bg-amber-50 p-5">
          <h2 className="text-sm font-semibold text-amber-950">Unpaid Bills with Service Charge ({unpaidScBills.length})</h2>
          <p className="mt-0.5 text-xs text-amber-900">Remove service charge from unpaid bills below. Paid bills are never altered.</p>
          <div className="mt-3 divide-y divide-amber-200/70 text-xs">
            {unpaidScBills.map((b) => (
              <div key={b.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div>
                  <span className="font-mono-num font-semibold text-zinc-950">{b.invoice_no}</span>
                  {b.table_code && <span className="ml-2 text-zinc-700">{b.table_code}</span>}
                  <span className="ml-2 text-zinc-700">SC: ₹{b.service_charge} · Total: ₹{b.total_amount}</span>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/admin/bills/${b.id}/remove-service-charge`, { method: 'POST' });
                    setSavedMsg(`Removed service charge from ${b.invoice_no}.`);
                    load();
                  }}
                  className="tf-btn-secondary px-3 py-1 text-xs"
                >
                  Remove SC
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Audit Log */}
      <div id="settings-audit" className="tf-card scroll-mt-16 p-5">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-semibold text-zinc-900">Audit Log</h2>
            <p className="text-xs text-zinc-600">Tracks voids, payments, table moves, settings, and day closes.</p>
          </div>
          <button type="button" onClick={loadAuditLogs} className="tf-btn-secondary px-3 py-1.5 text-xs">
            Load Logs
          </button>
        </div>
        {auditLogs.length === 0 ? (
          <p className="text-xs text-zinc-500">Click &ldquo;Load Logs&rdquo; to inspect recent security &amp; billing events.</p>
        ) : (
          <div className="max-h-60 divide-y divide-zinc-100 overflow-y-auto text-xs">
            {auditLogs.map((l) => (
              <div key={l.id} className="flex items-start justify-between gap-3 py-2">
                <div>
                  <span className="font-semibold text-zinc-900">{l.action.replace(/_/g, ' ')}</span>
                  <span className="ml-2 text-zinc-600">by {l.actor_name}{l.approver_name && l.approver_name !== l.actor_name ? ` (approved by ${l.approver_name})` : ''}</span>
                </div>
                <span className="shrink-0 font-mono text-xs text-zinc-500">{l.created_at}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      {staffConfirm && (
        <PremiumModal
          open
          onClose={() => setStaffConfirm(null)}
          title={`Remove ${staffConfirm.name}?`}
          description={`Remove staff member "${staffConfirm.name}" (${staffConfirm.role})? This cannot be undone.`}
          tone="danger"
          size="sm"
          footer={
            <div className="flex gap-2">
              <button type="button" onClick={() => setStaffConfirm(null)} className="tf-btn-secondary flex-1 py-2 text-xs">Cancel</button>
              <button type="button" onClick={confirmRemoveStaff} className="flex-1 rounded-lg bg-red-700 py-2 text-xs font-semibold text-white hover:bg-red-800">Remove Staff</button>
            </div>
          }
        >
          <p className="text-xs leading-relaxed text-zinc-600">The account will lose access immediately. Existing audit entries remain unchanged.</p>
        </PremiumModal>
      )}
    </div>
  );
}
