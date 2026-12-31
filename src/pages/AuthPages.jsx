import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff, KeyRound, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { PLANS } from '../lib/plans.js';

export function LoginPage() {
  const { login, loginDemo } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState(import.meta.env.PROD ? '' : 'owner@harbourroad.in');
  const [password, setPassword] = useState(import.meta.env.PROD ? '' : 'demo1234');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [otp, setOtp] = useState('');
  const [requiresOtp, setRequiresOtp] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(email, password, otp);
      navigate('/app');
    } catch (err) {
      if (err.data?.requiresOtp) setRequiresOtp(true);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="relative grid min-h-screen overflow-hidden bg-[#f5f7fb] lg:grid-cols-[1.05fr_0.95fr]">
      <div className="hidden min-h-screen flex-col justify-between overflow-hidden bg-[#18202f] p-10 text-white lg:flex">
        <Link to="/" className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-sm font-bold text-[#18202f]">TF</span>
          <span className="text-lg font-bold tracking-tight">TableFlow</span>
        </Link>
        <div className="max-w-xl">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.06] px-3 py-1.5 text-xs font-medium text-slate-200">
            <ShieldCheck className="h-3.5 w-3.5 text-[#aaa5ff]" /> Restaurant operations, unified
          </div>
          <h1 className="text-4xl font-bold leading-[1.08] tracking-tight xl:text-5xl">Run every shift from one clear workspace.</h1>
          <p className="mt-5 max-w-lg text-base leading-relaxed text-slate-300">Tables, kitchen, delivery, billing, and live reports—designed for fast decisions and fewer interruptions.</p>
        </div>
        <p className="text-xs text-slate-400">Secure staff access · Live operations · Local-first data</p>
      </div>

      <div className="flex min-h-screen items-center justify-center p-5 sm:p-8">
        <div className="w-full max-w-md rounded-2xl border border-[#e5e8ef] bg-white p-6 shadow-[0_24px_70px_-38px_rgba(24,32,47,.28)] sm:p-8">
          <Link to="/" className="mb-7 flex items-center gap-2.5 lg:hidden">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#18202f] text-xs font-bold text-white">TF</span>
            <span className="text-base font-bold tracking-tight">TableFlow</span>
          </Link>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.16em] text-[#635bdb]">Workspace login</p>
            <h1 className="mt-2 text-2xl font-bold tracking-tight text-[#18202f]">Welcome back</h1>
            <p className="mt-1.5 text-sm text-[#667085]">Sign in to continue to your restaurant.</p>
          </div>

        {error && <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</div>}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">Email</label>
            <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required className="tf-input min-h-11 px-3 py-2 text-base sm:min-h-0 sm:text-sm" />
          </div>
          {requiresOtp && (
            <div>
              <label className="mb-1 block text-xs font-medium text-zinc-700">Authenticator Code</label>
              <input inputMode="numeric" autoComplete="one-time-code" value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="6-digit code" className="tf-input px-3 py-2 text-sm" />
            </div>
          )}
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">Password</label>
            <div className="relative">
              <input type={showPw ? 'text' : 'password'} autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required className="tf-input min-h-11 px-3 py-2 pr-10 text-base sm:min-h-0 sm:text-sm" />
              <button
                type="button"
                onClick={() => setShowPw((v) => !v)}
                aria-label={showPw ? 'Hide password' : 'Show password'}
                className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-1.5 text-zinc-500 hover:bg-zinc-100"
              >
                {showPw ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </div>
          <button type="submit" disabled={loading} className="tf-btn-dark w-full py-2.5 text-sm">
            {loading ? 'Signing in…' : 'Sign in'} <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        {!import.meta.env.PROD && <button onClick={() => loginDemo('owner').then(() => navigate('/app'))} className="tf-btn-secondary mt-3 w-full py-2 text-xs">
          Sign in to Demo (Harbour Road Kitchen)
        </button>}

        <p className="mt-5 text-center text-xs text-zinc-500">
          Lost your password? <Link to="/recover" className="font-semibold text-[#635bdb] hover:underline">Use a recovery code</Link>
        </p>
        <p className="mt-3 text-center text-xs text-zinc-500">
          New restaurant? <Link to="/signup" className="font-semibold text-[#635bdb] hover:underline">Create account</Link>
        </p>
        </div>
      </div>
    </main>
  );
}

