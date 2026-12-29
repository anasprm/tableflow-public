import React, { useState, useEffect, useMemo } from 'react';
import { useParams, Link, useNavigate } from 'react-router-dom';
import {
  Bike,
  ShoppingBag,
  Plus,
  Minus,
  Tag,
  QrCode,
  CheckCircle2,
  ArrowRight,
  Search,
  Clock,
  MapPin,
  Utensils,
  X,
} from 'lucide-react';
import { apiFetch } from '../lib/api.js';
import { formatMoney } from '../lib/format.js';
import { DietaryDot } from '../components/Badges.jsx';

export default function PublicDelivery() {
  const { slug } = useParams();
  const navigate = useNavigate();
  const [data, setData] = useState(null);
  const [channel, setChannel] = useState('delivery');
  const [cart, setCart] = useState([]);
  const [activeCat, setActiveCat] = useState('all');
  const [dietFilter, setDietFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [promoCode, setPromoCode] = useState('');
  const [appliedPromo, setAppliedPromo] = useState(null);
  const [promoMsg, setPromoMsg] = useState('');
  const [form, setForm] = useState({ name: '', phone: '', address: '', instructions: '' });
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [placedOrder, setPlacedOrder] = useState(null);
  const [cartSheetOpen, setCartSheetOpen] = useState(false);

  useEffect(() => {
    apiFetch(`/api/public/${slug}/menu`).then(setData).catch((e) => setError(e.message));
  }, [slug]);

  // Lock background scroll & support Escape when mobile cart sheet is open
  useEffect(() => {
    if (!cartSheetOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => {
      if (e.key === 'Escape') setCartSheetOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [cartSheetOpen]);

  const restaurant = data?.restaurant;
  const sym = restaurant?.currency_symbol || '₹';
  const subtotal = cart.reduce((s, c) => s + Number(c.price) * c.quantity, 0);
  const itemCount = cart.reduce((s, c) => s + c.quantity, 0);

  const deliveryFee =
    channel === 'delivery' && restaurant && subtotal > 0 && subtotal < Number(restaurant.free_delivery_min || 0)
      ? Number(restaurant.delivery_fee || 0)
      : 0;
  const freeMin = Number(restaurant?.free_delivery_min || 0);
  const freeProgress = freeMin > 0 ? Math.min(100, Math.round((subtotal / freeMin) * 100)) : 100;

  const discountAmt = useMemo(() => {
    if (!appliedPromo) return 0;
    if (appliedPromo.min_order && subtotal < Number(appliedPromo.min_order)) return 0;
    let d = appliedPromo.type === 'percent' ? (subtotal * appliedPromo.value) / 100 : appliedPromo.value;
    if (appliedPromo.max_discount) d = Math.min(d, appliedPromo.max_discount);
    return Math.min(subtotal, Math.round(d * 100) / 100);
  }, [appliedPromo, subtotal]);

  const taxAmt = restaurant
    ? Math.round(((Math.max(0, subtotal - discountAmt) * Number(restaurant.tax_rate || 0)) / 100) * 100) / 100
    : 0;
  const grandTotal = Math.round((Math.max(0, subtotal - discountAmt) + taxAmt + deliveryFee) * 100) / 100;

  const addItem = (item) => {
    if (!item.is_available) return;
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.menuItemId === item.id);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + 1 };
        return next;
      }
      return [...prev, { menuItemId: item.id, name: item.name, price: item.price, quantity: 1 }];
    });
  };

  const updateQty = (id, delta) => {
    setCart((prev) =>
      prev
        .map((c) => (c.menuItemId === id ? { ...c, quantity: c.quantity + delta } : c))
        .filter((c) => c.quantity > 0)
    );
  };

  const applyPromo = async () => {
    setPromoMsg('');
    try {
      const res = await apiFetch(`/api/public/${slug}/validate-promo`, {
        method: 'POST',
        body: { code: promoCode, subtotal, channel },
      });
      setAppliedPromo(res.promo);
      setPromoMsg(`Applied ${res.promo.label}`);
    } catch (err) {
      setAppliedPromo(null);
      setPromoMsg(err.message);
    }
  };

  const handleCheckout = async (e) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      const res = await apiFetch(`/api/public/${slug}/orders`, {
        method: 'POST',
        body: {
          channel,
          customerName: form.name,
          customerPhone: form.phone,
          customerAddress: channel === 'delivery' ? form.address : '',
          deliveryInstructions: form.instructions,
          promoCode: appliedPromo?.code || '',
          paymentPreference: 'pay_now',
          items: cart.map((c) => ({ menuItemId: c.menuItemId, name: c.name, quantity: c.quantity })),
        },
      });
      setPlacedOrder(res);
      setCart([]);
      setCartSheetOpen(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  if (!data && !error) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f5f1] text-sm text-zinc-500">
        Loading menu…
      </div>
    );
  }

  if (data?.restaurant && data.restaurant.plan !== 'pro') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f5f1] p-4">
        <div className="tf-card-elevated w-full max-w-md p-8 text-center">
          <h1 className="text-lg font-bold text-zinc-950">{data.restaurant.name}</h1>
          <p className="mt-2 text-sm text-zinc-500">
            Online delivery and pickup ordering is not enabled on this restaurant&apos;s current package.
          </p>
          <Link to={`/menu/${slug}`} className="tf-btn-primary mt-5 inline-flex px-4 py-2 text-sm">
            View Digital Menu
          </Link>
        </div>
      </div>
    );
  }

  if (placedOrder) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#f6f5f1] p-4">
        <div className="tf-card-elevated w-full max-w-md p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-emerald-700">
            <CheckCircle2 className="h-6 w-6" />
          </div>
          <h1 className="mt-4 text-xl font-semibold tracking-tight text-zinc-950">Order received</h1>
          <p className="mt-1 text-sm text-zinc-500">
            Your {channel} order <span className="font-mono-num font-semibold text-zinc-900">{placedOrder.order.order_no}</span> has been sent to the kitchen.
          </p>
          <div className="mt-5 space-y-2 rounded-lg border border-[#e4e1d9] bg-[#f6f5f1] p-4 text-xs">
            <div className="flex justify-between">
              <span className="text-zinc-500">Invoice</span>
              <span className="font-mono-num font-semibold text-zinc-900">{placedOrder.bill.invoice_no}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-zinc-500">Amount due</span>
              <span className="font-mono-num text-sm font-semibold text-zinc-950">
                {formatMoney(placedOrder.bill.total_amount, sym)}
              </span>
            </div>
          </div>
          <div className="mt-6 space-y-2">
            <button
              onClick={() => navigate(`/pay/${placedOrder.bill.id}`)}
              className="tf-btn-primary w-full py-2.5 text-sm"
            >
              Pay via QR / UPI <ArrowRight className="h-4 w-4" />
            </button>
            <button onClick={() => setPlacedOrder(null)} className="tf-btn-secondary w-full py-2 text-xs">
              Place another order
            </button>
          </div>
        </div>
      </div>
    );
  }

  const visibleItems = (data?.items || []).filter((it) => {
    if (activeCat !== 'all' && String(it.category_id) !== String(activeCat)) return false;
    if (dietFilter === 'veg' && it.dietary !== 'veg' && it.dietary !== 'vegan') return false;
    if (dietFilter === 'non_veg' && it.dietary !== 'non_veg') return false;
    if (dietFilter === 'vegan' && it.dietary !== 'vegan') return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      if (!it.name.toLowerCase().includes(q) && !it.description.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const initials = (restaurant?.name || 'TF')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();

  return (
    <div className="min-h-screen bg-[#f6f5f1] pb-28 lg:pb-8">
      {/* Storefront Header */}
      <header className="sticky top-0 z-30 border-b border-[#e4e1d9] bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-col gap-2.5 px-4 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#122019] text-xs font-bold text-white">
                {initials}
              </div>
              <div className="min-w-0">
                <h1 className="truncate text-base font-bold leading-tight tracking-tight text-[#141715]">{restaurant?.name}</h1>
                <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#525c56]">
                  <span className="inline-flex items-center gap-1"><Clock className="h-3 w-3 shrink-0" /> {restaurant?.open_hours}</span>
                  {restaurant?.address && (
                    <span className="hidden items-center gap-1 sm:inline-flex"><MapPin className="h-3 w-3 shrink-0" /> {restaurant.address.split(',')[0]}</span>
                  )}
                </div>
              </div>
            </div>
            <Link
              to={`/menu/${slug}`}
              className="tf-btn-secondary inline-flex min-h-9 shrink-0 px-2.5 py-1.5 text-xs sm:hidden"
            >
              <QrCode className="h-3.5 w-3.5 text-[#525c56]" /> Menu
            </Link>
          </div>

          <div className="flex items-center gap-2">
            <Link
              to={`/menu/${slug}`}
              className="tf-btn-secondary hidden px-3 py-1.5 text-xs sm:inline-flex"
            >
              <QrCode className="h-3.5 w-3.5 text-[#525c56]" /> Digital Menu
            </Link>
            <div className="grid w-full grid-cols-2 rounded-lg border border-[#e4e1d9] bg-[#efede7] p-0.5 sm:flex sm:w-auto">
              <button
                onClick={() => setChannel('delivery')}
                className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition sm:min-h-0 ${
                  channel === 'delivery' ? 'bg-white text-zinc-950 shadow-xs' : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <Bike className="h-3.5 w-3.5" /> Delivery
              </button>
              <button
                onClick={() => setChannel('pickup')}
                className={`inline-flex min-h-10 items-center justify-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition sm:min-h-0 ${
                  channel === 'pickup' ? 'bg-white text-zinc-950 shadow-xs' : 'text-zinc-600 hover:text-zinc-900'
                }`}
              >
                <ShoppingBag className="h-3.5 w-3.5" /> Pickup
              </button>
            </div>
          </div>
        </div>
      </header>

      <div className="mx-auto grid max-w-7xl gap-6 px-4 py-4 sm:px-6 sm:py-6 lg:grid-cols-12">
        {/* Menu Catalog */}
        <div className="min-w-0 lg:col-span-8">
          {/* Search & Dietary Bar */}
          <div className="mb-3 flex flex-col gap-2.5 sm:mb-4 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search dishes…"
                className="tf-input min-h-11 py-2 pl-9 pr-9 text-base sm:min-h-0 sm:text-sm"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
              {[
                ['all', 'All'],
                ['veg', 'Veg'],
                ['non_veg', 'Non-Veg'],
                ['vegan', 'Vegan'],
              ].map(([val, label]) => (
                <button
                  key={val}
                  onClick={() => setDietFilter(val)}
                  className={`min-h-10 shrink-0 rounded-lg border px-3.5 py-2 text-xs font-medium transition sm:min-h-0 ${
                    dietFilter === val
                      ? 'border-zinc-900 bg-[#122019] text-white'
                      : 'border-[#e4e1d9] bg-white text-zinc-700 hover:bg-zinc-50'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          {/* Sticky Categories Bar */}
          <div className="no-scrollbar sticky top-[106px] z-20 -mx-4 mb-4 flex gap-1.5 overflow-x-auto border-b border-[#e4e1d9] bg-[#f6f5f1]/95 px-4 py-2.5 backdrop-blur-md sm:static sm:mx-0 sm:mb-5 sm:bg-transparent sm:px-0 sm:pb-3 sm:pt-0 sm:backdrop-blur-none">
            <button
              onClick={() => setActiveCat('all')}
              className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                activeCat === 'all'
                  ? 'bg-[#b84323] text-white'
                  : 'bg-transparent text-zinc-600 hover:bg-white hover:text-zinc-900'
              }`}
            >
              All ({data?.items?.length || 0})
            </button>
            {(data?.categories || []).map((c) => {
              const count = (data?.items || []).filter((i) => String(i.category_id) === String(c.id)).length;
              return (
                <button
                  key={c.id}
                  onClick={() => setActiveCat(c.id)}
                  className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    String(activeCat) === String(c.id)
                      ? 'bg-[#b84323] text-white'
                      : 'bg-transparent text-zinc-600 hover:bg-white hover:text-zinc-900'
                  }`}
                >
                  {c.name} <span className="opacity-65">({count})</span>
                </button>
              );
            })}
          </div>

          {/* Dish Grid */}
          {visibleItems.length === 0 ? (
            <div className="tf-card p-12 text-center text-sm text-zinc-500">No dishes match your filter.</div>
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {visibleItems.map((it) => {
                const inCart = cart.find((c) => c.menuItemId === it.id);
                return (
                  <div
                    key={it.id}
                    className={`tf-card group flex gap-3.5 p-3.5 ${
                      it.is_available ? 'tf-card-interactive' : 'opacity-60'
                    }`}
                  >
                    <div className="relative h-26 w-26 shrink-0 overflow-hidden rounded-xl bg-[#efede7] ring-1 ring-black/6">
                      {it.image_url ? (
                        <img
                          src={it.image_url}
                          alt={it.name}
                          className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.04]"
                          loading="lazy"
                          onError={(e) => {
                            e.currentTarget.style.display = 'none';
                          }}
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-zinc-400">
                          <Utensils className="h-5 w-5" />
                        </div>
                      )}
                      {it.is_bestseller && it.is_available ? (
                        <span className="absolute left-1.5 top-1.5 rounded-md bg-[#122019]/90 px-1.5 py-0.5 text-[11px] font-semibold text-white shadow-sm">
                          Popular
                        </span>
                      ) : null}
                      {!it.is_available && (
                        <div className="absolute inset-0 flex items-center justify-center bg-[#122019]/75 text-xs font-semibold uppercase tracking-wide text-white">
                          Sold Out
                        </div>
                      )}
                    </div>
                    <div className="flex min-w-0 flex-1 flex-col justify-between py-0.5">
                      <div>
                        <div className="flex items-center gap-1.5">
                          <DietaryDot dietary={it.dietary} />
                          <span className="text-xs text-[#525c56]">{it.prep_minutes} min</span>
                        </div>
                        <h3 className="mt-1 truncate text-[15px] font-semibold leading-snug text-[#141715]">{it.name}</h3>
                        <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-[#525c56]">{it.description}</p>
                      </div>
                      <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#efede7] pt-2">
                        <span className="font-mono-num text-sm font-semibold text-zinc-950">
                          {formatMoney(it.price, sym)}
                        </span>
                        {it.is_available &&
                          (inCart ? (
                            <div className="flex items-center gap-1 rounded-lg bg-[#122019] px-1 py-0.5 text-white">
                              <button
                                onClick={() => updateQty(it.id, -1)}
                                aria-label={`Remove one ${it.name}`}
                                className="flex min-h-9 min-w-9 items-center justify-center rounded hover:bg-zinc-700 sm:min-h-7 sm:min-w-7"
                              >
                                <Minus className="h-3.5 w-3.5" />
                              </button>
                              <span className="font-mono-num w-6 text-center text-xs font-semibold">
                                {inCart.quantity}
                              </span>
                              <button
                                onClick={() => updateQty(it.id, 1)}
                                aria-label={`Add one more ${it.name}`}
                                className="flex min-h-9 min-w-9 items-center justify-center rounded hover:bg-zinc-700 sm:min-h-7 sm:min-w-7"
                              >
                                <Plus className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <button
                              onClick={() => addItem(it)}
                              className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-[#eed3ca] bg-[#fbf3f0] px-4 py-1.5 text-xs font-semibold text-[#96341a] transition hover:bg-[#b84323] hover:text-white sm:min-h-8 sm:px-3 sm:py-1"
                            >
                              <Plus className="h-3.5 w-3.5" /> Add
                            </button>
                          ))}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Sticky Order & Checkout Column (desktop inline, mobile opens as bottom sheet) */}
        <div
          className={
            cartSheetOpen
              ? 'tf-animate-fade fixed inset-0 z-50 flex items-end justify-center bg-black/55 backdrop-blur-[1px] lg:static lg:z-auto lg:col-span-4 lg:block lg:bg-transparent lg:backdrop-blur-none'
              : 'hidden lg:col-span-4 lg:block'
          }
          onClick={() => cartSheetOpen && setCartSheetOpen(false)}
        >
          <form
            onSubmit={(e) => {
              handleCheckout(e);
            }}
            onClick={(e) => e.stopPropagation()}
            className={`tf-card-elevated overflow-hidden lg:sticky lg:top-20 ${
              cartSheetOpen ? 'tf-animate-sheet max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-b-none rounded-t-2xl safe-bottom lg:max-h-none lg:rounded-xl lg:pb-0' : ''
            }`}
          >
            <div className="border-b border-[#e4e1d9] bg-[#faf9f6] px-5 py-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold text-zinc-900">
                  {channel === 'delivery' ? 'Delivery Order' : 'Pickup Order'}
                </h2>
                <div className="flex items-center gap-2">
                  <span className="font-mono-num rounded-md border border-[#e4e1d9] bg-white px-2 py-0.5 text-xs font-semibold text-zinc-700">
                    {itemCount} {itemCount === 1 ? 'item' : 'items'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCartSheetOpen(false)}
                    aria-label="Close cart"
                    className="rounded-lg p-1.5 text-zinc-600 hover:bg-zinc-200 lg:hidden"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
              {channel === 'delivery' && restaurant && freeMin > 0 && (
                <div className="mt-2.5">
                  <div className="mb-1 flex justify-between text-[11px]">
                    <span className={subtotal >= freeMin ? 'font-medium text-emerald-700' : 'text-zinc-500'}>
                      {subtotal >= freeMin
                        ? 'Free delivery applied'
                        : `Add ${formatMoney(freeMin - subtotal, sym)} for free delivery`}
                    </span>
                    <span className="font-mono-num text-zinc-400">{freeProgress}%</span>
                  </div>
                  <div className="h-1.5 overflow-hidden rounded-full bg-zinc-200">
                    <div
                      className={`h-full rounded-full transition-all ${subtotal >= freeMin ? 'bg-emerald-600' : 'bg-[#b84323]'}`}
                      style={{ width: `${freeProgress}%` }}
                    />
                  </div>
                </div>
              )}
            </div>

            <div className="p-5">
              {/* Cart Items */}
              <div className="max-h-52 space-y-2 overflow-y-auto">
                {cart.length === 0 ? (
                  <div className="rounded-lg border border-dashed border-[#cfcac0] py-7 text-center text-xs text-zinc-400">
                    Select dishes from the menu to start your order.
                  </div>
                ) : (
                  cart.map((c) => (
                    <div key={c.menuItemId} className="flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium text-zinc-900">{c.name}</p>
                        <p className="font-mono-num text-[11px] text-zinc-400">{formatMoney(c.price, sym)} each</p>
                      </div>
                      <div className="flex items-center gap-1 rounded-md border border-[#e4e1d9] bg-[#f6f5f1] px-1 py-0.5">
                        <button type="button" onClick={() => updateQty(c.menuItemId, -1)} className="p-0.5 text-zinc-600 hover:text-zinc-950">
                          <Minus className="h-3 w-3" />
                        </button>
                        <span className="font-mono-num w-4 text-center text-[11px] font-semibold">{c.quantity}</span>
                        <button type="button" onClick={() => updateQty(c.menuItemId, 1)} className="p-0.5 text-zinc-600 hover:text-zinc-950">
                          <Plus className="h-3 w-3" />
                        </button>
                      </div>
                      <span className="font-mono-num w-14 text-right font-semibold text-zinc-900">
                        {formatMoney(c.price * c.quantity, sym)}
                      </span>
                    </div>
                  ))
                )}
              </div>

              {/* Promo Code */}
              <div className="mt-4 flex gap-2 border-t border-zinc-100 pt-4">
                <div className="relative flex-1">
                  <Tag className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                  <input
                    value={promoCode}
                    onChange={(e) => setPromoCode(e.target.value)}
                    placeholder="Promo code"
                    className="tf-input min-h-11 py-1.5 pl-8 pr-2.5 text-base uppercase sm:min-h-0 sm:text-xs"
                  />
                </div>
                <button type="button" onClick={applyPromo} className="tf-btn-secondary min-h-11 px-3.5 py-1.5 text-xs sm:min-h-0 sm:px-3">
                  Apply
                </button>
              </div>
              {promoMsg && (
                <p className={`mt-1 text-[11px] font-medium ${appliedPromo ? 'text-emerald-700' : 'text-red-600'}`}>
                  {promoMsg}
                </p>
              )}

              {/* Contact / Address */}
              <div className="mt-4 space-y-2.5 border-t border-zinc-100 pt-4">
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <input
                    required
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="Full name *"
                    autoComplete="name"
                    className="tf-input min-h-11 px-3 py-2 text-base sm:min-h-0 sm:text-xs"
                  />
                  <input
                    required
                    type="tel"
                    inputMode="tel"
                    autoComplete="tel"
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="Phone *"
                    className="tf-input min-h-11 px-3 py-2 text-base sm:min-h-0 sm:text-xs"
                  />
                </div>
                {channel === 'delivery' && (
                  <textarea
                    required
                    rows={2}
                    autoComplete="street-address"
                    value={form.address}
                    onChange={(e) => setForm({ ...form, address: e.target.value })}
                    placeholder="Delivery address *"
                    className="tf-input px-3 py-2 text-base sm:text-xs"
                  />
                )}
                <input
                  value={form.instructions}
                  onChange={(e) => setForm({ ...form, instructions: e.target.value })}
                  placeholder="Instructions (optional)"
                  className="tf-input min-h-11 px-3 py-2 text-base sm:min-h-0 sm:text-xs"
                />
              </div>

              {/* Totals */}
              <div className="mt-4 space-y-1.5 border-t border-dashed border-zinc-200 pt-3.5 text-xs">
                <div className="flex justify-between text-zinc-600">
                  <span>Subtotal</span>
                  <span className="font-mono-num">{formatMoney(subtotal, sym)}</span>
                </div>
                {discountAmt > 0 && (
                  <div className="flex justify-between text-emerald-700">
                    <span>Discount</span>
                    <span className="font-mono-num">-{formatMoney(discountAmt, sym)}</span>
                  </div>
                )}
                <div className="flex justify-between text-zinc-600">
                  <span>{restaurant?.tax_label || 'Tax'} ({restaurant?.tax_rate}%)</span>
                  <span className="font-mono-num">{formatMoney(taxAmt, sym)}</span>
                </div>
                {channel === 'delivery' && (
                  <div className="flex justify-between text-zinc-600">
                    <span>Delivery fee</span>
                    <span className="font-mono-num">
                      {cart.length === 0 ? '—' : deliveryFee === 0 ? 'Free' : formatMoney(deliveryFee, sym)}
                    </span>
                  </div>
                )}
                <div className="flex justify-between border-t border-zinc-200 pt-2.5 text-sm font-bold text-zinc-950">
                  <span>Total</span>
                  <span className="font-mono-num">{formatMoney(grandTotal, sym)}</span>
                </div>
              </div>

              {error && <p className="mt-2 text-xs font-medium text-red-600">{error}</p>}

              <button
                type="submit"
                disabled={submitting || cart.length === 0}
                className="tf-btn-primary mt-4 w-full py-2.5 text-sm disabled:opacity-45"
              >
                {submitting
                  ? 'Placing order…'
                  : `Place ${channel === 'delivery' ? 'Delivery' : 'Pickup'} Order · ${formatMoney(grandTotal, sym)}`}
              </button>
            </div>
          </form>
        </div>
      </div>

      {/* Floating Mobile Cart Bar */}
      {itemCount > 0 && !cartSheetOpen && (
        <div className="tf-animate-bar fixed inset-x-0 bottom-0 z-40 px-4 pb-[max(1rem,env(safe-area-inset-bottom))] lg:hidden">
          <button
            type="button"
            onClick={() => setCartSheetOpen(true)}
            className="flex min-h-14 w-full items-center justify-between rounded-xl bg-[#b84323] px-5 py-3 text-white shadow-2xl transition active:scale-[0.99] hover:bg-[#96341a]"
          >
            <div className="flex items-center gap-3">
              <span className="font-mono-num flex h-8 w-8 items-center justify-center rounded-lg bg-white/20 text-sm font-bold">
                {itemCount}
              </span>
              <div className="text-left">
                <p className="text-sm font-semibold leading-tight">View Cart &amp; Checkout</p>
                <p className="text-xs text-white/85 capitalize">{channel} order</p>
              </div>
            </div>
            <span className="font-mono-num flex items-center gap-1.5 text-base font-bold">
              {formatMoney(grandTotal, sym)} <ArrowRight className="h-4 w-4" />
            </span>
          </button>
        </div>
      )}
    </div>
  );
}
