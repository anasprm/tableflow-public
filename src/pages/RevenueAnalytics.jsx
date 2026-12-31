import React, { useState, useEffect, useCallback } from 'react';
import {
  TrendingUp,
  TrendingDown,
  Download,
  Printer,
  Plus,
  Trash2,
  ChevronLeft,
  ChevronRight,
  Wallet,
  ReceiptText,
} from 'lucide-react';
import {
  ResponsiveContainer,
  ComposedChart,
  BarChart,
  Bar,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import { Link } from 'react-router-dom';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { formatMoney, formatMoneyCompact, formatMonthLabel, currentMonthKey, downloadCsv } from '../lib/format.js';
import { LoadingRows } from '../components/ui.jsx';
import CustomSelect from '../components/CustomSelect.jsx';
import { PremiumModal } from '../components/PremiumOverlay.jsx';

const PIE_COLORS = ['#d9480f', '#171a1c', '#71717a', '#166534', '#b45309'];

function shiftMonth(ym, delta) {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1 + delta, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export default function RevenueAnalytics() {
  const { restaurant } = useAuth();
  const sym = restaurant?.currency_symbol || '₹';

  const [month, setMonth] = useState(currentMonthKey());
  const [data, setData] = useState(null);
  const [dayPreview, setDayPreview] = useState(null);
  const [dayForm, setDayForm] = useState({ openingCash: '0', cashPaidOut: '0', countedCash: '', notes: '' });
  const [dayMsg, setDayMsg] = useState('');
  const [loadError, setLoadError] = useState('');
  const [expenseDeleteConfirm, setExpenseDeleteConfirm] = useState(null);
  const [expForm, setExpForm] = useState({
    expense_date: `${currentMonthKey()}-01`,
    category: 'ingredients',
    description: '',
    amount: '',
  });

  const load = useCallback(async () => {
    try {
      const [res, dc] = await Promise.all([
        apiFetch(`/api/admin/analytics/revenue?month=${month}`),
        apiFetch('/api/admin/day-close/preview').catch(() => null),
      ]);
      setData(res);
      if (dc) setDayPreview(dc);
    } catch (err) {
      setLoadError(err.message);
    }
  }, [month]);

  const submitDayClose = async (e) => {
    e.preventDefault();
    try {
      const res = await apiFetch('/api/admin/day-close', {
        method: 'POST',
        body: {
          openingCash: Number(dayForm.openingCash || 0),
          cashPaidOut: Number(dayForm.cashPaidOut || 0),
          countedCash: Number(dayForm.countedCash || 0),
          notes: dayForm.notes,
        },
      });
      setDayMsg(`Day closed (${res.dayClose.business_date}). Variance: ${formatMoney(res.dayClose.variance, sym)}`);
      setDayForm({ openingCash: '0', cashPaidOut: '0', countedCash: '', notes: '' });
      load();
    } catch (err) {
      setDayMsg(err.message);
    }
  };

  useEffect(() => {
    load();
    setExpForm((f) => ({ ...f, expense_date: `${month}-15` }));
  }, [month, load]);

  const handleExport = async () => {
    const csv = await apiFetch(`/api/admin/analytics/revenue/export?month=${month}`);
    downloadCsv(csv, `${restaurant?.slug || 'tableflow'}-revenue-${month}.csv`);
  };

  const addExpense = async (e) => {
    e.preventDefault();
    if (!expForm.description || !expForm.amount) return;
    await apiFetch('/api/admin/expenses', { method: 'POST', body: { ...expForm, amount: Number(expForm.amount) } });
    setExpForm({ ...expForm, description: '', amount: '' });
    load();
  };

  const deleteExpense = async (id) => {
    await apiFetch(`/api/admin/expenses/${id}`, { method: 'DELETE' });
    setExpenseDeleteConfirm(null);
    load();
  };

  if (!data) return <LoadingRows count={4} />;

  const { kpis } = data;
  const positiveGrowth = kpis.momGrowth >= 0;

  return (
    <div className="tf-page-shell mx-auto max-w-7xl space-y-5 p-4 lg:p-6">
      {loadError && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{loadError}</div>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#635bdb]">Financial intelligence</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#18202f]">Revenue &amp; Expenses</h1>
          <p className="mt-1 text-sm text-[#667085]">Sales, costs, payment mix, and profit in one clear view.</p>
        </div>
        <div className="no-print flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-0.5 rounded-lg border border-[#e5e3dc] bg-white p-0.5">
            <button onClick={() => setMonth(shiftMonth(month, -1))} className="rounded-md p-1.5 hover:bg-zinc-100"><ChevronLeft className="h-3.5 w-3.5" /></button>
            <input type="month" value={month} onChange={(e) => e.target.value && setMonth(e.target.value)} className="px-2 text-xs font-semibold text-zinc-900 outline-none" />
            <button onClick={() => setMonth(shiftMonth(month, 1))} className="rounded-md p-1.5 hover:bg-zinc-100"><ChevronRight className="h-3.5 w-3.5" /></button>
          </div>
          <button onClick={handleExport} className="tf-btn-secondary px-3 py-2 text-xs"><Download className="h-3.5 w-3.5" /> CSV</button>
          <button onClick={() => window.print()} className="tf-btn-dark px-3 py-2 text-xs"><Printer className="h-3.5 w-3.5" /> Print P&amp;L</button>
        </div>
      </div>

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="rounded-2xl border border-[#635bdb]/20 bg-[#635bdb] p-5 text-white shadow-[0_18px_40px_-28px_rgba(99,91,219,.55)]">
          <p className="text-xs font-semibold text-white/70">Net Sales ({formatMonthLabel(month)})</p>
          <p className="font-mono-num mt-2 text-[26px] font-bold leading-none tracking-tight">{formatMoney(kpis.netRevenue, sym)}</p>
          <p className={`mt-2.5 inline-flex items-center gap-1 text-xs font-medium ${positiveGrowth ? 'text-emerald-700' : 'text-red-600'}`}>
            {positiveGrowth ? <TrendingUp className="h-3.5 w-3.5" /> : <TrendingDown className="h-3.5 w-3.5" />}
            {positiveGrowth ? '+' : ''}{kpis.momGrowth}% vs {formatMonthLabel(data.prevMonth)}
          </p>
        </div>

        <div className="tf-card tf-card-interactive p-5">
          <p className="text-xs font-semibold text-[#5c646c]">Orders &amp; AOV</p>
          <p className="font-mono-num mt-2 text-[26px] font-bold leading-none tracking-tight text-zinc-950">{kpis.orders}</p>
          <p className="font-mono-num mt-2.5 text-xs text-[#5c646c]">
            AOV <span className="font-semibold text-zinc-900">{formatMoney(kpis.aov, sym)}</span> · Tips {formatMoney(kpis.tips, sym)}
          </p>
        </div>

        <div className="tf-card tf-card-interactive p-5">
          <div className="flex items-center justify-between text-xs text-[#5c646c]">
            <span className="font-semibold">Recorded Expenses</span>
            <span className="tf-icon-box"><Wallet className="h-4 w-4" /></span>
          </div>
          <p className="font-mono-num mt-2 text-[26px] font-bold leading-none tracking-tight text-zinc-950">{formatMoney(kpis.expenses, sym)}</p>
          <p className="mt-2.5 text-xs text-[#5c646c]">
            Used for Net Profit (no double-count)
          </p>
        </div>

        <div className={`rounded-[14px] border p-5 shadow-[0_1px_2px_rgba(18,32,25,0.05),0_8px_18px_-12px_rgba(18,32,25,0.18)] ${kpis.netProfit >= 0 ? 'border-emerald-200/90 bg-emerald-50/75' : 'border-red-200/90 bg-red-50/75'}`}>
          <p className="text-xs font-semibold text-zinc-700">Net Profit</p>
          <p className={`font-mono-num mt-2 text-[26px] font-bold leading-none tracking-tight ${kpis.netProfit >= 0 ? 'text-emerald-800' : 'text-red-700'}`}>
            {formatMoney(kpis.netProfit, sym)}
          </p>
          <p className="mt-2.5 text-xs font-medium text-zinc-700">
            Margin <span className="font-mono-num font-semibold">{kpis.profitMargin}%</span> · Est. Recipe COGS {formatMoney(kpis.cogs, sym)}
          </p>
        </div>
      </div>

      {/* Secondary metrics */}
      <div className="tf-card grid grid-cols-2 divide-y divide-zinc-100 sm:grid-cols-6 sm:divide-x sm:divide-y-0">
        {[
          ['Gross Sales', formatMoney(kpis.grossSales, sym), 'text-zinc-900'],
          ['Discounts', `-${formatMoney(kpis.discounts, sym)}`, 'text-red-700'],
          [`${restaurant?.tax_label || 'GST'} Liability`, formatMoney(kpis.taxCollected, sym), 'text-zinc-900'],
          ['Service Charge', formatMoney(kpis.serviceCharges || 0, sym), 'text-zinc-900'],
          ['Delivery Fees', formatMoney(kpis.deliveryFees, sym), 'text-zinc-900'],
          ['Voided / Refunded', `${kpis.refundedCount} (${formatMoney(kpis.refundedAmount, sym)})`, 'text-zinc-600'],
        ].map(([label, val, cls]) => (
          <div key={label} className="px-4 py-3">
            <p className="text-xs text-zinc-600">{label}</p>
            <p className={`font-mono-num mt-0.5 text-xs font-semibold ${cls}`}>{val}</p>
          </div>
        ))}
      </div>

      {/* Charts Row 1 */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="tf-card min-w-0 overflow-hidden p-5 lg:col-span-8">
          <h2 className="text-sm font-semibold text-zinc-900">12-Month Revenue vs Expenses &amp; Profit</h2>
          <p className="mb-4 text-xs text-zinc-500">Monthly trend</p>
          <div className="h-72 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%" debounce={60}>
              <ComposedChart data={data.twelveMonth}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e8e6df" vertical={false} />
                <XAxis dataKey="month" tickFormatter={(m) => formatMonthLabel(m).split(' ')[0]} tick={{ fontSize: 11, fill: '#71717a' }} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={(v) => formatMoneyCompact(v, sym)} tick={{ fontSize: 11, fill: '#71717a' }} axisLine={false} tickLine={false} width={52} />
                <Tooltip formatter={(val) => formatMoney(val, sym)} contentStyle={{ borderRadius: 8, borderColor: '#e5e3dc', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 11 }} />
                <Bar dataKey="revenue" name="Net Sales" fill="#d9480f" maxBarSize={28} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="expenses" name="Expenses" fill="#52525b" maxBarSize={28} radius={[3, 3, 0, 0]} isAnimationActive={false} />
                <Line type="monotone" dataKey="profit" name="Net Profit" stroke="#166534" strokeWidth={2} dot={{ r: 2.5 }} isAnimationActive={false} />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="tf-card min-w-0 p-5 lg:col-span-4">
          <h2 className="text-sm font-semibold text-zinc-900">Payment Methods</h2>
          <p className="mb-2 text-xs text-zinc-500">Share by tender type</p>
          <div className="h-64 w-full min-w-0">
            {data.byPayment.length === 0 ? (
              <div className="flex h-full items-center justify-center text-center text-xs text-zinc-500">
                No payment-method data for this month.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%" debounce={60}>
                <PieChart>
                  <Pie data={data.byPayment} dataKey="amount" nameKey="method" innerRadius={48} outerRadius={78} paddingAngle={2}>
                    {data.byPayment.map((_, idx) => <Cell key={idx} fill={PIE_COLORS[idx % PIE_COLORS.length]} />)}
                  </Pie>
                  <Tooltip formatter={(val) => formatMoney(val, sym)} contentStyle={{ borderRadius: 8, borderColor: '#e5e3dc', fontSize: 12 }} />
                  <Legend wrapperStyle={{ fontSize: 11 }} formatter={(v) => String(v).replace('_', ' ').toUpperCase()} />
                </PieChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {/* Charts Row 2 */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="tf-card min-w-0 overflow-hidden p-5 lg:col-span-7">
          <h2 className="text-sm font-semibold text-zinc-900">Daily Revenue · {formatMonthLabel(month)}</h2>
          <p className="mb-4 text-xs text-zinc-500">Dine-in, delivery, and pickup</p>
          <div className="h-64 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%" debounce={60}>
              <BarChart data={data.daily}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e8e6df" vertical={false} />
                <XAxis dataKey="day_num" tick={{ fontSize: 11, fill: '#71717a' }} axisLine={false} tickLine={false} />
                <YAxis tickFormatter={(v) => formatMoneyCompact(v, sym)} tick={{ fontSize: 11, fill: '#71717a' }} axisLine={false} tickLine={false} width={52} />
                <Tooltip formatter={(val) => formatMoney(val, sym)} contentStyle={{ borderRadius: 8, borderColor: '#e5e3dc', fontSize: 12 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="dine_in" name="Dine-In" stackId="s" fill="#d9480f" isAnimationActive={false} />
                <Bar dataKey="delivery" name="Delivery" stackId="s" fill="#171a1c" isAnimationActive={false} />
                <Bar dataKey="pickup" name="Pickup" stackId="s" fill="#a1a1aa" radius={[2, 2, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="tf-card min-w-0 overflow-hidden p-5 lg:col-span-5">
          <h2 className="text-sm font-semibold text-zinc-900">Peak Hours</h2>
          <p className="mb-4 text-xs text-zinc-500">Orders by hour of day</p>
          <div className="h-64 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%" debounce={60}>
              <BarChart data={data.peakHours}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e8e6df" vertical={false} />
                <XAxis dataKey="hour" tickFormatter={(h) => `${h}:00`} tick={{ fontSize: 11, fill: '#71717a' }} axisLine={false} tickLine={false} />
                <YAxis tick={{ fontSize: 11, fill: '#71717a' }} axisLine={false} tickLine={false} width={36} />
                <Tooltip labelFormatter={(h) => `${h}:00 – ${h}:59`} contentStyle={{ borderRadius: 8, borderColor: '#e5e3dc', fontSize: 12 }} />
                <Bar dataKey="orders" name="Orders" fill="#171a1c" maxBarSize={26} radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      {/* Bottom Row */}
      <div className="grid gap-5 lg:grid-cols-12">
        <div className="tf-card overflow-hidden lg:col-span-6">
          <div className="border-b border-zinc-100 px-5 py-3.5">
            <h2 className="text-sm font-semibold text-zinc-900">Top Dishes ({formatMonthLabel(month)})</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-zinc-100 bg-[#f5f4f0] text-xs font-medium uppercase text-zinc-400">
                <tr>
                  <th className="px-5 py-2.5">Dish</th>
                  <th className="px-5 py-2.5 text-right">Qty</th>
                  <th className="px-5 py-2.5 text-right">Revenue</th>
                  <th className="px-5 py-2.5 text-right">Gross Profit</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100">
                {data.topItems.map((it) => (
                  <tr key={it.name} className="hover:bg-[#f5f4f0]">
                    <td className="px-5 py-2.5 font-medium text-zinc-900">{it.name}</td>
                    <td className="font-mono-num px-5 py-2.5 text-right text-zinc-500">{it.qty}</td>
                    <td className="font-mono-num px-5 py-2.5 text-right font-semibold">{formatMoney(it.revenue, sym)}</td>
                    <td className="font-mono-num px-5 py-2.5 text-right font-semibold text-emerald-700">{formatMoney(it.gross_profit, sym)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="tf-card p-5 lg:col-span-6">
          <h2 className="mb-3 flex items-center gap-2 text-sm font-semibold text-zinc-900">
            <ReceiptText className="h-4 w-4 text-zinc-500" /> Monthly Expenses
          </h2>
          <form onSubmit={addExpense} className="no-print mb-4 grid grid-cols-12 gap-2">
            <CustomSelect
              ariaLabel="Expense category"
              value={expForm.category}
              onChange={(val) => setExpForm({ ...expForm, category: val })}
              className="col-span-4 w-full"
              options={[
                { value: 'ingredients', label: 'Ingredients' },
                { value: 'payroll', label: 'Payroll' },
                { value: 'rent', label: 'Rent' },
                { value: 'utilities', label: 'Utilities' },
                { value: 'delivery_ops', label: 'Delivery Ops' },
                { value: 'marketing', label: 'Marketing' },
                { value: 'other', label: 'Other' },
              ]}
            />
            <input required placeholder="Description" value={expForm.description} onChange={(e) => setExpForm({ ...expForm, description: e.target.value })} className="tf-input col-span-4 px-2.5 py-1.5 text-xs" />
            <input required type="number" placeholder={sym} value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} className="tf-input col-span-2 px-2 py-1.5 text-xs" />
            <button type="submit" className="tf-btn-dark col-span-2 py-1.5"><Plus className="h-4 w-4" /></button>
          </form>

          <div className="max-h-64 space-y-2 overflow-y-auto">
            {data.expenses.length === 0 ? (
              <p className="py-6 text-center text-xs text-zinc-400">No expenses for {formatMonthLabel(month)}.</p>
            ) : (
              data.expenses.map((ex) => (
                <div key={ex.id} className="flex items-center justify-between gap-2 rounded-lg border border-[#e5e3dc] bg-[#f5f4f0] px-3 py-2 text-xs">
                  <div className="min-w-0">
                    <span className="inline-block rounded bg-white px-1.5 py-0.5 text-xs font-semibold uppercase text-zinc-700 ring-1 ring-zinc-200">
                      {ex.category.replace('_', ' ')}
                    </span>
                    <p className="mt-0.5 truncate font-medium text-zinc-800">{ex.description}</p>
                  </div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono-num font-semibold text-zinc-900">{formatMoney(ex.amount, sym)}</span>
                    <button onClick={() => setExpenseDeleteConfirm(ex)} className="no-print text-zinc-400 hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Day Close / Z-Report */}
      {dayPreview && (
        <div className="tf-card p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-semibold text-zinc-900">Day Close / Z-Report ({dayPreview.businessDate})</h2>
              <p className="text-xs text-zinc-600">Reconcile drawer cash before closing today&apos;s shift.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {dayPreview.openBillCount > 0 && (
                <span className="rounded-md border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-medium text-amber-900">
                  {dayPreview.openBillCount} open bill(s) still unpaid
                </span>
              )}
              {expenseDeleteConfirm && (
                <PremiumModal
                  open
                  onClose={() => setExpenseDeleteConfirm(null)}
                  title={`Delete ${expenseDeleteConfirm.description}?`}
                  description={`${formatMoney(expenseDeleteConfirm.amount, sym)} · ${expenseDeleteConfirm.category.replace('_', ' ')}`}
                  tone="danger"
                  size="sm"
                  footer={
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setExpenseDeleteConfirm(null)} className="tf-btn-secondary flex-1 py-2 text-xs">Cancel</button>
                      <button type="button" onClick={() => deleteExpense(expenseDeleteConfirm.id)} className="flex-1 rounded-lg bg-red-700 py-2 text-xs font-semibold text-white">Delete Expense</button>
                    </div>
                  }
                >
                  <p className="text-xs leading-relaxed text-zinc-600">This removes the expense from the selected month totals and P&amp;L.</p>
                </PremiumModal>
              )}
              <Link to="/app/day-close" className="tf-btn-secondary px-3 py-1.5 text-xs">
                Open Full Day Close Page
              </Link>
            </div>
          </div>
          <div className="mt-4 grid gap-3 text-xs sm:grid-cols-5">
            <div className="rounded-lg border border-[#e5e3dc] bg-[#f5f4f0] p-3">
              <p className="text-zinc-600">Paid Today</p>
              <p className="font-mono-num mt-0.5 text-base font-bold text-zinc-950">{dayPreview.paidCount ?? dayPreview.billCount}</p>
            </div>
            <div className="rounded-lg border border-[#e5e3dc] bg-[#f5f4f0] p-3">
              <p className="text-zinc-600">Open Bills</p>
              <p className="font-mono-num mt-0.5 text-base font-bold text-amber-700">{dayPreview.openBillCount || 0}</p>
            </div>
            <div className="rounded-lg border border-[#e5e3dc] bg-[#f5f4f0] p-3">
              <p className="text-zinc-600">Voided Today</p>
              <p className="font-mono-num mt-0.5 text-base font-bold text-zinc-800">{dayPreview.voidedCount || 0}</p>
            </div>
            <div className="rounded-lg border border-[#e5e3dc] bg-[#f5f4f0] p-3">
              <p className="text-zinc-600">Total Collected</p>
              <p className="font-mono-num mt-0.5 text-base font-bold text-zinc-950">{formatMoney(dayPreview.totalSales, sym)}</p>
            </div>
            <div className="rounded-lg border border-[#e5e3dc] bg-[#f5f4f0] p-3">
              <p className="text-zinc-600">Expected Cash</p>
              <p className="font-mono-num mt-0.5 text-base font-bold text-[#166534]">
                {formatMoney(Number(dayForm.openingCash || 0) + Number(dayPreview.cashSales || 0) - Number(dayPreview.cashRefunds || 0) - Number(dayForm.cashPaidOut || 0), sym)}
              </p>
            </div>
          </div>
          <form onSubmit={submitDayClose} className="no-print mt-4 grid gap-3 sm:grid-cols-5 sm:items-end">
            <div>
              <label className="tf-label">Opening cash ({sym})</label>
              <input type="number" value={dayForm.openingCash} onChange={(e) => setDayForm({ ...dayForm, openingCash: e.target.value })} className="tf-input px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="tf-label">Cash paid out ({sym})</label>
              <input type="number" value={dayForm.cashPaidOut} onChange={(e) => setDayForm({ ...dayForm, cashPaidOut: e.target.value })} className="tf-input px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="tf-label">Counted cash ({sym}) *</label>
              <input required type="number" placeholder="Enter total" value={dayForm.countedCash} onChange={(e) => setDayForm({ ...dayForm, countedCash: e.target.value })} className="tf-input px-3 py-2 text-xs" />
            </div>
            <div>
              <label className="tf-label">Note</label>
              <input placeholder="Required if variance" value={dayForm.notes} onChange={(e) => setDayForm({ ...dayForm, notes: e.target.value })} className="tf-input px-3 py-2 text-xs" />
            </div>
            <button type="submit" className="tf-btn-dark px-3 py-2 text-xs">Close Day</button>
          </form>
          {dayMsg && <p className="mt-2 text-xs font-medium text-emerald-800">{dayMsg}</p>}
        </div>
      )}
    </div>
  );
}
