import React, { useState, useEffect, useCallback } from 'react';
import {
  Plus,
  QrCode,
  Printer,
  Trash2,
  Users,
  X,
  CreditCard,
  Banknote,
  Smartphone,
  Percent,
  CheckCircle2,
  UtensilsCrossed,
  Clock,
} from 'lucide-react';
import { apiFetch } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { useRealtime } from '../context/RealtimeContext.jsx';
import { formatMoney, formatElapsed } from '../lib/format.js';
import { StatusPill, DietaryDot } from '../components/Badges.jsx';
import QRModal from '../components/QRModal.jsx';
import CustomSelect from '../components/CustomSelect.jsx';
import FloorPlanCanvas from '../components/FloorPlanCanvas.jsx';
import { ReceiptPrintModal } from '../components/ReceiptPrint.jsx';
import { planHasFeature } from '../lib/plans.js';

export default function TablesPOS() {
  const { restaurant, user } = useAuth();
  const canEditLayout = user?.role === 'owner' || user?.role === 'manager';
  const { subscribe } = useRealtime();
  const sym = restaurant?.currency_symbol || '₹';
  const hasTableQr = planHasFeature(restaurant?.plan, 'table_qr');

  const [tables, setTables] = useState([]);
  const [menu, setMenu] = useState({ categories: [], items: [] });
  const [zoneFilter, setZoneFilter] = useState('All');
  const [selectedTableId, setSelectedTableId] = useState(null);
  const [posOpen, setPosOpen] = useState(false);
  const [posCat, setPosCat] = useState('all');
  const [posCart, setPosCart] = useState([]);
  const [sending, setSending] = useState(false);
  const [cashModal, setCashModal] = useState({ open: false, received: '' });
  const [confirmPayModal, setConfirmPayModal] = useState({ open: false, method: '', ref: '' });
  const [splitModal, setSplitModal] = useState({ open: false, guests: 2, method: 'upi_qr' });
  const [reserveModal, setReserveModal] = useState({ open: false, name: '', phone: '', at: '' });
  const [tableOpModal, setTableOpModal] = useState({ open: false, mode: 'move', targetId: '' });
  const [viewMode, setViewMode] = useState('grid');
  const [editLayout, setEditLayout] = useState(false);
  const [qrModal, setQrModal] = useState({ open: false, mode: 'payment', table: null, bill: null });
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [addTableOpen, setAddTableOpen] = useState(false);
  const [newTable, setNewTable] = useState({ code: '', name: '', zone: 'Main Hall', capacity: 4 });
  const [discountInput, setDiscountInput] = useState({ type: 'percent', value: '' });
  const [tipInput, setTipInput] = useState('');
  const [payMsg, setPayMsg] = useState('');
  const [loadError, setLoadError] = useState('');

  const loadData = useCallback(async () => {
    try {
      const [tRes, mRes] = await Promise.all([apiFetch('/api/admin/tables'), apiFetch('/api/admin/menu')]);
      setTables(tRes.tables || []);
      setMenu(mRes);
      setSelectedTableId((prev) => prev || tRes.tables?.find((t) => t.activeBill)?.id || tRes.tables?.[0]?.id || null);
    } catch (err) {
      setLoadError(err.message);
    }
  }, []);

  useEffect(() => {
    loadData();
    return subscribe((evt) => {
      if (['order_created', 'order_updated', 'bill_updated', 'bill_paid', 'table_updated', 'alert_created', 'menu_updated'].includes(evt.type)) {
        loadData();
      }
    });
  }, [loadData, subscribe]);

  const zones = ['All', ...new Set(tables.map((t) => t.zone))];
  const visibleTables = zoneFilter === 'All' ? tables : tables.filter((t) => t.zone === zoneFilter);
  const selectedTable = tables.find((t) => t.id === selectedTableId) || null;
  const activeBill = selectedTable?.activeBill || null;

  const toast = (m) => {
    setPayMsg(m);
    setTimeout(() => setPayMsg(''), 3500);
  };

  const addPosItem = (item) => {
    setPosCart((prev) => {
      const idx = prev.findIndex((c) => c.menuItemId === item.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [...prev, { menuItemId: item.id, name: item.name, price: item.price, quantity: 1 }];
    });
  };

  const sendPosOrder = async () => {
    if (!selectedTable || posCart.length === 0 || sending) return;
    setSending(true);
    try {
      const clientRequestId = `${selectedTable.id}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      await apiFetch('/api/admin/orders', {
        method: 'POST',
        body: {
          tableId: selectedTable.id,
          channel: 'dine_in',
          clientRequestId,
          items: posCart.map((c) => ({ menuItemId: c.menuItemId, quantity: c.quantity })),
          customerName: activeBill?.customer_name || `Table ${selectedTable.code} Guest`,
        },
      });
      setPosCart([]);
      setPosOpen(false);
      await loadData();
      toast(`Order sent to kitchen & added to Table ${selectedTable.code}`);
    } catch (err) {
      toast(err.message);
    } finally {
      setSending(false);
    }
  };

  const toggleServiceCharge = async () => {
    if (!activeBill) return;
    const next = activeBill.apply_service_charge ? 0 : 1;
    await apiFetch(`/api/admin/bills/${activeBill.id}`, {
      method: 'PATCH',
      body: { apply_service_charge: next },
    });
    loadData();
    toast(next ? 'Service charge added (guest consent)' : 'Service charge removed');
  };

  const runTableOp = async (e) => {
    e.preventDefault();
    if (!selectedTable || !tableOpModal.targetId) return;
    try {
      const endpoint = tableOpModal.mode === 'merge' ? 'merge' : 'move';
      await apiFetch(`/api/admin/tables/${selectedTable.id}/${endpoint}`, {
        method: 'POST',
        body: { targetTableId: Number(tableOpModal.targetId) },
      });
      setTableOpModal({ open: false, mode: 'move', targetId: '' });
      setSelectedTableId(Number(tableOpModal.targetId));
      loadData();
      toast(tableOpModal.mode === 'merge' ? 'Tables merged' : 'Table moved');
    } catch (err) {
      toast(err.message);
    }
  };

  const applyDiscount = async () => {
    if (!activeBill) return;
    const val = Number(discountInput.value || 0);
    await apiFetch(`/api/admin/bills/${activeBill.id}`, {
      method: 'PATCH',
      body: {
        discount_type: discountInput.type,
        discount_value: val,
        discount_label: val > 0 ? (discountInput.type === 'percent' ? `${val}% Off` : `${sym}${val} Off`) : '',
      },
    });
    setDiscountInput({ ...discountInput, value: '' });
    loadData();
    toast('Discount updated');
  };

  const applyTip = async () => {
    if (!activeBill) return;
    await apiFetch(`/api/admin/bills/${activeBill.id}`, {
      method: 'PATCH',
      body: { tip_amount: Number(tipInput || 0) },
    });
    setTipInput('');
    loadData();
    toast('Tip updated');
  };

  const voidItem = async (itemId) => {
    try {
      await apiFetch(`/api/admin/order-items/${itemId}`, {
        method: 'PATCH',
        body: { item_status: 'voided', void_reason: 'Removed by staff' },
      });
      loadData();
      toast('Item voided');
    } catch (err) {
      toast(err.message);
    }
  };

  const settleBill = async (amount, method, utrRef = '') => {
    if (!activeBill) return;
    try {
      await apiFetch(`/api/admin/bills/${activeBill.id}/pay`, { method: 'POST', body: { amount, method, utrRef } });
      setQrModal({ open: false, mode: 'payment', table: null, bill: null });
      setCashModal({ open: false, received: '' });
      setConfirmPayModal({ open: false, method: '', ref: '' });
      await loadData();
      toast(`Payment recorded (${method.toUpperCase()})`);
    } catch (err) {
      toast(err.message);
    }
  };

  const unservedCount = activeBill
    ? (activeBill.items || []).filter((i) => !['served', 'voided'].includes(i.item_status) && i.kitchen_status !== 'served').reduce((s, i) => s + Number(i.quantity || 1), 0)
    : 0;

  const selectTable = (id) => {
    setSelectedTableId(id);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      setTimeout(() => {
        document.getElementById('pos-bill-panel')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    }
  };

  const createTable = async (e) => {
    e.preventDefault();
    try {
      await apiFetch('/api/admin/tables', { method: 'POST', body: newTable });
      setAddTableOpen(false);
      setNewTable({ code: '', name: '', zone: 'Main Hall', capacity: 4 });
      loadData();
    } catch (err) {
      toast(err.message);
    }
  };

  const saveTablePosition = async (tableId, pos_x, pos_y) => {
    try {
      await apiFetch(`/api/admin/tables/${tableId}/position`, { method: 'POST', body: { pos_x, pos_y } });
      setTables((prev) => prev.map((t) => (t.id === tableId ? { ...t, pos_x, pos_y } : t)));
    } catch (err) {
      toast(err.message);
    }
  };

  const printThermalReceipt = async () => {
    if (!activeBill) return;
    try {
      await apiFetch(`/api/admin/print/receipt/${activeBill.id}`, { method: 'POST' });
      toast(`Sent ${activeBill.invoice_no} to thermal printer`);
    } catch (err) {
      toast(`Print queued as failed: ${err.message}`);
    }
  };

  const posMenuItems = menu.items.filter((i) => i.is_available && (posCat === 'all' || String(i.category_id) === String(posCat)));

  return (
    <div className="tf-page-shell mx-auto max-w-7xl p-4 lg:p-6">
      {loadError && <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{loadError}</div>}
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#635bdb]">Floor operations</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#18202f]">Tables &amp; POS</h1>
          <p className="mt-1 text-sm text-[#667085]">Select a table, start an order, or settle the active bill.</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-[#e5e3dc] bg-[#efede8] p-0.5">
            <button
              onClick={() => { setViewMode('grid'); setEditLayout(false); }}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${viewMode === 'grid' ? 'bg-white text-zinc-950 shadow-xs' : 'text-zinc-600'}`}
            >
              Grid
            </button>
            <button
              onClick={() => setViewMode('floor')}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${viewMode === 'floor' ? 'bg-white text-zinc-950 shadow-xs' : 'text-zinc-600'}`}
            >
              Floor Plan
            </button>
          </div>
          {viewMode === 'floor' && canEditLayout && (
            <button
              onClick={() => setEditLayout((v) => !v)}
              className={editLayout ? 'tf-btn-primary px-3 py-2 text-xs' : 'tf-btn-secondary px-3 py-2 text-xs'}
            >
              {editLayout ? 'Done Arranging' : 'Edit Layout'}
            </button>
          )}
          <div className="flex rounded-lg border border-[#e5e3dc] bg-[#efede8] p-0.5">
            {zones.map((z) => (
              <button
                key={z}
                onClick={() => setZoneFilter(z)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  zoneFilter === z ? 'bg-white text-zinc-950 shadow-xs' : 'text-zinc-500 hover:text-zinc-800'
                }`}
              >
                {z}
              </button>
            ))}
          </div>
          <button onClick={() => setAddTableOpen(true)} className="tf-btn-dark px-3.5 py-2 text-xs">
            <Plus className="h-3.5 w-3.5" /> Add Table
          </button>
        </div>
      </div>

      {payMsg && (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2 text-xs font-medium text-emerald-800">
          {payMsg}
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="lg:col-span-7">
          {viewMode === 'floor' ? (
            <FloorPlanCanvas
              tables={visibleTables}
              selectedTableId={selectedTableId}
              onSelect={selectTable}
              editMode={editLayout}
              onSavePosition={saveTablePosition}
              currencySymbol={sym}
            />
          ) : (
          <div className="grid gap-3 sm:grid-cols-2 md:grid-cols-3">
            {visibleTables.map((t) => {
              const selected = t.id === selectedTableId;
              const accentBar =
                t.status === 'billing'
                  ? 'bg-[#d9480f]'
                  : t.status === 'occupied'
                    ? 'bg-amber-500'
                    : t.status === 'reserved'
                      ? 'bg-blue-500'
                      : 'bg-emerald-600';
              return (
                <button
                  key={t.id}
                  onClick={() => selectTable(t.id)}
                  className={`relative flex min-h-[184px] flex-col overflow-hidden rounded-2xl border bg-white p-4 text-left shadow-[0_14px_35px_-28px_rgba(24,32,47,.35)] transition hover:-translate-y-1 hover:border-[#b9b5f4] hover:shadow-[0_22px_45px_-30px_rgba(99,91,219,.32)] ${
                    selected ? 'border-[#635bdb] ring-2 ring-[#635bdb]/20' : 'border-[#e2e5ec]'
                  }`}
                >
                  <span aria-hidden="true" className={`absolute inset-x-0 top-0 h-1 ${accentBar}`} />
                  <div className="flex w-full items-center justify-between gap-2 pt-0.5">
                    <span className="font-mono-num text-xl font-bold text-[#18202f]">{t.code}</span>
                    <StatusPill status={t.status} />
                  </div>
                  <p className="mt-1 truncate text-sm font-medium text-[#667085]">{t.name}</p>
                  <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs text-[#5c646c]">
                    <span className="inline-flex items-center gap-1 rounded-md bg-[#f2f0ec] px-1.5 py-0.5 font-medium"><Users className="h-3 w-3" /> {t.capacity}</span>
                    <span>{t.zone}</span>
                    {t.seated_at && (
                      <span className="font-mono-num inline-flex items-center gap-0.5"><Clock className="h-3 w-3" /> {formatElapsed(t.seated_at)}</span>
                    )}
                  </div>
                  <div className="mt-auto flex w-full items-center justify-between border-t border-[#eceef4] pt-3">
                    {t.activeBill ? (
                      <span className="font-mono-num text-base font-bold text-[#635bdb]">
                        {formatMoney(t.activeBill.total_amount, sym)}
                      </span>
                    ) : (
                      <span className={`text-xs font-semibold ${t.status === 'reserved' ? 'text-amber-700' : 'text-emerald-700'}`}>
                        {t.status === 'reserved' ? (t.reserved_at ? `Reserved ${t.reserved_at}` : 'Reserved') : 'Available'}
                      </span>
                    )}
                    {hasTableQr && (
                      <span
                        onClick={(e) => {
                          e.stopPropagation();
                          setQrModal({ open: true, mode: 'menu', table: t, bill: null });
                        }}
                        title="Show Table Menu QR"
                        className="rounded-lg border border-[#e4e2da] bg-[#f5f4f0] p-1.5 text-zinc-700 hover:border-[#cbc8c0] hover:bg-white hover:text-[#d9480f]"
                      >
                        <QrCode className="h-3.5 w-3.5" />
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
          )}
        </div>

        <div id="pos-bill-panel" className="scroll-mt-16 lg:col-span-5">
          {selectedTable ? (
            <div className="tf-card-elevated sticky top-[4.5rem] p-5">
              <div className="flex items-start justify-between border-b border-zinc-100 pb-4">
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="font-mono-num text-xl font-bold text-zinc-950">{selectedTable.code}</h2>
                    <StatusPill status={selectedTable.status} />
                  </div>
                  <p className="mt-0.5 text-xs text-zinc-500">{selectedTable.name} · {selectedTable.zone} · {selectedTable.capacity} seats</p>
                </div>
                {hasTableQr && (
                  <button
                    onClick={() => setQrModal({ open: true, mode: 'menu', table: selectedTable, bill: null })}
                    className="tf-btn-secondary px-2.5 py-1.5 text-xs"
                  >
                    <QrCode className="h-3.5 w-3.5 text-[#d9480f]" /> Menu QR
                  </button>
                )}
              </div>

              <button
                onClick={() => {
                  setPosCart([]);
                  setPosOpen(true);
                }}
                className="tf-btn-dark mt-4 w-full py-2.5 text-xs"
              >
                <UtensilsCrossed className="h-3.5 w-3.5" />
                {activeBill ? 'Add Order to Bill & Kitchen' : 'Start Table Order'}
              </button>

              {activeBill ? (
                <>
                  <div className="mt-4 flex items-center justify-between text-xs">
                    <span className="font-mono-num font-semibold text-zinc-800">{activeBill.invoice_no}</span>
                    <span className="text-zinc-500">{activeBill.customer_name}</span>
                  </div>

                  <div className="mt-2.5 max-h-56 divide-y divide-zinc-100 overflow-y-auto rounded-lg border border-[#e5e3dc] bg-[#f5f4f0] px-3">
                    {(activeBill.items || []).map((it) => {
                      const voided = it.item_status === 'voided';
                      const lineTotal =
                        (Number(it.unit_price) + (it.modifiers || []).reduce((s, m) => s + Number(m.price || 0), 0)) *
                        Number(it.quantity);
                      return (
                        <div key={it.id} className={`flex items-center justify-between gap-2 py-2.5 text-xs ${voided ? 'opacity-40 line-through' : ''}`}>
                          <div className="min-w-0">
                            <p className="truncate font-medium text-zinc-900">{it.quantity}× {it.name}</p>
                            <p className="text-xs text-zinc-500">{it.order_no} · {it.source === 'qr_menu' ? 'QR' : 'POS'} · {it.item_status}</p>
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="font-mono-num font-semibold text-zinc-900">{formatMoney(lineTotal, sym)}</span>
                            {!voided && (
                              <button onClick={() => voidItem(it.id)} title="Void item" className="text-zinc-400 hover:text-red-600">
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>

                  <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-600">Add discount</label>
                      <div className="flex gap-1">
                        <CustomSelect
                          ariaLabel="Discount type"
                          value={discountInput.type}
                          onChange={(val) => setDiscountInput({ ...discountInput, type: val })}
                          className="w-[62px] shrink-0"
                          buttonClassName="h-[34px] px-2.5"
                          options={[
                            { value: 'percent', label: '%' },
                            { value: 'flat', label: sym },
                          ]}
                        />
                        <input
                          type="number"
                          placeholder="Amount"
                          value={discountInput.value}
                          onChange={(e) => setDiscountInput({ ...discountInput, value: e.target.value })}
                          className="tf-input px-2 py-1.5 text-xs"
                        />
                        <button onClick={applyDiscount} className="tf-btn-secondary px-2.5 text-xs">Apply</button>
                      </div>
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-medium text-zinc-600">Add tip ({sym})</label>
                      <div className="flex gap-1">
                        <input
                          type="number"
                          placeholder={`Tip in ${sym}`}
                          value={tipInput}
                          onChange={(e) => setTipInput(e.target.value)}
                          className="tf-input px-2 py-1.5 text-xs"
                        />
                        <button onClick={applyTip} className="tf-btn-secondary px-2.5 text-xs">Apply</button>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 space-y-1 border-t border-dashed border-zinc-200 pt-3 text-xs">
                    <div className="flex justify-between text-zinc-600"><span>Subtotal</span><span className="font-mono-num">{formatMoney(activeBill.subtotal, sym)}</span></div>
                    {Number(activeBill.discount_amount) > 0 && (
                      <div className="flex justify-between text-emerald-700"><span>Discount</span><span className="font-mono-num">-{formatMoney(activeBill.discount_amount, sym)}</span></div>
                    )}
                    {restaurant?.split_tax ? (
                      <>
                        <div className="flex justify-between text-zinc-600"><span>CGST ({Number(restaurant.tax_rate || 0) / 2}%)</span><span className="font-mono-num">{formatMoney(Number(activeBill.tax_amount) / 2, sym)}</span></div>
                        <div className="flex justify-between text-zinc-600"><span>SGST ({Number(restaurant.tax_rate || 0) / 2}%)</span><span className="font-mono-num">{formatMoney(Number(activeBill.tax_amount) / 2, sym)}</span></div>
                      </>
                    ) : (
                      <div className="flex justify-between text-zinc-600"><span>{restaurant?.tax_label} ({restaurant?.tax_rate}%)</span><span className="font-mono-num">{formatMoney(activeBill.tax_amount, sym)}</span></div>
                    )}
                    {Number(restaurant?.service_charge_rate || 0) > 0 && (
                      <label className="flex cursor-pointer items-center justify-between text-zinc-600">
                        <span className="flex items-center gap-1.5">
                          <input type="checkbox" checked={!!activeBill.apply_service_charge} onChange={toggleServiceCharge} className="accent-[#d9480f]" />
                          Service charge ({restaurant.service_charge_rate}%, opt-in)
                        </span>
                        <span className="font-mono-num">{formatMoney(activeBill.service_charge || 0, sym)}</span>
                      </label>
                    )}
                    {Number(activeBill.tip_amount) > 0 && (
                      <div className="flex justify-between text-zinc-600"><span>Tip</span><span className="font-mono-num">{formatMoney(activeBill.tip_amount, sym)}</span></div>
                    )}
                    {Math.abs(Number(activeBill.round_off || 0)) > 0.001 && (
                      <div className="flex justify-between text-zinc-500"><span>Round-off</span><span className="font-mono-num">{Number(activeBill.round_off) >= 0 ? '+' : ''}{formatMoney(activeBill.round_off, sym)}</span></div>
                    )}
                    <div className="flex justify-between border-t border-zinc-200 pt-2 text-base font-bold text-zinc-950">
                      <span>Balance Due</span>
                      <span className="font-mono-num text-[#d9480f]">{formatMoney(activeBill.balance_due, sym)}</span>
                    </div>
                  </div>

                  <button
                    onClick={() => setQrModal({ open: true, mode: 'payment', table: selectedTable, bill: activeBill })}
                    className="tf-btn-primary mt-4 w-full py-2.5 text-sm"
                  >
                    <QrCode className="h-4 w-4" /> Generate Payment QR ({formatMoney(activeBill.balance_due, sym)})
                  </button>

                  {unservedCount > 0 && (
                    <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950">
                      Warning: {unservedCount} item{unservedCount === 1 ? '' : 's'} not yet served. Unfinished tickets remain visible in Kitchen marked Paid.
                    </p>
                  )}

                  <div className="mt-2.5 grid grid-cols-4 gap-1.5">
                    <button onClick={() => setCashModal({ open: true, received: String(activeBill.balance_due) })} className="tf-btn-secondary flex-col gap-0.5 py-2 text-xs">
                      <Banknote className="h-3.5 w-3.5" /> Cash
                    </button>
                    <button onClick={() => setConfirmPayModal({ open: true, method: 'card', ref: '' })} className="tf-btn-secondary flex-col gap-0.5 py-2 text-xs">
                      <CreditCard className="h-3.5 w-3.5" /> Card
                    </button>
                    <button onClick={() => setConfirmPayModal({ open: true, method: 'upi_qr', ref: '' })} className="tf-btn-secondary flex-col gap-0.5 py-2 text-xs">
                      <Smartphone className="h-3.5 w-3.5" /> UPI
                    </button>
                    <button onClick={() => setReceiptOpen(true)} className="tf-btn-secondary flex-col gap-0.5 py-2 text-xs">
                      <Printer className="h-3.5 w-3.5" /> Receipt
                    </button>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    <button onClick={() => setSplitModal({ open: true, guests: Math.max(2, activeBill.guest_count || 2), method: 'upi_qr' })} className="tf-btn-secondary py-1.5 text-xs">
                      Split Bill
                    </button>
                    <button onClick={() => setTableOpModal({ open: true, mode: 'move', targetId: '' })} className="tf-btn-secondary py-1.5 text-xs">
                      Move Table
                    </button>
                    <button onClick={() => setTableOpModal({ open: true, mode: 'merge', targetId: '' })} className="tf-btn-secondary py-1.5 text-xs">
                      Merge Table
                    </button>
                    <button onClick={printThermalReceipt} className="tf-btn-secondary py-1.5 text-xs">
                      Thermal Print
                    </button>
                  </div>
                </>
              ) : selectedTable.status === 'reserved' ? (
                <div className="mt-5 rounded-lg border border-amber-300 bg-amber-50 p-6 text-center">
                  <Clock className="mx-auto h-7 w-7 text-amber-700" />
                  <p className="mt-2 text-sm font-bold text-amber-950">Reserved</p>
                  <p className="mt-1 text-xs font-medium text-amber-900">
                    {selectedTable.reserved_for || 'Guest details not added'}
                    {selectedTable.reserved_at ? ` · ${selectedTable.reserved_at}` : ''}
                  </p>
                  <div className="mt-3 flex justify-center gap-2">
                    <button
                      onClick={async () => {
                        await apiFetch(`/api/admin/tables/${selectedTable.id}`, { method: 'PATCH', body: { status: 'available', reserved_for: '', reserved_phone: '', reserved_at: '' } });
                        loadData();
                        toast(`Cleared reservation on ${selectedTable.code}`);
                      }}
                      className="tf-btn-secondary px-3 py-1.5 text-xs"
                    >
                      Clear Reservation
                    </button>
                  </div>
                </div>
              ) : (
                <div className="mt-5 rounded-lg border border-dashed border-[#d0cec6] bg-[#f5f4f0] p-8 text-center">
                  <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-600/70" />
                  <p className="mt-2 text-xs font-semibold text-zinc-800">Table available</p>
                  <p className="mt-1 text-xs text-zinc-500">Start an order above, reserve a time slot, or share the Menu QR.</p>
                  <button
                    onClick={() => setReserveModal({ open: true, name: '', phone: '', at: '19:30' })}
                    className="tf-btn-secondary mt-3 px-3 py-1.5 text-xs"
                  >
                    Reserve Table
                  </button>
                </div>
              )}
            </div>
          ) : null}
        </div>
      </div>

      {/* POS Modal */}
      {posOpen && selectedTable && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setPosOpen(false)}>
          <div className="flex max-h-[88vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[#e5e3dc] bg-white shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-zinc-100 px-5 py-3.5">
              <div>
                <h3 className="text-sm font-semibold text-zinc-900">New Order · Table {selectedTable.code}</h3>
                <p className="text-xs text-zinc-500">Sends to kitchen display and adds to open bill</p>
              </div>
              <button onClick={() => setPosOpen(false)} className="rounded-lg p-1 text-zinc-400 hover:bg-zinc-100"><X className="h-4 w-4" /></button>
            </div>
            <div className="grid min-h-0 flex-1 overflow-hidden md:grid-cols-12">
              <div className="flex flex-col overflow-hidden border-r border-zinc-100 p-4 md:col-span-8">
                <div className="no-scrollbar mb-3 flex gap-1.5 overflow-x-auto">
                  <button onClick={() => setPosCat('all')} className={`shrink-0 rounded-lg px-3 py-1 text-xs font-medium ${posCat === 'all' ? 'bg-[#171a1c] text-white' : 'bg-[#efede8] text-zinc-600'}`}>All</button>
                  {menu.categories.map((c) => (
                    <button key={c.id} onClick={() => setPosCat(c.id)} className={`shrink-0 rounded-lg px-3 py-1 text-xs font-medium ${String(posCat) === String(c.id) ? 'bg-[#171a1c] text-white' : 'bg-[#efede8] text-zinc-600'}`}>{c.name}</button>
                  ))}
                </div>
                <div className="grid grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-3">
                  {posMenuItems.map((it) => (
                    <button
                      key={it.id}
                      onClick={() => addPosItem(it)}
                      className="rounded-lg border border-[#e5e3dc] bg-white p-3 text-left transition hover:border-[#d9480f] hover:bg-[#fff4ee]/40"
                    >
                      <DietaryDot dietary={it.dietary} />
                      <p className="mt-1.5 line-clamp-2 text-xs font-semibold text-zinc-900">{it.name}</p>
                      <p className="font-mono-num mt-1 text-xs font-semibold text-[#d9480f]">{formatMoney(it.price, sym)}</p>
                    </button>
                  ))}
                </div>
              </div>
              <div className="flex flex-col bg-[#faf9f7] p-4 md:col-span-4">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-zinc-600">Order Items</h4>
                <div className="mt-3 flex-1 space-y-1.5 overflow-y-auto">
                  {posCart.length === 0 ? (
                    <p className="py-10 text-center text-xs text-zinc-400">Select dishes to add</p>
                  ) : (
                    posCart.map((c) => (
                      <div key={c.menuItemId} className="flex items-center justify-between rounded-lg border border-[#e5e3dc] bg-white px-3 py-2 text-xs">
                        <span className="truncate font-medium">{c.quantity}× {c.name}</span>
                        <span className="font-mono-num font-semibold">{formatMoney(c.price * c.quantity, sym)}</span>
                      </div>
                    ))
                  )}
                </div>
                <div className="mt-3 border-t border-[#e5e3dc] pt-3">
                  <div className="mb-3 flex justify-between text-sm font-bold">
                    <span>Total</span>
                    <span className="font-mono-num">{formatMoney(posCart.reduce((s, c) => s + c.price * c.quantity, 0), sym)}</span>
                  </div>
                  <button onClick={sendPosOrder} disabled={posCart.length === 0 || sending} className="tf-btn-primary w-full py-2.5 text-xs disabled:opacity-45">
                    {sending ? 'Sending…' : 'Send to Kitchen & Bill'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Add Table Modal */}
      {addTableOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={() => setAddTableOpen(false)}>
          <form onSubmit={createTable} onClick={(e) => e.stopPropagation()} className="tf-card-elevated w-full max-w-sm p-5">
            <h3 className="text-sm font-semibold text-zinc-900">Add Table</h3>
            <div className="mt-4 space-y-2.5">
              <input required placeholder="Code (e.g. T-11)" value={newTable.code} onChange={(e) => setNewTable({ ...newTable, code: e.target.value })} className="tf-input px-3 py-2 text-sm uppercase" />
              <input required placeholder="Name (e.g. Terrace Corner)" value={newTable.name} onChange={(e) => setNewTable({ ...newTable, name: e.target.value })} className="tf-input px-3 py-2 text-sm" />
              <input placeholder="Zone" value={newTable.zone} onChange={(e) => setNewTable({ ...newTable, zone: e.target.value })} className="tf-input px-3 py-2 text-sm" />
              <input type="number" min={1} max={20} placeholder="Capacity" value={newTable.capacity} onChange={(e) => setNewTable({ ...newTable, capacity: Number(e.target.value) })} className="tf-input px-3 py-2 text-sm" />
            </div>
            <button type="submit" className="tf-btn-dark mt-4 w-full py-2 text-xs">Create Table</button>
          </form>
        </div>
      )}

      {/* Split Bill Modal (Section 6.1) */}
      {splitModal.open && activeBill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" role="dialog" aria-modal="true" aria-label="Split bill" onClick={() => setSplitModal((s) => ({ ...s, open: false }))}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              const share = Math.round((Number(activeBill.balance_due) / Math.max(2, Number(splitModal.guests || 2))) * 100) / 100;
              await settleBill(share, splitModal.method, `SPLIT-${splitModal.guests}`);
              setSplitModal((s) => ({ ...s, open: false }));
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-xl border border-[#e5e3dc] bg-white p-5 shadow-xl"
          >
            <h3 className="text-sm font-semibold text-zinc-950">Split Bill · {activeBill.invoice_no}</h3>
            <p className="mt-1 text-xs text-zinc-600">Balance remaining: <strong className="font-mono-num">{formatMoney(activeBill.balance_due, sym)}</strong></p>
            <label className="tf-label mt-3">Number of guests</label>
            <input type="number" min={2} max={20} value={splitModal.guests} onChange={(e) => setSplitModal((s) => ({ ...s, guests: Number(e.target.value) }))} className="tf-input font-mono-num px-3 py-2 text-sm" />
            <label className="tf-label mt-3">Payment method for this share</label>
            <CustomSelect
              ariaLabel="Split payment method"
              value={splitModal.method}
              onChange={(val) => setSplitModal((s) => ({ ...s, method: val }))}
              className="w-full"
              options={[
                { value: 'upi_qr', label: 'UPI' },
                { value: 'card', label: 'Card' },
                { value: 'cash', label: 'Cash' },
              ]}
            />
            <div className="mt-3 rounded-lg bg-[#f5f4f0] px-3 py-2 text-xs">
              Collect 1 share now: <strong className="font-mono-num text-[#d9480f]">{formatMoney(Number(activeBill.balance_due) / Math.max(2, Number(splitModal.guests || 2)), sym)}</strong>
            </div>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => setSplitModal((s) => ({ ...s, open: false }))} className="tf-btn-secondary flex-1 py-2 text-xs">Cancel</button>
              <button type="submit" className="tf-btn-dark flex-1 py-2 text-xs">Record 1 Share</button>
            </div>
          </form>
        </div>
      )}

      {/* Reserve Table Modal (Section 6.5) */}
      {reserveModal.open && selectedTable && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" role="dialog" aria-modal="true" aria-label="Reserve table" onClick={() => setReserveModal((r) => ({ ...r, open: false }))}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              await apiFetch(`/api/admin/tables/${selectedTable.id}`, {
                method: 'PATCH',
                body: { status: 'reserved', reserved_for: reserveModal.name.trim(), reserved_phone: reserveModal.phone.trim(), reserved_at: reserveModal.at.trim() },
              });
              setReserveModal({ open: false, name: '', phone: '', at: '' });
              loadData();
              toast(`Reserved ${selectedTable.code}`);
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-xl border border-[#e5e3dc] bg-white p-5 shadow-xl"
          >
            <h3 className="text-sm font-semibold text-zinc-950">Reserve {selectedTable.code}</h3>
            <label className="tf-label mt-3">Guest name *</label>
            <input required value={reserveModal.name} onChange={(e) => setReserveModal((r) => ({ ...r, name: e.target.value }))} className="tf-input px-3 py-2 text-xs" />
            <label className="tf-label mt-3">Phone (optional)</label>
            <input type="tel" value={reserveModal.phone} onChange={(e) => setReserveModal((r) => ({ ...r, phone: e.target.value }))} className="tf-input px-3 py-2 text-xs" />
            <label className="tf-label mt-3">Time slot *</label>
            <input required type="time" value={reserveModal.at} onChange={(e) => setReserveModal((r) => ({ ...r, at: e.target.value }))} className="tf-input px-3 py-2 text-xs" />
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => setReserveModal((r) => ({ ...r, open: false }))} className="tf-btn-secondary flex-1 py-2 text-xs">Cancel</button>
              <button type="submit" className="tf-btn-dark flex-1 py-2 text-xs">Confirm Reservation</button>
            </div>
          </form>
        </div>
      )}

      {/* Confirm Card / UPI Payment Modal (C9: prevents accidental 1-tap settlement) */}
      {confirmPayModal.open && activeBill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" role="dialog" aria-modal="true" aria-label="Confirm payment" onClick={() => setConfirmPayModal({ open: false, method: '', ref: '' })}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              settleBill(activeBill.balance_due, confirmPayModal.method, confirmPayModal.ref.trim());
            }}
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-xl border border-[#e5e3dc] bg-white p-5 shadow-xl"
          >
            <h3 className="text-sm font-semibold text-zinc-950">
              Confirm {confirmPayModal.method === 'card' ? 'Card' : 'UPI'} Payment · {activeBill.invoice_no}
            </h3>
            <p className="mt-1 text-xs text-zinc-600">
              Mark <strong className="font-mono-num text-zinc-950">{formatMoney(activeBill.balance_due, sym)}</strong> as received via <strong>{confirmPayModal.method === 'card' ? 'Card' : 'UPI'}</strong>?
            </p>
            {unservedCount > 0 && (
              <p className="mt-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-950">
                {unservedCount} item{unservedCount === 1 ? '' : 's'} not yet served. Kitchen ticket will stay open marked Paid.
              </p>
            )}
            <label className="tf-label mt-3">Reference / UTR (optional)</label>
            <input
              autoFocus
              value={confirmPayModal.ref}
              onChange={(e) => setConfirmPayModal((m) => ({ ...m, ref: e.target.value }))}
              placeholder={confirmPayModal.method === 'card' ? 'Card slip / last 4 digits' : 'Bank UTR reference'}
              className="tf-input font-mono-num px-3 py-2 text-xs"
            />
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => setConfirmPayModal({ open: false, method: '', ref: '' })} className="tf-btn-secondary flex-1 py-2 text-xs">
                Cancel
              </button>
              <button type="submit" className="tf-btn-dark flex-1 py-2 text-xs">
                Confirm Paid
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Cash Tender Modal */}
      {cashModal.open && activeBill && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" role="dialog" aria-modal="true" aria-label="Cash payment" onClick={() => setCashModal({ open: false, received: '' })}>
          <div className="w-full max-w-sm rounded-xl border border-[#e5e3dc] bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-semibold text-zinc-950">Cash Payment · {activeBill.invoice_no}</h3>
            <p className="mt-1 text-xs text-zinc-600">Due: <strong className="font-mono-num">{formatMoney(activeBill.balance_due, sym)}</strong></p>
            <label className="tf-label mt-3">Cash received ({sym})</label>
            <input
              type="number"
              autoFocus
              value={cashModal.received}
              onChange={(e) => setCashModal((c) => ({ ...c, received: e.target.value }))}
              className="tf-input font-mono-num px-3 py-2 text-base font-semibold"
            />
            <div className="mt-2 grid grid-cols-4 gap-1.5">
              {[activeBill.balance_due, 100, 500, 2000].map((amt, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => setCashModal((c) => ({ ...c, received: String(amt) }))}
                  className="tf-btn-secondary py-1.5 text-xs"
                >
                  {i === 0 ? 'Exact' : `${sym}${amt}`}
                </button>
              ))}
            </div>
            <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
              Change to return:{' '}
              <strong className="font-mono-num">
                {formatMoney(Math.max(0, Number(cashModal.received || 0) - Number(activeBill.balance_due)), sym)}
              </strong>
            </div>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => setCashModal({ open: false, received: '' })} className="tf-btn-secondary flex-1 py-2 text-xs">Cancel</button>
              <button
                type="button"
                disabled={Number(cashModal.received || 0) < Number(activeBill.balance_due)}
                onClick={() => settleBill(activeBill.balance_due, 'cash')}
                className="flex-1 rounded-lg bg-[#166534] py-2 text-xs font-semibold text-white hover:bg-[#14532d] disabled:opacity-45"
              >
                Confirm Cash
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Move / Merge Table Modal */}
      {tableOpModal.open && selectedTable && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" role="dialog" aria-modal="true" aria-label="Move or merge table" onClick={() => setTableOpModal({ open: false, mode: 'move', targetId: '' })}>
          <form onSubmit={runTableOp} className="w-full max-w-sm rounded-xl border border-[#e5e3dc] bg-white p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-semibold text-zinc-950">
              {tableOpModal.mode === 'merge' ? `Merge ${selectedTable.code} into…` : `Move ${selectedTable.code} to…`}
            </h3>
            <p className="mt-1 text-xs text-zinc-600">
              {tableOpModal.mode === 'merge'
                ? 'Orders and payments will move to the target table bill.'
                : 'Active bill and orders will transfer to an open table.'}
            </p>
            <CustomSelect
              ariaLabel="Select target table"
              placeholder="Select target table"
              value={tableOpModal.targetId}
              onChange={(val) => setTableOpModal((m) => ({ ...m, targetId: val }))}
              className="mt-3 w-full"
              buttonClassName="h-[38px]"
              options={tables
                .filter((t) =>
                  t.id !== selectedTable.id &&
                  (tableOpModal.mode === 'merge' ? Boolean(t.activeBill) : !t.activeBill)
                )
                .map((t) => ({ value: t.id, label: `${t.code} · ${t.name} (${t.zone})` }))}
            />
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => setTableOpModal({ open: false, mode: 'move', targetId: '' })} className="tf-btn-secondary flex-1 py-2 text-xs">Cancel</button>
              <button type="submit" className="tf-btn-primary flex-1 py-2 text-xs">
                {tableOpModal.mode === 'merge' ? 'Merge Bills' : 'Move Table'}
              </button>
            </div>
          </form>
        </div>
      )}

      <QRModal
        open={qrModal.open}
        onClose={() => setQrModal({ ...qrModal, open: false })}
        mode={qrModal.mode}
        restaurant={restaurant}
        table={qrModal.table}
        bill={qrModal.bill}
        onMarkPaid={qrModal.mode === 'payment' ? settleBill : undefined}
      />

      <ReceiptPrintModal open={receiptOpen} onClose={() => setReceiptOpen(false)} bill={activeBill} restaurant={restaurant} />
    </div>
  );
}
