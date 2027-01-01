import React, { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  QrCode,
  ChefHat,
  Bike,
  ReceiptText,
  TrendingUp,
  ArrowRight,
  Check,
  Smartphone,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { PLANS, COMPARISON_ROWS, getPlanPrice } from '../lib/plans.js';

export default function Landing() {
  const { loginDemo, user } = useAuth();
  const navigate = useNavigate();
  const [loadingDemo, setLoadingDemo] = useState(false);
  const [billingCycle, setBillingCycle] = useState('annual');

  const handleDemo = async (role = 'owner', redirect = '/app') => {
    setLoadingDemo(true);
    try {
      await loginDemo(role);
      navigate(redirect);
    } finally {
      setLoadingDemo(false);
    }
  };

  const features = [
    {
      icon: QrCode,
      title: 'QR Digital Menu',
      desc: 'Unique QR codes for every table. Customers browse and order directly into the kitchen from their phone browser.',
    },
    {
      icon: ChefHat,
      title: 'Kitchen Display',
      desc: 'Dine-in QR, POS, and delivery orders appear on one live screen with SLA timers, item check-off, and sound chimes.',
    },
    {
      icon: Bike,
      title: 'Delivery & Pickup',
      desc: 'Run online orders beside dine-in tables. Manage prep, dispatch, delivery fees, and promo codes in one queue.',
    },
    {
      icon: ReceiptText,
      title: 'Auto Billing & Payment QR',
      desc: 'Every table order attaches to its open bill. Generate a UPI or pay-link QR code with split options to settle.',
    },
    {
      icon: TrendingUp,
      title: 'Monthly Revenue & Expenses',
      desc: 'Track daily sales, payment methods, food cost, expenses, and net profit. Export any month to CSV.',
    },
    {
      icon: Smartphone,
      title: 'Waiter Alerts & Stock',
      desc: 'Guests request bills or waiter help from the menu. Mark items sold out once to update every menu immediately.',
    },
  ];

  return (
    <div className="tf-public-shell min-h-screen bg-[#faf9f7] text-zinc-900">
      <header className="sticky top-0 z-30 border-b border-[#e5e8ef] bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#635bdb] text-xs font-bold text-white">
              TF
            </div>
            <span className="text-[15px] font-bold tracking-tight text-zinc-950">TableFlow</span>
          </Link>
          <div className="flex items-center gap-4">
            <a href="#features" className="hidden text-sm font-medium text-zinc-600 hover:text-zinc-950 sm:inline">Features</a>
            <a href="#pricing" className="hidden text-sm font-medium text-zinc-600 hover:text-zinc-950 sm:inline">Pricing</a>
            {user ? (
              <Link to="/app" className="tf-btn-dark px-3.5 py-2 text-xs">
                Open Dashboard <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            ) : (
              <>
                <Link to="/login" className="text-sm font-medium text-zinc-700 hover:text-zinc-950">Sign in</Link>
                <Link to="/signup" className="tf-btn-dark px-3.5 py-2 text-xs">Create Account</Link>
              </>
            )}
          </div>
        </div>
      </header>

      <section className="mx-auto max-w-6xl px-6 pb-20 pt-16 lg:pt-24">
        <div className="grid items-center gap-12 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <p className="mb-4 text-[11px] font-semibold uppercase tracking-[0.18em] text-[#635bdb]">One workspace. Every shift.</p>
            <h1 className="text-4xl font-bold leading-[1.06] tracking-[-0.045em] text-[#18202f] sm:text-6xl">
              Table ordering, kitchen display, delivery, and billing in one workspace.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-zinc-600">
              Customers scan a table QR code to open the menu and order straight to the kitchen.
              Items stay attached to the table bill until settled via QR payment, alongside online delivery
              and monthly revenue tracking.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-2.5">
              {!import.meta.env.PROD && <button onClick={() => handleDemo('owner', '/app')} disabled={loadingDemo} className="tf-btn-primary px-5 py-3 text-sm disabled:opacity-70">
                {loadingDemo ? 'Opening…' : 'Open Live Demo'} <ArrowRight className="h-4 w-4" />
              </button>}
              <Link to="/menu/harbour-road-kitchen?table=T-01" className="tf-btn-secondary px-4 py-3 text-sm">
                <QrCode className="h-4 w-4 text-zinc-500" /> QR Menu
              </Link>
              <Link to="/order/harbour-road-kitchen" className="tf-btn-secondary px-4 py-3 text-sm">
                <Bike className="h-4 w-4 text-zinc-500" /> Delivery Store
              </Link>
            </div>
            <div className="mt-8 grid max-w-xl grid-cols-3 gap-2">
              {[
                ['Local-first', 'Works with Wi-Fi'],
                ['Live orders', 'Kitchen & staff sync'],
                ['Free setup', 'No platform fee'],
              ].map(([title, desc]) => (
                <div key={title} className="rounded-xl border border-[#e5e8ef] bg-white px-3 py-3">
                  <p className="text-xs font-bold text-[#18202f]">{title}</p>
                  <p className="mt-1 text-xs leading-relaxed text-[#667085]">{desc}</p>
                </div>
              ))}
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="overflow-hidden rounded-[22px] border border-[#dfe3eb] bg-white shadow-[0_28px_70px_-42px_rgba(24,32,47,.35)]">
              <div className="flex items-center justify-between border-b border-white/10 bg-[#18202f] px-5 py-4 text-white">
                <div>
                  <p className="text-xs text-[#9ca3aa]">Harbour Road Kitchen</p>
                  <p className="text-xs font-semibold">Shift overview</p>
                </div>
                <span className="rounded-full bg-white/10 px-2.5 py-1 text-xs font-medium text-[#d8dce0]">
                  Sample
                </span>
              </div>
              <div className="divide-y divide-zinc-100 text-xs">
                <div className="flex items-center justify-between px-4 py-3.5">
                  <div>
                    <p className="font-semibold text-zinc-900">Table T-01 · QR Order</p>
                    <p className="text-xs text-zinc-500">Sent to kitchen &amp; attached to bill</p>
                  </div>
                  <span className="font-mono-num font-semibold text-zinc-900">₹990</span>
                </div>
                <div className="flex items-center justify-between px-4 py-3.5">
                  <div>
                    <p className="font-semibold text-zinc-900">Kitchen Display · 6 active</p>
                    <p className="text-xs text-zinc-500">2 new · 2 cooking · 2 ready</p>
                  </div>
                  <span className="font-mono-num rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800">
                    11m avg
                  </span>
                </div>
                <div className="flex items-center justify-between px-4 py-3.5">
                  <div>
                    <p className="font-semibold text-zinc-900">Table T-04 · Payment QR ready</p>
                    <p className="text-xs text-zinc-500">UPI QR &amp; split by 2–4 guests</p>
                  </div>
                  <span className="font-mono-num font-semibold text-emerald-700">₹3,443</span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 border-t border-[#e5e3dc] bg-[#f5f4f0] p-3">
                <button onClick={() => handleDemo('kitchen', '/app/kitchen')} className="tf-btn-dark py-2 text-xs">
                  Kitchen Screen
                </button>
                <button onClick={() => handleDemo('owner', '/app/revenue')} className="tf-btn-secondary py-2 text-xs">
                  Revenue Report
                </button>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section id="features" className="border-t border-[#e5e3dc] bg-white py-16">
        <div className="mx-auto max-w-6xl px-6">
          <h2 className="text-2xl font-bold tracking-tight text-zinc-950">Features</h2>
          <p className="mt-1 text-sm text-zinc-500">Built for phones, tablets, and front-counter POS screens.</p>
          <div className="mt-8 grid overflow-hidden rounded-xl border border-[#e5e3dc] bg-[#e5e3dc] gap-px md:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => {
              const Icon = f.icon;
              return (
                <div key={f.title} className="bg-white p-6">
                  <Icon className="h-5 w-5 text-[#d9480f]" />
                  <h3 className="mt-3 text-sm font-semibold text-zinc-900">{f.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">{f.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section id="pricing" className="mx-auto max-w-6xl px-6 py-16">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 className="text-2xl font-bold tracking-tight text-zinc-950">Plans &amp; Pricing</h2>
            <p className="mt-1 text-sm text-zinc-600">Every workspace includes a 7-day trial. Choose paid monthly or annual billing; annual includes 2 months free.</p>
          </div>
          <div className="inline-flex rounded-lg border border-[#e5e3dc] bg-white p-1" role="group" aria-label="Billing cycle">
            {['monthly', 'annual'].map((cycle) => (
              <button
                key={cycle}
                type="button"
                aria-pressed={billingCycle === cycle}
                onClick={() => setBillingCycle(cycle)}
                className={`rounded-md px-3 py-2 text-xs font-semibold capitalize ${billingCycle === cycle ? 'bg-[#18202f] text-white' : 'text-zinc-600 hover:bg-zinc-100'}`}
              >
                {cycle}
              </button>
            ))}
          </div>
        </div>
        <p className="mt-2 text-xs text-zinc-500">Payment is arranged manually with TableFlow; an activation key is issued after payment. Online recurring payments are not enabled.</p>
        <div className="mt-8 grid gap-5 lg:grid-cols-3">
          {PLANS.map((p) => (
            <div key={p.id} className={`flex flex-col rounded-xl bg-white p-6 ${p.recommended ? 'border-2 border-[#d9480f]' : 'border border-[#e5e3dc]'}`}>
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-zinc-900">{p.name}</h3>
                {p.recommended ? (
                  <span className="rounded-md bg-[#fff4ee] px-2 py-0.5 text-xs font-semibold text-[#d9480f]">Recommended</span>
                ) : (
                  <span className="rounded-md bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                    {billingCycle === 'annual' ? p.annualSavings : 'Monthly billing'}
                  </span>
                )}
              </div>
              <p className="mt-1 text-xs text-zinc-600">{p.shortDesc}</p>
              <div className="mt-4">
                <div className="font-mono-num flex items-baseline gap-1.5">
                  <span className="text-3xl font-bold text-zinc-950">{getPlanPrice(p, billingCycle).label}</span>
                  <span className="text-xs font-medium text-zinc-600">/ {getPlanPrice(p, billingCycle).period}</span>
                </div>
                {billingCycle === 'annual' && (
                  <p className="mt-1 text-xs text-zinc-500">
                    Equals <span className="font-mono-num font-semibold text-zinc-700">{p.monthlyEquivalent}</span> · {p.annualSavings}
                  </p>
                )}
              </div>
              <ul className="mt-5 flex-1 space-y-2 text-sm text-zinc-700">
                {p.highlights.map((it) => (
                  <li key={it} className="flex items-start gap-2">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                    <span>{it}</span>
                  </li>
                ))}
              </ul>
              <Link to={`/signup?plan=${p.id}&billingCycle=${billingCycle}${p.id !== 'starter' ? '&licence=required' : ''}`} className={`mt-6 block py-2.5 text-center text-sm ${p.recommended ? 'tf-btn-primary' : 'tf-btn-dark'}`}>
                Create Starter + Activate {billingCycle} {p.name}
              </Link>
            </div>
          ))}
        </div>

        {/* Comparison Table */}
        <div className="tf-card mt-8 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 bg-[#f5f4f0] text-xs font-semibold uppercase tracking-wide text-zinc-600">
                <tr>
                  <th className="px-5 py-3">Feature</th>
                  {PLANS.map((p) => (
                    <th key={p.id} className="px-5 py-3 text-center">{p.name}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {COMPARISON_ROWS.map((row) => (
                  <tr key={row.label} className="hover:bg-[#f5f4f0]">
                    <td className="px-5 py-3 font-medium text-zinc-800">{row.label}</td>
                    {[row.starter, row.growth, row.pro].map((yes, i) => (
                      <td key={i} className="px-5 py-3 text-center">
                        {yes ? (
                          <Check className="mx-auto h-4 w-4 text-[#166534]" />
                        ) : (
                          <span className="text-zinc-300">—</span>
                        )}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      <footer className="border-t border-[#e5e3dc] py-6 text-center text-xs text-zinc-500">
        TableFlow — Demo preloaded with sample menu, active orders, and 12 months of sales history.
      </footer>
    </div>
  );
}
