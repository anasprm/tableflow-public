import React, { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { PLANS } from '../lib/plans.js';

export function LoginPage() {
  const { login, loginDemo } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState('owner@harbourroad.in');
  const [password, setPassword] = useState('demo1234');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPw, setShowPw] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(email, password);
      navigate('/app');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f6f5f1] p-4">
      <div className="tf-card-elevated w-full max-w-md p-8">
        <Link to="/" className="mb-6 flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#b84323] text-xs font-bold text-white">TF</span>
          <span className="text-base font-bold tracking-tight">TableFlow</span>
        </Link>
        <h1 className="text-xl font-bold tracking-tight text-zinc-950">Sign in</h1>
        <p className="mt-1 text-sm text-zinc-500">Access tables, kitchen display, delivery, and billing.</p>

        {error && <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{error}</div>}

        <form onSubmit={handleSubmit} className="mt-6 space-y-4">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-700">Email</label>
            <input type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required className="tf-input min-h-11 px-3 py-2 text-base sm:min-h-0 sm:text-sm" />
          </div>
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

        <button onClick={() => loginDemo('owner').then(() => navigate('/app'))} className="tf-btn-secondary mt-3 w-full py-2 text-xs">
          Sign in to Demo (Harbour Road Kitchen)
        </button>

        <p className="mt-6 text-center text-xs text-zinc-500">
          New restaurant? <Link to="/signup" className="font-semibold text-[#b84323] hover:underline">Create account</Link>
        </p>
      </div>
    </div>
  );
}

export function SignupPage() {
  const { register } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const initialPlan = ['starter', 'growth', 'pro'].includes(searchParams.get('plan')) ? searchParams.get('plan') : 'starter';
  const [form, setForm] = useState({
    restaurantName: '',
    ownerName: '',
    email: '',
    password: '',
    cuisine: 'Coastal & North Indian',
    currencySymbol: '₹',
    upiId: '',
    phone: '',
    plan: initialPlan,
  });
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [showPw, setShowPw] = useState(false);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await register(form);
      navigate('/app');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-[#f6f5f1] p-4">
      <div className="tf-card-elevated w-full max-w-lg p-8">
        <Link to="/" className="mb-5 flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#b84323] text-xs font-bold text-white">TF</span>
          <span className="text-base font-bold tracking-tight">TableFlow</span>
        </Link>
        <h1 className="text-xl font-bold tracking-tight text-zinc-950">Create restaurant account</h1>
        <p className="mt-1 text-sm text-zinc-500">Starts with 6 tables, QR menus, kitchen display, and billing.</p>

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
              {PLANS.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => setForm({ ...form, plan: p.id })}
                  className={`rounded-lg border p-2.5 text-left transition ${
                    form.plan === p.id ? 'border-[#b84323] bg-[#fbf3f0]' : 'border-[#e4e1d9] bg-white hover:bg-zinc-50'
                  }`}
                >
                  <p className="text-xs font-semibold text-zinc-900">{p.name}</p>
                  <p className="font-mono-num text-[11px] font-medium text-zinc-600">{p.priceLabel}/mo</p>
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
          Already have an account? <Link to="/login" className="font-semibold text-[#b84323] hover:underline">Sign in</Link>
        </p>
      </div>
    </div>
  );
}
