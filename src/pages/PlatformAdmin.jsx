import React, { useEffect, useState } from 'react';
import {
  Check,
  Clipboard,
  ExternalLink,
  KeyRound,
  RefreshCw,
  Rocket,
  ShieldCheck,
  Download,
} from 'lucide-react';
import appPackage from '../../package.json';
import { getPlanPrice, PLANS } from '../lib/plans.js';

const currentYear = new Date().getFullYear();

function dateOneMonthFromNow() {
  const now = new Date();
  const year = now.getUTCFullYear();
  const month = now.getUTCMonth() + 1;
  const day = now.getUTCDate();
  const lastDay = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month, Math.min(day, lastDay))).toISOString().slice(0, 10);
}

function nextPatchVersion(version) {
  const [major, minor, patch] = version.split('.').map(Number);
  return `${major}.${minor}.${patch + 1}`;
}

export default function PlatformAdmin() {
  const [adminKey, setAdminKey] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [status, setStatus] = useState(null);
  const [licenseForm, setLicenseForm] = useState({
    licenceId: '',
    plan: 'pro',
    billingCycle: 'annual',
    expiryYear: currentYear + 1,
    expiresAt: dateOneMonthFromNow(),
  });
  const [issuedLicense, setIssuedLicense] = useState(null);
  const [releaseVersion, setReleaseVersion] = useState(nextPatchVersion(appPackage.version));
  const [releaseResult, setReleaseResult] = useState(null);
  const [latestRelease, setLatestRelease] = useState(null);
  const [desktopUpdate, setDesktopUpdate] = useState({ status: 'unavailable', message: 'Updates are available in the installed desktop app.' });
  const [confirmedRelease, setConfirmedRelease] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [copied, setCopied] = useState(false);
  const selectedLicensePlan = PLANS.find((plan) => plan.id === licenseForm.plan) || PLANS[0];
  const selectedLicensePrice = getPlanPrice(selectedLicensePlan, licenseForm.billingCycle);

  const request = async (path, method = 'GET', body) => {
    const response = await fetch(`/api/platform-admin${path}`, {
      method,
      headers: {
        'X-Platform-Admin-Key': adminKey,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
    return data;
  };

  useEffect(() => {
    const updates = window.tableflowDesktop?.updates;
    if (!updates) return undefined;
    updates.getStatus().then(setDesktopUpdate).catch(() => {});
    return updates.onStatus(setDesktopUpdate);
  }, []);

  const unlock = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const currentStatus = await request('/status');
      setStatus(currentStatus);
      setUnlocked(true);
      if (currentStatus.releasePublishingConfigured) {
        const latest = await request('/updates/latest');
        setLatestRelease(latest.release);
      }
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const issueLicense = async (event) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    setMessage('');
    setIssuedLicense(null);
    try {
      const result = await request('/licences', 'POST', {
        ...licenseForm,
        ...(licenseForm.billingCycle === 'annual' ? { expiryYear: Number(licenseForm.expiryYear) } : {}),
      });
      setIssuedLicense(result);
      setMessage(`${result.billingCycle === 'monthly' ? 'Monthly' : 'Annual'} signed licence key created. Copy it and send it securely after confirming payment.`);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const publishRelease = async (event) => {
    event.preventDefault();
    if (!window.confirm(`Build and publish unsigned version ${releaseVersion}? Windows may show an installation warning.`)) return;
    setBusy(true);
    setError('');
    setMessage('');
    setReleaseResult(null);
    try {
      const result = await request('/updates/release', 'POST', { version: releaseVersion });
      setReleaseResult(result);
      setMessage(result.message);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const copyLicense = async () => {
    try {
      await navigator.clipboard.writeText(issuedLicense.licenceKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Could not access the clipboard. Select and copy the key manually.');
    }
  };

  const checkThisComputer = async () => {
    setError('');
    try {
      setDesktopUpdate(await window.tableflowDesktop.updates.check());
    } catch {
      setError('Could not check for updates on this computer.');
    }
  };

  const downloadUpdate = async () => {
    setError('');
    try {
      setDesktopUpdate(await window.tableflowDesktop.updates.download());
    } catch {
      setError('Could not download the update on this computer.');
    }
  };

  const installUpdate = async () => {
    setError('');
    try {
      setDesktopUpdate(await window.tableflowDesktop.updates.install());
    } catch {
      setError('Could not restart to install the update.');
    }
  };

  return (
    <div className="min-h-screen bg-canvas px-4 py-8 text-ink sm:px-6">
      <div className="mx-auto max-w-5xl">
        <header className="mb-6 flex items-start gap-3">
          <div className="rounded-xl bg-accent-soft p-2.5 text-accent"><ShieldCheck className="h-5 w-5" /></div>
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-accent">Restricted tools</p>
            <h1 className="text-2xl font-bold">HostMesh Platform Admin</h1>
            <p className="mt-1 text-sm text-ink-2">Issue customer licences and publish unsigned Windows updates.</p>
          </div>
        </header>

        {!unlocked ? (
          <form onSubmit={unlock} className="tf-card max-w-xl p-5">
            <label htmlFor="platform-admin-key" className="tf-label">Platform admin key</label>
            <input
              id="platform-admin-key"
              type="password"
              autoComplete="current-password"
              required
              value={adminKey}
              onChange={(event) => setAdminKey(event.target.value)}
              className="tf-input mt-2 w-full px-3 py-2 text-sm"
              placeholder="Enter the key configured on the operator server"
            />
            <button type="submit" disabled={busy} className="tf-btn-primary mt-4 px-4 py-2 text-sm">
              <KeyRound className="h-4 w-4" /> {busy ? 'Checking…' : 'Unlock operator tools'}
            </button>
          </form>
        ) : (
          <>
            <div className="mb-5 flex flex-wrap gap-2 text-xs">
              <span className="rounded-lg border border-line bg-surface px-3 py-2">App version: <strong>{status?.appVersion}</strong></span>
              <span className={`rounded-lg border px-3 py-2 ${status?.licenseSigningConfigured ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
                Licence signing: <strong>{status?.licenseSigningConfigured ? 'Ready' : 'Needs server key setup'}</strong>
              </span>
              <span className={`rounded-lg border px-3 py-2 ${status?.releasePublishingConfigured ? 'border-emerald-200 bg-emerald-50 text-emerald-800' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
                Windows releases: <strong>{status?.releasePublishingConfigured ? 'Ready' : 'Needs GitHub token'}</strong>
              </span>
            </div>

            <section className="tf-card mb-5 p-5">
              <div className="mb-4 flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-accent" />
                <h2 className="text-base font-semibold">Issue a customer licence</h2>
              </div>
              <p className="mb-4 text-sm text-ink-2">
                Ask the customer to copy their Licence ID from Settings → Subscription &amp; Licence. Confirm payment manually before issuing a key. Monthly keys expire on the selected date and cannot be remotely revoked.
              </p>
              <form onSubmit={issueLicense} className="grid gap-3 sm:grid-cols-2">
                <label className="tf-label sm:col-span-2">
                  Customer Licence ID
                  <input
                    required
                    value={licenseForm.licenceId}
                    onChange={(event) => setLicenseForm((form) => ({ ...form, licenceId: event.target.value.trim() }))}
                    className="tf-input mt-1.5 w-full px-3 py-2 font-mono-num text-sm"
                    placeholder="xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx"
                  />
                </label>
                <label className="tf-label">
                  Package
                  <select
                    value={licenseForm.plan}
                    onChange={(event) => setLicenseForm((form) => ({ ...form, plan: event.target.value }))}
                    className="tf-input mt-1.5 w-full px-3 py-2 text-sm"
                  >
                    <option value="starter">Starter</option>
                    <option value="growth">Table Orders</option>
                    <option value="pro">Full Suite</option>
                    <option value="enterprise">Enterprise</option>
                  </select>
                </label>
                <label className="tf-label">
                  Billing cycle
                  <select
                    value={licenseForm.billingCycle}
                    onChange={(event) => setLicenseForm((form) => ({ ...form, billingCycle: event.target.value }))}
                    className="tf-input mt-1.5 w-full px-3 py-2 text-sm"
                  >
                    <option value="monthly">Monthly</option>
                    <option value="annual">Annual</option>
                  </select>
                  <span className="mt-1 block font-normal text-ink-2">
                    {selectedLicensePrice.label}/{selectedLicensePrice.period} · confirm payment manually before issuing.
                  </span>
                </label>
                {licenseForm.billingCycle === 'monthly' ? (
                  <label className="tf-label">
                    Licence valid through
                    <input
                      type="date"
                      required
                      min={new Date().toISOString().slice(0, 10)}
                      value={licenseForm.expiresAt}
                      onChange={(event) => setLicenseForm((form) => ({ ...form, expiresAt: event.target.value }))}
                      className="tf-input mt-1.5 w-full px-3 py-2 text-sm"
                    />
                    <span className="mt-1 block font-normal text-ink-2">For early renewals, set this to one month after the current expiry.</span>
                  </label>
                ) : (
                  <label className="tf-label">
                    Licence expiry year
                    <select
                      value={licenseForm.expiryYear}
                      onChange={(event) => setLicenseForm((form) => ({ ...form, expiryYear: Number(event.target.value) }))}
                      className="tf-input mt-1.5 w-full px-3 py-2 text-sm"
                    >
                      {Array.from({ length: 10 }, (_, index) => currentYear + index).map((year) => (
                        <option key={year} value={year}>{year}</option>
                      ))}
                    </select>
                  </label>
                )}
                <button type="submit" disabled={busy || !status?.licenseSigningConfigured} className="tf-btn-primary w-fit px-4 py-2 text-sm disabled:opacity-50 sm:col-span-2">
                  <KeyRound className="h-4 w-4" /> Generate signed key
                </button>
              </form>
              {issuedLicense && (
                <div className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                  <p className="text-sm font-semibold text-emerald-900">
                    {issuedLicense.plan.toUpperCase()} · {issuedLicense.billingCycle} key · expires {issuedLicense.expiresAt}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <code className="min-w-0 flex-1 break-all rounded-lg border border-emerald-200 bg-white px-3 py-2 text-xs text-zinc-900">{issuedLicense.licenceKey}</code>
                    <button type="button" onClick={copyLicense} className="tf-btn-secondary px-3 py-2 text-xs">
                      {copied ? <Check className="h-3.5 w-3.5" /> : <Clipboard className="h-3.5 w-3.5" />}
                      {copied ? 'Copied' : 'Copy key'}
                    </button>
                  </div>
                  <p className="mt-2 text-xs text-emerald-900">Send the key to the customer. They enter it in their own Settings page to activate or renew.</p>
                </div>
              )}
            </section>

            <section className="tf-card mb-5 p-5">
              <div className="mb-3 flex items-center gap-2">
                <Rocket className="h-4 w-4 text-accent" />
                <h2 className="text-base font-semibold">Publish a Windows update</h2>
              </div>
              <p className="mb-4 text-sm text-ink-2">
                Publishing starts an unsigned Windows build in GitHub Actions. Installed HostMesh apps check the release feed at startup, download updates in the background, and install on exit.
              </p>
              <p role="note" className="mb-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
                These installers are unsigned, so Windows may show a SmartScreen warning. Updates use GitHub over HTTPS and verify the package hash, but do not verify publisher identity. Only publish from your trusted repository.
              </p>
              {latestRelease && (
                <p className="mb-3 text-xs text-ink-2">
                  Latest release: <strong>{latestRelease.tag}</strong>
                  {latestRelease.publishedAt ? ` · ${new Date(latestRelease.publishedAt).toLocaleDateString()}` : ''}
                  {latestRelease.url && <a className="ml-2 inline-flex items-center gap-1 text-accent hover:underline" href={latestRelease.url} target="_blank" rel="noreferrer">View <ExternalLink className="h-3 w-3" /></a>}
                </p>
              )}
              {releaseResult && (
                <p className="mb-3 text-xs text-emerald-800">
                  Build queued for v{releaseResult.version}. <a className="inline-flex items-center gap-1 font-semibold hover:underline" href={releaseResult.workflowUrl} target="_blank" rel="noreferrer">Track workflow <ExternalLink className="h-3 w-3" /></a>
                </p>
              )}
              <form onSubmit={publishRelease} className="flex flex-wrap items-end gap-3">
                <label className="tf-label min-w-[180px] flex-1">
                  New version
                  <input
                    required
                    pattern="\\d+\\.\\d+\\.\\d+"
                    value={releaseVersion}
                    onChange={(event) => setReleaseVersion(event.target.value)}
                    className="tf-input mt-1.5 w-full px-3 py-2 font-mono-num text-sm"
                    placeholder="1.2.3"
                  />
                </label>
                <button type="submit" disabled={busy || !status?.releasePublishingConfigured || !confirmedRelease} className="tf-btn-primary px-4 py-2 text-sm disabled:opacity-50">
                  <Rocket className="h-4 w-4" /> Build &amp; publish
                </button>
                <label className="flex w-full items-start gap-2 text-xs text-ink-2">
                  <input type="checkbox" checked={confirmedRelease} onChange={(event) => setConfirmedRelease(event.target.checked)} />
                  I understand this publishes an unsigned update and Windows may show an installation warning.
                </label>
              </form>
              {!status?.releasePublishingConfigured && <p className="mt-2 text-xs text-amber-800">Configure TABLEFLOW_GITHUB_TOKEN on the operator server before publishing.</p>}
            </section>

            <section className="tf-card p-5">
              <div className="mb-2 flex items-center gap-2">
                <RefreshCw className="h-4 w-4 text-accent" />
                <h2 className="text-base font-semibold">This computer</h2>
              </div>
              {window.tableflowDesktop?.updates ? (
                <div className="flex flex-wrap items-center gap-3">
                  <p className="mr-auto text-sm text-ink-2">
                    {desktopUpdate.status === 'downloaded'
                      ? `Version ${desktopUpdate.version} is ready to install.`
                      : desktopUpdate.message || `Update status: ${desktopUpdate.status}.`}
                  </p>
                  <button type="button" onClick={checkThisComputer} className="tf-btn-secondary px-3 py-2 text-xs">Check now</button>
                  {desktopUpdate.status === 'available' && (
                    <button type="button" onClick={downloadUpdate} className="tf-btn-secondary px-3 py-2 text-xs"><Download className="h-3.5 w-3.5" /> Download</button>
                  )}
                  {desktopUpdate.status === 'downloaded' && (
                    <button type="button" onClick={installUpdate} className="tf-btn-primary px-3 py-2 text-xs">Restart to install</button>
                  )}
                </div>
              ) : (
                <p className="text-sm text-ink-2">This page is running in a browser. Use the installed Windows app to check or install updates on this computer.</p>
              )}
            </section>
          </>
        )}

        {(error || message) && (
          <div role="status" className={`mt-4 rounded-lg border px-3 py-2 text-sm ${error ? 'border-red-200 bg-red-50 text-red-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'}`}>
            {error || message}
          </div>
        )}
      </div>
    </div>
  );
}
