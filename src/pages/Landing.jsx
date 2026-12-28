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
import { PLANS, COMPARISON_ROWS } from '../lib/plans.js';

export default function Landing() {
  const { loginDemo, user } = useAuth();
  const navigate = useNavigate();
  const [loadingDemo, setLoadingDemo] = useState(false);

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
    <div className="min-h-screen bg-[#f6f5f1] text-zinc-900">
      <header className="sticky top-0 z-30 border-b border-[#e4e1d9] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-3.5">
          <Link to="/" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#b84323] text-xs font-bold text-white">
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

      <section className="mx-auto max-w-6xl px-6 pb-16 pt-14 lg:pt-20">
        <div className="grid items-center gap-12 lg:grid-cols-12">
          <div className="lg:col-span-7">
            <h1 className="text-4xl font-bold leading-[1.08] tracking-tight text-zinc-950 sm:text-5xl">
              Table ordering, kitchen display, delivery, and billing in one workspace.
            </h1>
            <p className="mt-5 max-w-xl text-base leading-relaxed text-zinc-600">
              Customers scan a table QR code to open the menu and order straight to the kitchen.
              Items stay attached to the table bill until settled via QR payment, alongside online delivery
              and monthly revenue tracking.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-2.5">
              <button onClick={() => handleDemo('owner', '/app')} disabled={loadingDemo} className="tf-btn-primary px-5 py-3 text-sm disabled:opacity-70">
                {loadingDemo ? 'Opening…' : 'Open Live Demo'} <ArrowRight className="h-4 w-4" />
              </button>
              <Link to="/menu/harbour-road-kitchen?table=T-01" className="tf-btn-secondary px-4 py-3 text-sm">
                <QrCode className="h-4 w-4 text-zinc-500" /> QR Menu
              </Link>
              <Link to="/order/harbour-road-kitchen" className="tf-btn-secondary px-4 py-3 text-sm">
                <Bike className="h-4 w-4 text-zinc-500" /> Delivery Store
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5">
            <div className="tf-card-elevated overflow-hidden">
              <div className="flex items-center justify-between border-b border-[#e4e1d9] bg-[#122019] px-4 py-3 text-white">
                <div>
                  <p className="text-[11px] text-zinc-400">Harbour Road Kitchen</p>
                  <p className="text-xs font-semibold">Live shift overview</p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-[11px] text-emerald-400">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Live
                </span>
              </div>
              <div className="divide-y divide-zinc-100 text-xs">
                <div className="flex items-center justify-between px-4 py-3.5">
                  <div>
                    <p className="font-semibold text-zinc-900">Table T-01 · QR Order</p>
                    <p className="text-[11px] text-zinc-500">Sent to kitchen &amp; attached to bill</p>
                  </div>
                  <span className="font-mono-num font-semibold text-zinc-900">₹990</span>
                </div>
                <div className="flex items-center justify-between px-4 py-3.5">
                  <div>
                    <p className="font-semibold text-zinc-900">Kitchen Display · 6 active</p>
                    <p className="text-[11px] text-zinc-500">2 new · 2 cooking · 2 ready</p>
                  </div>
                  <span className="font-mono-num rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800">
                    11m avg
                  </span>
                </div>
                <div className="flex items-center justify-between px-4 py-3.5">
                  <div>
                    <p className="font-semibold text-zinc-900">Table T-04 · Payment QR ready</p>
                    <p className="text-[11px] text-zinc-500">UPI QR &amp; split by 2–4 guests</p>
                  </div>
                  <span className="font-mono-num font-semibold text-emerald-700">₹3,443</span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2 border-t border-[#e4e1d9] bg-[#faf9f6] p-3">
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

      <section id="features" className="border-t border-[#e4e1d9] bg-white py-16">
        <div className="mx-auto max-w-6xl px-6">
          <h2 className="text-2xl font-bold tracking-tight text-zinc-950">Features</h2>
          <p className="mt-1 text-sm text-zinc-500">Built for phones, tablets, and front-counter POS screens.</p>
          <div className="mt-8 grid overflow-hidden rounded-xl border border-[#e4e1d9] bg-[#e4e1d9] gap-px md:grid-cols-2 lg:grid-cols-3">
            {features.map((f) => {
              const Icon = f.icon;
              return (
                <div key={f.title} className="bg-white p-6">
                  <Icon className="h-5 w-5 text-[#b84323]" />
                  <h3 className="mt-3 text-sm font-semibold text-zinc-900">{f.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-zinc-600">{f.desc}</p>
                </div>
              );
            })}
          </div>
        </div>
      </section>

      <section id="pricing" className="mx-auto max-w-6xl px-6 py-16">
        <h2 className="text-2xl font-bold tracking-tight text-zinc-950">Packages</h2>
        <p className="mt-1 text-sm text-zinc-500">Choose the package you need. Switch or upgrade anytime from Settings.</p>
        <div className="mt-8 grid gap-5 lg:grid-cols-3">
          {PLANS.map((p) => (
            <div key={p.id} className={`flex flex-col rounded-xl bg-white p-6 ${p.recommended ? 'border-2 border-[#b84323]' : 'border border-[#e4e1d9]'}`}>
              <div className="flex items-center justify-between">
                <h3 className="text-base font-bold text-zinc-900">{p.name}</h3>
                {p.recommended && (
                  <span className="rounded-md bg-[#fbf3f0] px-2 py-0.5 text-[11px] font-semibold text-[#b84323]">Recommended</span>
                )}
              </div>
              <p className="mt-1 text-xs text-zinc-500">{p.shortDesc}</p>
              <div className="font-mono-num mt-4 flex items-baseline gap-1">
                <span className="text-2xl font-bold text-zinc-950">{p.priceLabel}</span>
                <span className="text-xs text-zinc-500">/ month</span>
              </div>
              <ul className="mt-5 flex-1 space-y-2 text-sm text-zinc-700">
                {p.highlights.map((it) => (
                  <li key={it} className="flex items-start gap-2">
                    <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                    <span>{it}</span>
                  </li>
                ))}
              </ul>
              <Link to={`/signup?plan=${p.id}`} className={`mt-6 block py-2.5 text-center text-sm ${p.recommended ? 'tf-btn-primary' : 'tf-btn-dark'}`}>
                Choose {p.name}
              </Link>
            </div>
          ))}
        </div>

        {/* Comparison Table */}
        <div className="tf-card mt-8 overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-200 bg-[#faf9f6] text-[11px] font-semibold uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="px-5 py-3">Feature</th>
                  {PLANS.map((p) => (
                    <th key={p.id} className="px-5 py-3 text-center">{p.name}</th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {COMPARISON_ROWS.map((row) => (
                  <tr key={row.label} className="hover:bg-[#faf9f6]">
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

      <footer className="border-t border-[#e4e1d9] py-6 text-center text-xs text-zinc-500">
        TableFlow — Demo preloaded with sample menu, active orders, and 12 months of sales history.
      </footer>
    </div>
  );
}