export function SignupPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const requestedPaidPlan = ['growth', 'pro'].includes(searchParams.get('plan')) ? searchParams.get('plan') : '';
  const [form, setForm] = useState({
    restaurantName: '',
    ownerName: '',
    email: '',
    password: '',
    cuisine: 'Coastal & North Indian',
    currencySymbol: '₹',
    upiId: '',
    phone: '',
    plan: 'starter',
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPw, setShowPw] = useState(false);
  const [recoveryCodes, setRecoveryCodes] = useState([]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const data = await register(form);
      setRecoveryCodes(data.recoveryCodes || []);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  if (recoveryCodes.length > 0) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f7fb] p-4">
        <div className="tf-card-elevated w-full max-w-lg p-8">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-100 text-violet-700">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <h1 className="mt-5 text-2xl font-bold tracking-tight text-zinc-950">Save your recovery codes</h1>
          <p className="mt-2 text-sm leading-relaxed text-zinc-600">
            External email is disabled. These one-time codes are your only password recovery method. Store them offline now; they will not be shown again.
          </p>
          <div className="mt-5 grid grid-cols-2 gap-2">
            {recoveryCodes.map((code) => (
              <code key={code} className="rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-center text-sm font-bold tracking-widest text-violet-900">{code}</code>
            ))}
          </div>
          <button onClick={() => navigate('/app')} className="tf-btn-primary mt-6 w-full py-2.5 text-sm">
            I saved them — open workspace <ArrowRight className="h-4 w-4" />
          </button>
        </div>
        </div>
    );
  }

  return (
    <main className="grid min-h-screen bg-[#f5f7fb] lg:grid-cols-[.95fr_1.05fr]">
      <div className="hidden min-h-screen flex-col justify-between bg-[#18202f] p-10 text-white lg:flex">
        <Link to="/" className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-sm font-bold text-[#18202f]">TF</span>
          <span className="text-lg font-bold tracking-tight">TableFlow</span>
        </Link>
        <div className="max-w-xl">
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.16em] text-[#aaa5ff]">Create a restaurant workspace</p>
          <h1 className="text-4xl font-bold leading-[1.08] tracking-tight xl:text-5xl">Start with tables, billing, and the kitchen in one place.</h1>
          <p className="mt-5 max-w-lg text-base leading-relaxed text-slate-300">Your first workspace includes six tables, starter categories, local SQLite storage, and recovery codes.</p>
        </div>
        <p className="text-xs text-slate-400">Local-first data · Secure owner account · Free public setup</p>
      </div>
      <div className="flex min-h-screen items-center justify-center p-5 sm:p-8">
      <div className="w-full max-w-lg rounded-2xl border border-[#e5e8ef] bg-white p-6 shadow-[0_24px_70px_-38px_rgba(24,32,47,.28)] sm:p-8">
        <Link to="/" className="mb-5 flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#d9480f] text-xs font-bold text-white">TF</span>
          <span className="text-base font-bold tracking-tight">TableFlow</span>
        </Link>
        <h1 className="text-xl font-bold tracking-tight text-zinc-950">Create restaurant account</h1>
        <p className="mt-1 text-sm text-zinc-500">Starts with 6 tables, QR menus, kitchen display, and billing.</p>
        {requestedPaidPlan && (
          <div className="mt-4 rounded-lg border border-violet-200 bg-violet-50 px-3 py-2 text-xs font-medium text-violet-900">
            {requestedPaidPlan.toUpperCase()} requires a valid annual licence after Starter signup. You can create your Starter workspace now and activate the paid package in Settings.
          </div>
        )}

        {error && <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</div>}

        <form onSubmit={handleSubmit} className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label className="mb-1 block text-xs font-medium text-zinc-700">Restaurant Name *</label>
            <input required value={form.restaurantName} onChange={(e) => setForm({ ...form, restaurantName: e.target.value })} placeholder="e.g. Malabar Kitchen" className="tf-input px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">Your Name *</label>
            <input required value={form.ownerName} onChange={(e) => setForm({ ...form, ownerName: e.target.value })} placeholder="Owner name" className="tf-input px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">Phone</label>
            <input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="+91…" className="tf-input px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">Email *</label>
            <input type="email" required value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="you@restaurant.com" className="tf-input px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">Password *</label>
            <input type="password" required minLength={6} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="Min 6 chars" className="tf-input px-3 py-2 text-sm" />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">Currency</label>
            <select value={form.currencySymbol} onChange={(e) => setForm({ ...form, currencySymbol: e.target.value })} className="tf-input px-3 py-2 text-sm">
              <option value="₹">INR (₹)</option>
              <option value="$">USD ($)</option>
              <option value="€">EUR (€)</option>
              <option value="£">GBP (£)</option>
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">UPI ID (for payment QR)</label>
            <input value={form.upiId} onChange={(e) => setForm({ ...form, upiId: e.target.value })} placeholder="name@okaxis" className="tf-input px-3 py-2 text-sm" />
          </div>
          <div className="sm:col-span-2">
            <label className="mb-1.5 block text-xs font-medium text-zinc-700">Package</label>
            <div className="grid gap-2 sm:grid-cols-3">
              {PLANS.filter((p) => p.id === 'starter').map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setForm({ ...form, plan: p.id })}
                  className={`rounded-lg border p-2.5 text-left transition ${
                    form.plan === p.id ? 'border-[#d9480f] bg-[#fff4ee]' : 'border-[#e5e3dc] bg-white hover:bg-zinc-50'
                  }`}
                >
                  <p className="text-xs font-semibold text-zinc-900">{p.name}</p>
                  <p className="font-mono-num text-xs font-medium text-zinc-600">{p.priceLabel}/year</p>
                </button>
              ))}
            </div>
            </div>
          <div className="sm:col-span-2">
            <button type="submit" disabled={loading} className="tf-btn-primary w-full py-2.5 text-sm">
              {loading ? 'Creating…' : 'Create Account'} <ArrowRight className="h-4 w-4" />
            </button>
          </div>
        </form>

        <p className="mt-5 text-center text-xs text-zinc-500">
          Already have an account? <Link to="/login" className="font-semibold text-[#d9480f] hover:underline">Sign in</Link>
        </p>
      </div>
    </div>
    </main>
  );
}

