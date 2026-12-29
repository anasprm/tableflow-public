import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useParams, useSearchParams, Link } from 'react-router-dom';
import {
  Search,
  ShoppingBag,
  Plus,
  Minus,
  Bell,
  ReceiptText,
  Clock,
  CheckCircle2,
  X,
  Bike,
  QrCode,
  ChefHat,
  Utensils,
  MapPin,
  Phone,
  Flame,
} from 'lucide-react';
import { apiFetch } from '../lib/api.js';
import { formatMoney } from '../lib/format.js';
import { DietaryDot, StatusPill } from '../components/Badges.jsx';

export default function PublicMenu() {
  const { slug } = useParams();
  const [searchParams] = useSearchParams();
  const tableCode = searchParams.get('table') || '';

  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [activeCat, setActiveCat] = useState('all');
  const [search, setSearch] = useState('');
  const [dietFilter, setDietFilter] = useState('all');
  const [cart, setCart] = useState([]);
  const [cartOpen, setCartOpen] = useState(false);
  const [billDrawerOpen, setBillDrawerOpen] = useState(false);
  const [selectedItem, setSelectedItem] = useState(null);
  const [selectedMods, setSelectedMods] = useState([]);
  const [modalQty, setModalQty] = useState(1);
  const [itemNote, setItemNote] = useState('');
  const [guestName, setGuestName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState('');

  const loadMenu = useCallback(async () => {
    try {
      const q = tableCode ? `?table=${encodeURIComponent(tableCode)}` : '';
      const res = await apiFetch(`/api/public/${slug}/menu${q}`);
      setData(res);
      setError('');
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }, [slug, tableCode]);

  useEffect(() => {
    loadMenu();
    const timer = setInterval(loadMenu, 15000);
    return () => clearInterval(timer);
  }, [loadMenu]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setSelectedItem(null);
        setCartOpen(false);
        setBillDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // Escape closes drawers & lock background scroll when any sheet is open
  useEffect(() => {
    const anyOpen = Boolean(selectedItem || cartOpen || billDrawerOpen);
    if (!anyOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setSelectedItem(null);
        setCartOpen(false);
        setBillDrawerOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [selectedItem, cartOpen, billDrawerOpen]);

  const showToast = (msg) => {
    setFeedback(msg);
    setTimeout(() => setFeedback(''), 3800);
  };

  const filteredItems = useMemo(() => {
    if (!data?.items) return [];
    return data.items.filter((it) => {
      if (activeCat !== 'all' && String(it.category_id) !== String(activeCat)) return false;
      if (dietFilter === 'veg' && it.dietary !== 'veg' && it.dietary !== 'vegan') return false;
      if (dietFilter === 'non_veg' && it.dietary !== 'non_veg') return false;
      if (dietFilter === 'vegan' && it.dietary !== 'vegan') return false;
      if (dietFilter === 'bestseller' && !it.is_bestseller) return false;
      if (dietFilter === 'spicy' && !it.is_spicy) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        if (!it.name.toLowerCase().includes(q) && !it.description.toLowerCase().includes(q)) return false;
      }
      return true;
    });
  }, [data, activeCat, dietFilter, search]);

  const cartSubtotal = cart.reduce((sum, c) => {
    const modSum = (c.modifiers || []).reduce((s, m) => s + Number(m.price || 0), 0);
    return sum + (Number(c.price) + modSum) * c.quantity;
  }, 0);
  const cartCount = cart.reduce((s, c) => s + c.quantity, 0);

  const openCustomize = (item) => {
    if (!item.is_available) return;
    setSelectedItem(item);
    setSelectedMods([]);
    setModalQty(1);
    setItemNote('');
  };

  const addToCart = (item, modifiers = [], notes = '', qty = 1) => {
    const modKey = modifiers.map((m) => m.name).sort().join('|');
    const key = `${item.id}-${modKey}-${notes}`;
    setCart((prev) => {
      const idx = prev.findIndex((c) => c.key === key);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = { ...next[idx], quantity: next[idx].quantity + qty };
        return next;
      }
      return [...prev, { key, menuItemId: item.id, name: item.name, price: item.price, quantity: qty, modifiers, notes }];
    });
    showToast(`Added ${qty > 1 ? `${qty}× ` : ''}${item.name}`);
  };

  const updateCartQty = (key, delta) => {
    setCart((prev) =>
      prev.map((c) => (c.key === key ? { ...c, quantity: c.quantity + delta } : c)).filter((c) => c.quantity > 0)
    );
  };

  const submitTableOrder = async () => {
    if (!tableCode) {
      showToast('Scan a table QR code to order, or use Delivery.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiFetch(`/api/public/${slug}/orders`, {
        method: 'POST',
        body: {
          channel: 'dine_in',
          tableCode,
          customerName: guestName.trim() || `Table ${tableCode} Guest`,
          items: cart.map((c) => ({
            menuItemId: c.menuItemId,
            name: c.name,
            quantity: c.quantity,
            modifiers: c.modifiers,
            notes: c.notes,
          })),
        },
      });
      setCart([]);
      setCartOpen(false);
      await loadMenu();
      setBillDrawerOpen(true);
      showToast(`Order ${res.order.order_no} sent to kitchen`);
    } catch (err) {
      showToast(err.message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleTableAction = async (action) => {
    if (!tableCode) return;
    try {
      const res = await apiFetch(`/api/public/${slug}/table/${encodeURIComponent(tableCode)}/action`, {
        method: 'POST',
        body: { action },
      });
      showToast(res.message);
      loadMenu();
    } catch (err) {
      showToast(err.message);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl space-y-4 p-4 sm:p-6">
        <div className="h-32 animate-pulse rounded-xl bg-[#122019]/15" />
        <div className="grid gap-3 sm:grid-cols-2">
          {[1, 2, 3, 4, 5, 6].map((n) => (
            <div key={n} className="h-28 animate-pulse rounded-xl border border-[#e4e1d9] bg-white" />
          ))}
        </div>
      </div>
    );
  }
  if (error || !data?.restaurant) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center bg-[#f6f5f1] p-6 text-center">
        <p className="text-base font-semibold text-[#141715]">Menu not found</p>
        <p className="mt-1 text-sm text-[#6e7671]">{error}</p>
        <Link to="/" className="tf-btn-dark mt-4 px-4 py-2 text-xs">Back Home</Link>
      </div>
    );
  }

  const { restaurant, table, activeBill, categories } = data;
  const canTableOrder = Boolean(table) && (restaurant.plan === 'growth' || restaurant.plan === 'pro');
  const canDelivery = restaurant.plan === 'pro';
  const sym = restaurant.currency_symbol || '₹';
  const initials = restaurant.name.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
  const modalUnitTotal = selectedItem
    ? Number(selectedItem.price) + selectedMods.reduce((s, m) => s + Number(m.price || 0), 0)
    : 0;

  return (
    <div className="min-h-screen bg-[#f2efe9] pb-28">
      {/* Restaurant Hero Header */}
      <header className="border-b border-[#1f3429] bg-[#122019] text-white">
        <div className="mx-auto max-w-6xl px-4 pb-6 pt-7 sm:px-6 sm:pt-9">
          <div className="flex flex-col justify-between gap-5 sm:flex-row sm:items-end">
            <div className="flex items-start gap-4">
              <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-[#c9593b] bg-[#b84323] text-base font-bold tracking-tight text-white">
                {initials}
              </div>
              <div>
                <h1 className="text-2xl font-bold leading-tight tracking-tight sm:text-3xl">{restaurant.name}</h1>
                <p className="mt-1 text-sm text-[#c8d6ce]">{restaurant.tagline || restaurant.cuisine}</p>
                <div className="mt-2.5 flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-[#9cb3a6]">
                  <span className="inline-flex items-center gap-1.5">
                    <Clock className="h-3.5 w-3.5" /> {restaurant.open_hours}
                  </span>
                  {restaurant.address && (
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5" /> {restaurant.address.split(',').slice(0, 2).join(',')}
                    </span>
                  )}
                  {restaurant.phone && (
                    <span className="hidden items-center gap-1.5 sm:inline-flex">
                      <Phone className="h-3.5 w-3.5" /> {restaurant.phone}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {table ? (
                <div className="rounded-xl border border-[#2f4b3d] bg-[#1a2d24] px-4 py-2 text-left sm:text-right">
                  <p className="text-xs font-medium text-[#9db5a7]">Ordering for</p>
                  <p className="font-mono-num text-base font-bold text-white">Table {table.code}{table.name ? ` · ${table.name}` : ''}</p>
                </div>
              ) : canDelivery ? (
                <Link
                  to={`/order/${slug}`}
                  className="inline-flex min-h-10 shrink-0 items-center gap-2 rounded-xl bg-[#b84323] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#96341a]"
                >
                  <Bike className="h-4 w-4" /> Order Delivery / Pickup
                </Link>
              ) : null}
            </div>
          </div>

          {/* Context & Action Strip */}
          <div className="mt-5 flex flex-wrap items-center gap-2 border-t border-[#22382d] pt-4">
            {table && canTableOrder ? (
              <>
                <button
                  onClick={() => handleTableAction('call_waiter')}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[#2f4b3d] bg-[#1a2d24] px-3.5 py-1.5 text-xs font-medium text-[#edf2ef] transition hover:bg-[#243d31]"
                >
                  <Bell className="h-3.5 w-3.5 text-amber-400" /> Call Waiter
                </button>
                <button
                  onClick={() => handleTableAction('request_bill')}
                  className="inline-flex min-h-10 items-center gap-1.5 rounded-lg border border-[#2f4b3d] bg-[#1a2d24] px-3.5 py-1.5 text-xs font-medium text-[#edf2ef] transition hover:bg-[#243d31]"
                >
                  <ReceiptText className="h-3.5 w-3.5 text-emerald-400" /> Request Bill
                </button>
                {activeBill && (
                  <button
                    onClick={() => setBillDrawerOpen(true)}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[#b84323] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#96341a]"
                  >
                    <ChefHat className="h-3.5 w-3.5" /> My Table Bill · <span className="font-mono-num">{formatMoney(activeBill.total_amount, sym)}</span>
                  </button>
                )}
              </>
            ) : table && !canTableOrder ? (
              <>
                <span className="inline-flex items-center gap-1.5 rounded-lg border border-[#253c31] bg-[#16271f] px-3 py-1.5 text-xs text-[#d1ddd6]">
                  <QrCode className="h-3.5 w-3.5 text-[#9db5a7]" /> Digital menu · Order with staff
                </span>
                {activeBill && (
                  <button
                    onClick={() => setBillDrawerOpen(true)}
                    className="inline-flex min-h-10 items-center gap-1.5 rounded-lg bg-[#b84323] px-4 py-1.5 text-xs font-semibold text-white transition hover:bg-[#96341a]"
                  >
                    <ReceiptText className="h-3.5 w-3.5" /> View Bill · <span className="font-mono-num">{formatMoney(activeBill.total_amount, sym)}</span>
                  </button>
                )}
              </>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-xs text-[#c8d6ce]">
                <QrCode className="h-3.5 w-3.5 text-[#9db5a7]" />
                {canTableOrder ? 'Browse mode · Scan a table QR code to place a dine-in order' : 'Digital menu · Order with staff'}
              </span>
            )}
          </div>
        </div>
      </header>

      {/* Sticky Search, Dietary & Underline Category Tabs */}
      <div className="sticky top-0 z-20 border-b border-[#dad4c7] bg-white">
        <div className="mx-auto max-w-6xl px-4 pt-3 sm:px-6">
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#525c56]" />
              <input
                aria-label="Search menu items"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search dishes, ingredients, drinks…"
                className="tf-input min-h-11 py-2 pl-9 pr-9 text-base sm:min-h-0 sm:text-sm"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  aria-label="Clear search"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full p-1.5 text-[#525c56] hover:bg-[#efede7]"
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
                ['bestseller', 'Popular'],
                ['spicy', 'Spicy'],
              ].map(([val, label]) => (
                <button
                  key={val}
                  onClick={() => setDietFilter(val)}
                  className={`min-h-9 shrink-0 rounded-lg border px-3 py-1.5 text-xs font-medium transition ${
                    dietFilter === val
                      ? 'border-[#122019] bg-[#122019] text-white'
                      : 'border-[#dedad0] bg-[#faf9f6] text-[#444d47] hover:border-[#c8c2b4]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <nav aria-label="Menu categories" className="no-scrollbar mt-3 flex gap-5 overflow-x-auto">
            <button
              onClick={() => setActiveCat('all')}
              className={`shrink-0 border-b-2 pb-2.5 text-xs font-semibold transition ${
                activeCat === 'all'
                  ? 'border-[#b84323] text-[#141715]'
                  : 'border-transparent text-[#525c56] hover:text-[#141715]'
              }`}
            >
              All ({data.items.length})
            </button>
            {categories.map((cat) => {
              const count = data.items.filter((i) => String(i.category_id) === String(cat.id)).length;
              return (
                <button
                  key={cat.id}
                  onClick={() => setActiveCat(cat.id)}
                  className={`shrink-0 border-b-2 pb-2.5 text-xs font-semibold transition ${
                    String(activeCat) === String(cat.id)
                      ? 'border-[#b84323] text-[#141715]'
                      : 'border-transparent text-[#525c56] hover:text-[#141715]'
                  }`}
                >
                  {cat.name} <span className="font-normal opacity-70">({count})</span>
                </button>
              );
            })}
          </nav>
        </div>
      </div>

      {/* Grouped Editorial Photo Card Grid */}
      <main className="mx-auto max-w-6xl space-y-10 px-4 py-7 sm:px-6 sm:py-9">
        {filteredItems.length === 0 ? (
          <div className="tf-card p-14 text-center">
            <p className="text-base font-semibold text-[#141715]">No dishes match your filter</p>
            <p className="mt-1 text-xs text-[#525c56]">Try clearing your search or switching category.</p>
            <button
              onClick={() => { setSearch(''); setDietFilter('all'); setActiveCat('all'); }}
              className="tf-btn-secondary mt-4 px-4 py-2 text-xs"
            >
              Clear filters
            </button>
          </div>
        ) : (
          categories
            .map((cat) => ({
              cat,
              items: filteredItems.filter((i) => String(i.category_id) === String(cat.id)),
            }))
            .filter((g) => g.items.length > 0)
            .map(({ cat, items }) => (
              <section key={cat.id}>
                <div className="mb-4 flex items-baseline justify-between border-b border-[#dad4c7] pb-2">
                  <h2 className="text-lg font-bold tracking-tight text-[#141715] sm:text-xl">{cat.name}</h2>
                  <span className="font-mono-num text-xs font-medium text-[#525c56]">
                    {items.length} {items.length === 1 ? 'dish' : 'dishes'}
                  </span>
                </div>
                <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                  {items.map((item) => {
                    const inCartQty = cart.filter((c) => c.menuItemId === item.id).reduce((s, c) => s + c.quantity, 0);
                    return (
                      <article
                        key={item.id}
                        onClick={() => item.is_available && canTableOrder && openCustomize(item)}
                        className={`tf-card group flex flex-col overflow-hidden rounded-2xl border-[#ddd8cd] ${
                          item.is_available
                            ? canTableOrder
                              ? 'tf-card-interactive cursor-pointer'
                              : 'hover:border-[#c9c2b4]'
                            : 'opacity-65'
                        }`}
                      >
                        <div className="relative aspect-[16/10] w-full shrink-0 overflow-hidden bg-[#e8e3d9]">
                          {item.image_url ? (
                            <img
                              src={item.image_url}
                              alt={item.name}
                              className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                              loading="lazy"
                              onError={(e) => {
                                e.currentTarget.style.display = 'none';
                              }}
                            />
                          ) : (
                            <div className="flex h-full w-full items-center justify-center text-[#969c98]">
                              <Utensils className="h-8 w-8" />
                            </div>
                          )}
                          <div className="absolute left-2.5 top-2.5 flex items-center gap-1.5">
                            {item.is_bestseller && item.is_available ? (
                              <span className="rounded-md bg-[#122019] px-2 py-0.5 text-xs font-semibold text-white">
                                Popular
                              </span>
                            ) : null}
                            {item.is_spicy && item.is_available ? (
                              <span className="inline-flex items-center gap-0.5 rounded-md bg-[#b84323] px-2 py-0.5 text-xs font-semibold text-white">
                                <Flame className="h-3 w-3" /> Spicy
                              </span>
                            ) : null}
                          </div>
                          {!item.is_available && (
                            <div className="absolute inset-0 flex items-center justify-center bg-[#122019]/75 text-xs font-semibold uppercase tracking-wide text-white">
                              Sold Out
                            </div>
                          )}
                        </div>

                        <div className="flex flex-1 flex-col p-4">
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <h3 className="text-[15px] font-semibold leading-snug text-[#141715]">{item.name}</h3>
                              {item.name_ml && <p className="mt-0.5 truncate text-xs text-[#525c56]">{item.name_ml}</p>}
                            </div>
                            <span className="font-mono-num shrink-0 text-[15px] font-bold text-[#141715]">
                              {formatMoney(item.price, sym)}
                            </span>
                          </div>
                          <p className="mt-1.5 line-clamp-2 flex-1 text-xs leading-relaxed text-[#525c56]">{item.description}</p>

                          <div className="mt-3.5 flex items-center justify-between gap-2 border-t border-[#eeebe4] pt-3">
                            <div className="flex items-center gap-2 text-xs text-[#525c56]">
                              <DietaryDot dietary={item.dietary} />
                              <span className="inline-flex items-center gap-1">
                                <Clock className="h-3 w-3" /> {item.prep_minutes} min
                              </span>
                            </div>
                            {item.is_available && canTableOrder && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  if ((item.modifiers || []).length > 0) openCustomize(item);
                                  else addToCart(item, [], '', 1);
                                }}
                                className="inline-flex min-h-9 items-center gap-1 rounded-lg bg-[#122019] px-3.5 py-1.5 text-xs font-semibold text-white transition hover:bg-[#b84323]"
                              >
                                <Plus className="h-3.5 w-3.5" /> {inCartQty > 0 ? `Add (${inCartQty})` : 'Add'}
                              </button>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            ))
        )}
      </main>

      {feedback && (
        <div role="status" aria-live="polite" className="fixed left-1/2 top-4 z-50 -translate-x-1/2 rounded-lg border border-[#253c31] bg-[#122019] px-4 py-2 text-xs font-medium text-white shadow-xl">
          {feedback}
        </div>
      )}

      {/* Floating Cart Bar */}
      {canTableOrder && cartCount > 0 && (
        <div className="tf-animate-bar fixed inset-x-0 bottom-0 z-30 flex justify-center px-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <button
            onClick={() => setCartOpen(true)}
            className="flex min-h-14 w-full max-w-lg items-center justify-between rounded-xl bg-[#b84323] px-5 py-3 text-white shadow-xl transition active:scale-[0.99] hover:bg-[#96341a]"
          >
            <div className="flex items-center gap-3">
              <span className="font-mono-num flex h-7 w-7 items-center justify-center rounded-lg bg-white/20 text-xs font-bold">
                {cartCount}
              </span>
              <div className="text-left">
                <p className="text-xs font-semibold">{table ? `Review Order · Table ${table.code}` : 'Review Order'}</p>
                <p className="text-[11px] text-white/80">Sends straight to kitchen &amp; table bill</p>
              </div>
            </div>
            <span className="font-mono-num flex items-center gap-1.5 text-sm font-semibold">
              {formatMoney(cartSubtotal, sym)} <ShoppingBag className="h-4 w-4" />
            </span>
          </button>
        </div>
      )}

      {/* Item Detail / Customization Modal */}
      {selectedItem && (
        <div
          className="tf-animate-fade fixed inset-0 z-50 flex items-end justify-center bg-[#0e1712]/60 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={selectedItem.name}
          onClick={() => setSelectedItem(null)}
        >
          <div className="tf-animate-sheet-sm-modal safe-bottom max-h-[90vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-[#e4e1d9] bg-white shadow-xl sm:rounded-xl sm:pb-0" onClick={(e) => e.stopPropagation()}>
            {selectedItem.image_url && (
              <div className="relative h-48 w-full bg-[#efede7]">
                <img src={selectedItem.image_url} alt={selectedItem.name} className="h-full w-full object-cover" />
                <button
                  onClick={() => setSelectedItem(null)}
                  aria-label="Close item details"
                  className="absolute right-3 top-3 rounded-lg bg-white/95 p-1.5 text-[#141715] shadow-md hover:bg-white"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            )}
            <div className="p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <DietaryDot dietary={selectedItem.dietary} />
                    <span className="text-[11px] text-[#6e7671]">{selectedItem.prep_minutes} min prep</span>
                  </div>
                  <h3 className="mt-1 text-lg font-bold text-[#141715]">{selectedItem.name}</h3>
                  <p className="mt-1 text-xs leading-relaxed text-[#6e7671]">{selectedItem.description}</p>
                </div>
                {!selectedItem.image_url && (
                  <button onClick={() => setSelectedItem(null)} aria-label="Close" className="rounded-lg p-1 text-[#6e7671] hover:bg-[#efede7]">
                    <X className="h-4 w-4" />
                  </button>
                )}
              </div>

              {(selectedItem.modifiers || []).length > 0 && (
                <div className="mt-4 space-y-2 border-t border-[#efede7] pt-4">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#525c56]">Customizations</p>
                  {(selectedItem.modifiers || []).map((mod) => {
                    const checked = selectedMods.some((m) => m.name === mod.name);
                    return (
                      <label
                        key={mod.name}
                        className={`flex cursor-pointer items-center justify-between rounded-lg border px-3 py-2.5 text-xs transition ${
                          checked ? 'border-[#b84323] bg-[#fbf3f0]' : 'border-[#e4e1d9] hover:bg-[#faf9f6]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() =>
                              setSelectedMods((prev) =>
                                checked ? prev.filter((m) => m.name !== mod.name) : [...prev, mod]
                              )
                            }
                            className="accent-[#b84323]"
                          />
                          <span className="font-medium text-[#141715]">{mod.name}</span>
                        </div>
                        <span className="font-mono-num font-semibold text-[#4a524d]">
                          {Number(mod.price) > 0 ? `+${formatMoney(mod.price, sym)}` : 'Free'}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}

              <div className="mt-4">
                <label className="tf-label" htmlFor="item-note">Kitchen note (optional)</label>
                <input
                  id="item-note"
                  value={itemNote}
                  onChange={(e) => setItemNote(e.target.value)}
                  placeholder="e.g. less spicy, no onions"
                  className="tf-input min-h-11 px-3 py-2 text-base sm:min-h-0 sm:text-xs"
                />
              </div>

              <div className="mt-5 flex items-center gap-3">
                <div className="flex items-center gap-1 rounded-lg border border-[#e4e1d9] bg-[#faf9f6] p-1">
                  <button
                    type="button"
                    aria-label="Decrease quantity"
                    onClick={() => setModalQty((q) => Math.max(1, q - 1))}
                    className="flex min-h-10 min-w-10 items-center justify-center rounded-md hover:bg-white sm:min-h-8 sm:min-w-8"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="font-mono-num w-7 text-center text-sm font-semibold">{modalQty}</span>
                  <button
                    type="button"
                    aria-label="Increase quantity"
                    onClick={() => setModalQty((q) => Math.min(20, q + 1))}
                    className="flex min-h-10 min-w-10 items-center justify-center rounded-md hover:bg-white sm:min-h-8 sm:min-w-8"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>
                <button
                  onClick={() => {
                    addToCart(selectedItem, selectedMods, itemNote, modalQty);
                    setSelectedItem(null);
                  }}
                  className="tf-btn-primary flex-1 py-2.5 text-sm"
                >
                  Add to Order · <span className="font-mono-num">{formatMoney(modalUnitTotal * modalQty, sym)}</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Cart Drawer */}
      {cartOpen && (
        <div
          className="tf-animate-fade fixed inset-0 z-50 flex items-end justify-center bg-[#0e1712]/60 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Your order cart"
          onClick={() => setCartOpen(false)}
        >
          <div className="tf-animate-sheet-sm-modal safe-bottom max-h-[88vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-[#e4e1d9] bg-white p-5 shadow-xl sm:rounded-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-[#efede7] pb-3">
              <div>
                <h3 className="text-base font-semibold text-[#141715]">Your Order</h3>
                <p className="text-xs text-[#6e7671]">{table ? `${table.name} (${table.code})` : 'Scan a table QR to place order'}</p>
              </div>
              <button onClick={() => setCartOpen(false)} aria-label="Close cart" className="rounded-lg p-1 text-[#6e7671] hover:bg-[#efede7]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-2.5">
              {cart.map((c) => {
                const unit = Number(c.price) + (c.modifiers || []).reduce((s, m) => s + Number(m.price || 0), 0);
                return (
                  <div key={c.key} className="flex items-start justify-between gap-3 rounded-lg border border-[#e4e1d9] bg-[#faf9f6] p-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#141715]">{c.name}</p>
                      {(c.modifiers || []).length > 0 && (
                        <p className="text-[11px] text-[#6e7671]">+ {c.modifiers.map((m) => m.name).join(', ')}</p>
                      )}
                      {c.notes && <p className="text-[11px] italic text-amber-800">{c.notes}</p>}
                      <p className="font-mono-num mt-1 text-xs font-semibold text-[#141715]">{formatMoney(unit * c.quantity, sym)}</p>
                    </div>
                    <div className="flex items-center gap-1 rounded-md border border-[#e4e1d9] bg-white p-0.5">
                      <button aria-label="Decrease" onClick={() => updateCartQty(c.key, -1)} className="flex min-h-9 min-w-9 items-center justify-center rounded hover:bg-[#efede7]"><Minus className="h-3.5 w-3.5" /></button>
                      <span className="font-mono-num w-6 text-center text-xs font-semibold">{c.quantity}</span>
                      <button aria-label="Increase" onClick={() => updateCartQty(c.key, 1)} className="flex min-h-9 min-w-9 items-center justify-center rounded hover:bg-[#efede7]"><Plus className="h-3.5 w-3.5" /></button>
                    </div>
                  </div>
                );
              })}
            </div>
            {table && (
              <div className="mt-4">
                <label className="tf-label" htmlFor="guest-name">Your name (optional)</label>
                <input
                  id="guest-name"
                  value={guestName}
                  onChange={(e) => setGuestName(e.target.value)}
                  placeholder="For the table bill"
                  className="tf-input min-h-11 px-3 py-2 text-base sm:min-h-0 sm:text-xs"
                />
              </div>
            )}
            <div className="mt-4 flex items-center justify-between border-t border-[#efede7] pt-3 text-sm font-semibold">
              <span>Subtotal</span>
              <span className="font-mono-num">{formatMoney(cartSubtotal, sym)}</span>
            </div>
            <p className="mt-1 text-[11px] text-[#6e7671]">
              {restaurant.tax_rate}% {restaurant.tax_label} applies on your final combined bill.
            </p>
            {table ? (
              <button
                onClick={submitTableOrder}
                disabled={submitting}
                className="tf-btn-primary mt-4 w-full py-2.5 text-sm disabled:opacity-60"
              >
                {submitting ? 'Sending to kitchen…' : `Place Order (Table ${table.code})`}
              </button>
            ) : canDelivery ? (
              <Link to={`/order/${slug}`} className="tf-btn-dark mt-4 block w-full py-2.5 text-center text-sm">
                Continue to Delivery / Pickup
              </Link>
            ) : null}
          </div>
        </div>
      )}

      {/* Active Table Bill Drawer */}
      {billDrawerOpen && activeBill && (
        <div
          className="tf-animate-fade fixed inset-0 z-50 flex items-end justify-center bg-[#0e1712]/60 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Active table bill"
          onClick={() => setBillDrawerOpen(false)}
        >
          <div className="tf-animate-sheet-sm-modal safe-bottom max-h-[88vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-[#e4e1d9] bg-white p-5 shadow-xl sm:rounded-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-start justify-between border-b border-[#efede7] pb-3">
              <div>
                <h3 className="text-base font-semibold text-[#141715]">Table {table?.code} Bill</h3>
                <p className="font-mono-num text-xs text-[#6e7671]">{activeBill.invoice_no}</p>
              </div>
              <button onClick={() => setBillDrawerOpen(false)} aria-label="Close bill" className="rounded-lg p-1 text-[#6e7671] hover:bg-[#efede7]">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 space-y-1.5">
              <p className="text-xs font-semibold uppercase tracking-wide text-[#525c56]">Order Status</p>
              {(activeBill.orders || []).map((o) => (
                <div key={o.id} className="flex items-center justify-between rounded-lg border border-[#e4e1d9] bg-[#faf9f6] px-3 py-2 text-xs">
                  <span className="font-mono-num font-semibold text-[#141715]">{o.order_no}</span>
                  <StatusPill status={o.kitchen_status} />
                </div>
              ))}
            </div>
            <div className="mt-4 space-y-1.5 border-t border-[#efede7] pt-3">
              {(activeBill.items || []).filter((i) => i.item_status !== 'voided').map((it) => (
                <div key={it.id} className="flex justify-between text-xs">
                  <span className="text-[#4a524d]">
                    {it.quantity}× {it.name} <span className="text-xs capitalize text-[#525c56]">({it.item_status})</span>
                  </span>
                  <span className="font-mono-num font-semibold text-[#141715]">
                    {formatMoney(Number(it.unit_price) * Number(it.quantity), sym)}
                  </span>
                </div>
              ))}
            </div>
            <div className="mt-4 space-y-1 border-t border-dashed border-[#cfcac0] pt-3 text-xs">
              <div className="flex justify-between text-[#6e7671]"><span>Subtotal</span><span className="font-mono-num">{formatMoney(activeBill.subtotal, sym)}</span></div>
              <div className="flex justify-between text-[#6e7671]"><span>{restaurant.tax_label} ({restaurant.tax_rate}%)</span><span className="font-mono-num">{formatMoney(activeBill.tax_amount, sym)}</span></div>
              {Number(activeBill.service_charge) > 0 && (
                <div className="flex justify-between text-[#6e7671]"><span>Service charge</span><span className="font-mono-num">{formatMoney(activeBill.service_charge, sym)}</span></div>
              )}
              <div className="flex justify-between border-t border-[#e4e1d9] pt-2 text-sm font-bold text-[#141715]">
                <span>Total</span><span className="font-mono-num">{formatMoney(activeBill.total_amount, sym)}</span>
              </div>
            </div>
            <div className="mt-5 grid grid-cols-2 gap-2">
              {canTableOrder && (
                <button onClick={() => handleTableAction('request_bill')} className="tf-btn-secondary py-2.5 text-xs">
                  Request QR
                </button>
              )}
              <Link
                to={`/pay/${activeBill.id}`}
                className={`inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#166534] py-2.5 text-xs font-semibold text-white hover:bg-[#14532d] ${canTableOrder ? '' : 'col-span-2'}`}
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Pay Now
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