export function RecoveryPage() {
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [recoveryCode, setRecoveryCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await fetch('/api/auth/recover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, recoveryCode, newPassword }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Recovery failed');
      localStorage.setItem('tableflow_token', data.token);
      navigate('/app');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <main className="grid min-h-screen bg-[#f5f7fb] lg:grid-cols-[1fr_1fr]">
      <div className="hidden min-h-screen flex-col justify-between bg-[#18202f] p-10 text-white lg:flex">
        <Link to="/" className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white text-sm font-bold text-[#18202f]">TF</span>
          <span className="text-lg font-bold tracking-tight">TableFlow</span>
        </Link>
        <div className="max-w-lg">
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.16em] text-[#aaa5ff]">Offline recovery</p>
          <h1 className="text-4xl font-bold leading-[1.08] tracking-tight">Restore access with one saved recovery code.</h1>
          <p className="mt-5 text-base leading-relaxed text-slate-300">Recovery codes are the only password recovery method. Store them offline and use each one once.</p>
        </div>
        <p className="text-xs text-slate-400">Secure owner recovery · Local-first workspace</p>
      </div>
      <div className="flex min-h-screen items-center justify-center p-5 sm:p-8">
      <div className="w-full max-w-md rounded-2xl border border-[#e5e8ef] bg-white p-6 shadow-[0_24px_70px_-38px_rgba(24,32,47,.28)] sm:p-8">
        <Link to="/" className="mb-6 flex items-center gap-2.5">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-violet-600 text-xs font-bold text-white">TF</span>
          <span className="text-base font-bold tracking-tight">TableFlow</span>
        </Link>
        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-violet-100 text-violet-700"><KeyRound className="h-5 w-5" /></div>
        <h1 className="mt-4 text-2xl font-bold tracking-tight text-zinc-950">Recover your workspace</h1>
        <p className="mt-2 text-sm text-zinc-600">Use one saved recovery code to set a new password. Each code works once.</p>
        {error && <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</div>}
        <form onSubmit={submit} className="mt-6 space-y-4">
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="Owner email" className="tf-input px-3 py-2.5 text-sm" />
          <input required value={recoveryCode} onChange={(e) => setRecoveryCode(e.target.value.toUpperCase())} placeholder="Recovery code · XXXXX-XXXXX" className="tf-input px-3 py-2.5 font-mono text-sm uppercase tracking-widest" />
          <input type="password" required minLength={6} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} placeholder="New password (6+ chars)" className="tf-input px-3 py-2.5 text-sm" />
          <button type="submit" disabled={loading} className="tf-btn-primary w-full py-2.5 text-sm">{loading ? 'Recovering…' : 'Recover account'} <ArrowRight className="h-4 w-4" /></button>
        </form>
        <Link to="/login" className="mt-5 block text-center text-xs font-semibold text-violet-700 hover:underline">Back to sign in</Link>
      </div>
      </div>
    </main>
  );
}
