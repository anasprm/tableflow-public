import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Plus, Trash2, Edit3, X, ExternalLink, Download, Upload, Check, RefreshCw } from 'lucide-react';
import { apiFetch, getToken } from '../lib/api.js';
import { useAuth } from '../context/AuthContext.jsx';
import { formatMoney } from '../lib/format.js';
import { DietaryDot } from '../components/Badges.jsx';
import { buildMenuUrl } from '../lib/qr.js';
import { planHasFeature } from '../lib/plans.js';
import CustomSelect from '../components/CustomSelect.jsx';
import { PremiumDrawer } from '../components/PremiumOverlay.jsx';
import { PremiumModal } from '../components/PremiumOverlay.jsx';

export default function MenuManager() {
  const { restaurant } = useAuth();
  const sym = restaurant?.currency_symbol || '₹';
  const hasInventory = planHasFeature(restaurant?.plan, 'inventory');
  const [data, setData] = useState({ categories: [], items: [] });
  const [catFilter, setCatFilter] = useState('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [newCatName, setNewCatName] = useState('');
  const [form, setForm] = useState({
    category_id: '', name: '', name_ml: '', short_code: '', station: 'main', allergens: '',
    description: '', price: '', cost_price: '',
    dietary: 'veg', is_spicy: false, is_bestseller: false, prep_minutes: 12, stock_count: '', image_url: '',
    modifiers: [],
  });
  const [search, setSearch] = useState('');
  const [inlinePrice, setInlinePrice] = useState({ id: null, value: '' });
  const [formError, setFormError] = useState('');
  const [syncingMenu, setSyncingMenu] = useState(false);
  const [syncMessage, setSyncMessage] = useState('');
  const [deleteDishConfirm, setDeleteDishConfirm] = useState(null);
  const [menuSyncedAt, setMenuSyncedAt] = useState(restaurant?.public_menu_synced_at || '');
  const csvInputRef = useRef(null);

  const saveInlinePrice = async (item) => {
    const num = Number(inlinePrice.value);
    if (!Number.isFinite(num) || num < 0) {
      setInlinePrice({ id: null, value: '' });
      return;
    }
    try {
      await apiFetch(`/api/admin/menu/items/${item.id}`, { method: 'PATCH', body: { price: num } });
    } catch (err) {
      setFormError(err.message);
      return;
    }
    setInlinePrice({ id: null, value: '' });
    load();
  };

  const load = useCallback(async () => {
    const res = await apiFetch('/api/admin/menu');
    setData(res);
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const openNew = () => {
    setEditing(null);
    setForm({
      category_id: data.categories[0]?.id || '', name: '', name_ml: '', short_code: '', station: 'main', allergens: '',
      description: '', price: '', cost_price: '',
      dietary: 'veg', is_spicy: false, is_bestseller: false, prep_minutes: 12, stock_count: '', image_url: '',
      modifiers: [],
    });
    setModalOpen(true);
  };

  const openEdit = (it) => {
    setEditing(it);
    setForm({
      category_id: it.category_id, name: it.name, name_ml: it.name_ml || '', short_code: it.short_code || '',
      station: it.station || 'main', allergens: it.allergens || '',
      description: it.description, price: it.price, cost_price: it.cost_price,
      dietary: it.dietary, is_spicy: !!it.is_spicy, is_bestseller: !!it.is_bestseller, prep_minutes: it.prep_minutes,
      stock_count: it.stock_count ?? '', image_url: it.image_url || '',
      modifiers: Array.isArray(it.modifiers) ? it.modifiers.map((m) => ({ name: m.name || '', price: m.price ?? 0 })) : [],
    });
    setModalOpen(true);
  };

  const saveItem = async (e) => {
    e.preventDefault();
    const payload = {
      ...form,
      price: Number(form.price),
      cost_price: Number(form.cost_price || 0),
      prep_minutes: Number(form.prep_minutes || 12),
      stock_count: form.stock_count === '' ? null : Number(form.stock_count),
      modifiers: (form.modifiers || [])
        .filter((m) => m.name && m.name.trim())
        .map((m) => ({ name: m.name.trim(), price: Number(m.price || 0) })),
    };
    setFormError('');
    try {
      if (editing) await apiFetch(`/api/admin/menu/items/${editing.id}`, { method: 'PATCH', body: payload });
      else await apiFetch('/api/admin/menu/items', { method: 'POST', body: payload });
    } catch (err) {
      setFormError(err.message);
      return;
    }
    setModalOpen(false);
    load();
  };

  const toggleAvailable = async (it) => {
    await apiFetch(`/api/admin/menu/items/${it.id}`, { method: 'PATCH', body: { is_available: it.is_available ? 0 : 1 } });
    load();
  };

  const deleteItem = async (id) => {
    await apiFetch(`/api/admin/menu/items/${id}`, { method: 'DELETE' });
    setDeleteDishConfirm(null);
    load();
  };

  const handleImageUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = async () => {
        const maxW = 800;
        const scale = img.width > maxW ? maxW / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
        try {
          const res = await apiFetch('/api/admin/menu/upload-image', {
            method: 'POST',
            body: { dataUrl, filename: file.name },
          });
          setForm((prev) => ({ ...prev, image_url: res.url }));
        } catch (err) {
          window.alert(err.message || 'Image upload failed');
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  };

  const addCategory = async (e) => {
    e.preventDefault();
    if (!newCatName.trim()) return;
    await apiFetch('/api/admin/menu/categories', { method: 'POST', body: { name: newCatName } });
    setNewCatName('');
    load();
  };

  const exportCsv = async () => {
    const res = await fetch('/api/admin/menu/export', { headers: { Authorization: `Bearer ${getToken()}` } });
    if (!res.ok) return;
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'tableflow-menu.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const parseCsv = (csvText) => {
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    for (let i = 0; i < csvText.length; i += 1) {
      const char = csvText[i];
      const next = csvText[i + 1];
      if (char === '"' && quoted && next === '"') {
        field += '"';
        i += 1;
      } else if (char === '"') {
        quoted = !quoted;
      } else if (char === ',' && !quoted) {
        row.push(field);
        field = '';
      } else if ((char === '\n' || char === '\r') && !quoted) {
        if (char === '\r' && next === '\n') i += 1;
        row.push(field);
        if (row.some((value) => value !== '')) rows.push(row);
        row = [];
        field = '';
      } else {
        field += char;
      }
    }
    row.push(field);
    if (row.some((value) => value !== '')) rows.push(row);
    if (rows.length < 2) throw new Error('CSV must include a header row and at least one menu row.');
    const headers = rows[0].map((h) => h.trim());
    return rows.slice(1).map((values) => Object.fromEntries(headers.map((h, index) => [h, values[index] ?? ''])));
  };

  const importCsv = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setFormError('');
    try {
      const parsed = parseCsv(await file.text());
      const items = parsed.map((row) => ({
        short_code: row.Code,
        name: row.Name,
        name_ml: row.MalayalamName,
        category: row.Category,
        price: row.Price,
        cost_price: row.Cost,
        dietary: row.Dietary,
        station: row.Station,
        prep_minutes: row.PrepMinutes,
        stock_count: row.Stock,
        allergens: row.Allergens,
        available: row.Available,
        description: row.Description,
      }));
      const res = await apiFetch('/api/admin/menu/import', { method: 'POST', body: { items } });
      setFormError('');
      setSyncMessage(`Imported ${res.created || 0} menu rows.${res.errors?.length ? ` ${res.errors.length} rows skipped.` : ''}`);
      load();
    } catch (err) {
      setFormError(err.message || 'Unable to import CSV.');
    }
  };

  const syncPublicMenu = async () => {
    setSyncingMenu(true);
    setSyncMessage('');
    try {
      const result = await apiFetch('/api/admin/sync/flush', { method: 'POST' });
      const now = new Date().toISOString();
      setMenuSyncedAt(now);
      setSyncMessage(result.mode === 'cloud-relay'
        ? `Public menu synced. ${buildMenuUrl(restaurant?.slug || '')}`
        : 'Local QR sync complete. Configure cloud setup to publish online.');
    } catch (err) {
      setSyncMessage(err.message || 'Public menu sync failed. Retry.');
    } finally {
      setSyncingMenu(false);
    }
  };

  const visible = data.items.filter((i) => {
    const matchCat = catFilter === 'all' || String(i.category_id) === String(catFilter);
    const q = search.trim().toLowerCase();
    const matchQ = !q || i.name.toLowerCase().includes(q) || (i.short_code || '').toLowerCase().includes(q) || (i.name_ml || '').toLowerCase().includes(q);
    return matchCat && matchQ;
  });

  return (
    <div className="tf-page-shell mx-auto max-w-7xl space-y-5 p-4 lg:p-6">
      {formError && <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700">{formError}</div>}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#635bdb]">Menu control</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#18202f]">Menu</h1>
          <p className="mt-1 text-sm text-[#667085]">Categories, prices, Malayalam names, stations, add-ons, and stock.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or code…"
            className="tf-input w-48 px-3 py-2 text-xs"
          />
          <button onClick={exportCsv} className="tf-btn-secondary px-3 py-2 text-xs">
            <Download className="h-3.5 w-3.5" /> CSV
          </button>
          <button type="button" onClick={() => csvInputRef.current?.click()} className="tf-btn-secondary px-3 py-2 text-xs">
            <Upload className="h-3.5 w-3.5" /> Import CSV
          </button>
          <input ref={csvInputRef} type="file" accept=".csv,text/csv" onChange={importCsv} className="hidden" />
          <a href={buildMenuUrl(restaurant?.slug || '')} target="_blank" rel="noreferrer" className="tf-btn-secondary px-3 py-2 text-xs">
            Preview Menu <ExternalLink className="h-3.5 w-3.5" />
          </a>
          <button onClick={openNew} className="tf-btn-primary px-3.5 py-2 text-xs"><Plus className="h-3.5 w-3.5" /> Add Dish</button>
        </div>
      </div>

      <div className={`rounded-xl border p-3 text-xs ${menuSyncedAt ? 'border-emerald-200 bg-emerald-50 text-emerald-900' : 'border-amber-200 bg-amber-50 text-amber-900'}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="font-semibold">{menuSyncedAt ? 'Public menu synced' : 'Public menu not synced'}</p>
            <p className="mt-1">{menuSyncedAt ? `Last sync: ${menuSyncedAt}` : 'Add/import your menu, then sync it to the public storefront.'}</p>
          </div>
          <button type="button" onClick={syncPublicMenu} disabled={syncingMenu} className="tf-btn-dark px-3 py-2 text-xs">
            <RefreshCw className={`h-3.5 w-3.5 ${syncingMenu ? 'animate-spin' : ''}`} /> {syncingMenu ? 'Syncing…' : 'Sync Public Menu'}
          </button>
        </div>
        {syncMessage && <p className="mt-2 font-medium">{syncMessage}</p>}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="no-scrollbar flex gap-1 overflow-x-auto rounded-lg border border-[#e5e3dc] bg-[#efede8] p-0.5">
          <button onClick={() => setCatFilter('all')} className={`shrink-0 rounded-md px-3 py-1.5 text-xs font-medium ${catFilter === 'all' ? 'bg-white text-zinc-950 shadow-xs' : 'text-zinc-500'}`}>
            All ({data.items.length})
          </button>
          {data.categories.map((c) => (
            <button key={c.id} onClick={() => setCatFilter(c.id)} className={`shrink-0 rounded-md px-3 py-1.5 text-xs font-medium ${String(catFilter) === String(c.id) ? 'bg-white text-zinc-950 shadow-xs' : 'text-zinc-500'}`}>
              {c.name}
            </button>
          ))}
        </div>
        <form onSubmit={addCategory} className="ml-auto flex gap-1.5">
          <input value={newCatName} onChange={(e) => setNewCatName(e.target.value)} placeholder="New category…" className="tf-input w-40 px-3 py-1.5 text-xs" />
          <button type="submit" className="tf-btn-dark px-3 py-1.5 text-xs">Add</button>
        </form>
      </div>

      <div className="tf-card overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-200 bg-[#f5f4f0] text-xs font-medium uppercase tracking-wide text-zinc-600">
              <tr>
                <th className="px-4 py-3">Dish</th>
                <th className="px-4 py-3">Category</th>
                <th className="px-4 py-3 text-right">Price</th>
                {hasInventory && <th className="px-4 py-3 text-right">Cost / Margin</th>}
                {hasInventory && <th className="px-4 py-3 text-center">Stock</th>}
                <th className="px-4 py-3 text-center">Availability</th>
                <th className="px-4 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100">
              {visible.map((it) => {
                const cat = data.categories.find((c) => c.id === it.category_id);
                const margin = it.price > 0 ? Math.round(((it.price - (it.cost_price || 0)) / it.price) * 100) : 0;
                return (
                  <tr key={it.id} className="hover:bg-[#f5f4f0]">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        {it.image_url ? (
                          <img src={it.image_url} alt={it.name} className="h-10 w-10 rounded-lg bg-[#efede8] object-cover" />
                        ) : (
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-[#e5e3dc] bg-[#f5f4f0] text-xs font-semibold text-zinc-500">
                            {it.name.slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div>
                          <div className="flex items-center gap-1.5">
                            <DietaryDot dietary={it.dietary} />
                            <span className="font-semibold text-zinc-900">{it.name}</span>
                          </div>
                          <p className="line-clamp-1 max-w-xs text-xs text-zinc-400">{it.description}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-zinc-600">{cat?.name}</td>
                    <td className="font-mono-num px-4 py-3 text-right font-semibold text-zinc-950">
                      {inlinePrice.id === it.id ? (
                        <div className="inline-flex items-center justify-end gap-1">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            autoFocus
                            aria-label={`New price for ${it.name}`}
                            value={inlinePrice.value}
                            onChange={(e) => setInlinePrice({ id: it.id, value: e.target.value })}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') saveInlinePrice(it);
                              if (e.key === 'Escape') setInlinePrice({ id: null, value: '' });
                            }}
                            className="tf-input w-20 px-2 py-1 text-right text-xs"
                          />
                          <button type="button" onClick={() => saveInlinePrice(it)} aria-label="Save price" className="rounded bg-emerald-600 p-1 text-white hover:bg-emerald-700">
                            <Check className="h-3 w-3" />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setInlinePrice({ id: it.id, value: String(it.price) })}
                          title="Click to edit price inline"
                          className="rounded px-1.5 py-0.5 hover:bg-[#efede8]"
                        >
                          {formatMoney(it.price, sym)}
                        </button>
                      )}
                    </td>
                    {hasInventory && (
                      <td className="font-mono-num px-4 py-3 text-right text-zinc-500">
                        {formatMoney(it.cost_price, sym)} <span className="ml-1 font-semibold text-emerald-700">{margin}%</span>
                      </td>
                    )}
                    {hasInventory && (
                      <td className="font-mono-num px-4 py-3 text-center">
                        {it.stock_count === null || it.stock_count === undefined ? (
                          <span className="text-zinc-400">Unlimited</span>
                        ) : (
                          <span className={it.stock_count <= 5 ? 'font-semibold text-amber-700' : 'text-zinc-700'}>{it.stock_count}</span>
                        )}
                      </td>
                    )}
                    <td className="px-4 py-3 text-center">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={!!it.is_available}
                        aria-label={`Toggle availability for ${it.name}`}
                        onClick={() => toggleAvailable(it)}
                        className={`inline-flex items-center gap-2 rounded-full border px-2 py-1 text-xs font-medium transition ${
                          it.is_available ? 'border-emerald-300 bg-emerald-50 text-emerald-800' : 'border-red-300 bg-red-50 text-red-700'
                        }`}
                      >
                        <span className={`h-2.5 w-2.5 rounded-full ${it.is_available ? 'bg-emerald-600' : 'bg-red-600'}`} />
                        {it.is_available ? 'Available' : 'Sold Out'}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex gap-1">
                        <button onClick={() => openEdit(it)} className="rounded-md border border-[#e5e3dc] bg-white p-1.5 text-zinc-600 hover:bg-zinc-50"><Edit3 className="h-3.5 w-3.5" /></button>
                        <button onClick={() => setDeleteDishConfirm(it)} className="rounded-md border border-transparent p-1.5 text-zinc-400 hover:border-red-200 hover:bg-red-50 hover:text-red-600"><Trash2 className="h-3.5 w-3.5" /></button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {modalOpen && (
        <PremiumDrawer open onClose={() => setModalOpen(false)} title={editing ? 'Edit Dish' : 'Add Dish'} description="Keep the menu clear, accurate, and ready for staff and guests." width="max-w-lg">
          <form onSubmit={saveItem} className="flex h-full flex-col">
            <div className="grid flex-1 grid-cols-2 gap-3 text-xs">
              <div>
                <label className="mb-1 block font-medium text-zinc-700">Name (English) *</label>
                <input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className="tf-input px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="mb-1 block font-medium text-zinc-700">Malayalam Name</label>
                <input value={form.name_ml || ''} onChange={(e) => setForm({ ...form, name_ml: e.target.value })} placeholder="മലയാളം പേര്" className="tf-input px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="mb-1 block font-medium text-zinc-700">Short Code</label>
                <input value={form.short_code || ''} onChange={(e) => setForm({ ...form, short_code: e.target.value })} placeholder="e.g. CB01" className="tf-input font-mono-num px-3 py-2 text-sm uppercase" />
              </div>
              <div>
                <label className="mb-1 block font-medium text-zinc-700">Kitchen Station</label>
                <CustomSelect
                  ariaLabel="Kitchen Station"
                  value={form.station || 'main'}
                  onChange={(val) => setForm({ ...form, station: val })}
                  className="w-full"
                  buttonClassName="h-[38px]"
                  options={[
                    { value: 'main', label: 'Main Kitchen' },
                    { value: 'tandoor', label: 'Tandoor / Grill' },
                    { value: 'drinks', label: 'Drinks / Bar' },
                    { value: 'dessert', label: 'Dessert' },
                  ]}
                />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block font-medium text-zinc-700">Allergens (optional)</label>
                <input value={form.allergens || ''} onChange={(e) => setForm({ ...form, allergens: e.target.value })} placeholder="e.g. Nuts, Dairy, Gluten" className="tf-input px-3 py-2 text-sm" />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block font-medium text-zinc-600">Description</label>
                <textarea rows={2} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="tf-input px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="mb-1 block font-medium text-zinc-600">Category *</label>
                <CustomSelect
                  ariaLabel="Category"
                  value={form.category_id}
                  onChange={(val) => setForm({ ...form, category_id: val })}
                  className="w-full"
                  buttonClassName="h-[38px]"
                  options={data.categories.map((c) => ({ value: c.id, label: c.name }))}
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-zinc-600">Dietary</label>
                <CustomSelect
                  ariaLabel="Dietary"
                  value={form.dietary}
                  onChange={(val) => setForm({ ...form, dietary: val })}
                  className="w-full"
                  buttonClassName="h-[38px]"
                  options={[
                    { value: 'veg', label: 'Veg' },
                    { value: 'non_veg', label: 'Non-Veg' },
                    { value: 'vegan', label: 'Vegan' },
                    { value: 'egg', label: 'Egg' },
                  ]}
                />
              </div>
              <div>
                <label className="mb-1 block font-medium text-zinc-600">Price ({sym}) *</label>
                <input required type="number" step="0.01" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} className="tf-input px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="mb-1 block font-medium text-zinc-600">Cost ({sym})</label>
                <input type="number" step="0.01" value={form.cost_price} onChange={(e) => setForm({ ...form, cost_price: e.target.value })} className="tf-input px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="mb-1 block font-medium text-zinc-600">Prep Time (min)</label>
                <input type="number" value={form.prep_minutes} onChange={(e) => setForm({ ...form, prep_minutes: e.target.value })} className="tf-input px-3 py-2 text-sm" />
              </div>
              <div>
                <label className="mb-1 block font-medium text-zinc-600">Stock (blank = unlimited)</label>
                <input type="number" value={form.stock_count} onChange={(e) => setForm({ ...form, stock_count: e.target.value })} className="tf-input px-3 py-2 text-sm" />
              </div>
              <div className="col-span-2">
                <label className="mb-1 block font-medium text-zinc-700">Dish Photo (offline local upload or optional URL)</label>
                <div className="flex flex-wrap gap-2">
                  <label className="tf-btn-secondary cursor-pointer px-3 py-2 text-xs">
                    Upload Image
                    <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleImageUpload} className="hidden" />
                  </label>
                  <input value={form.image_url} onChange={(e) => setForm({ ...form, image_url: e.target.value })} placeholder="/uploads/… or https://… (optional)" className="tf-input min-w-[180px] flex-1 px-3 py-2 text-sm" />
                </div>
              </div>
              <label className="flex items-center gap-2 font-medium text-zinc-700">
                <input type="checkbox" checked={form.is_bestseller} onChange={(e) => setForm({ ...form, is_bestseller: e.target.checked })} className="accent-[#d9480f]" /> Popular Tag
              </label>
              <label className="flex items-center gap-2 font-medium text-zinc-700">
                <input type="checkbox" checked={form.is_spicy} onChange={(e) => setForm({ ...form, is_spicy: e.target.checked })} className="accent-[#d9480f]" /> Spicy Tag
              </label>

              <div className="col-span-2 border-t border-zinc-100 pt-3">
                <div className="mb-2 flex items-center justify-between">
                  <label className="font-medium text-zinc-700">Add-ons &amp; Modifiers</label>
                  <button
                    type="button"
                    onClick={() => setForm({ ...form, modifiers: [...(form.modifiers || []), { name: '', price: 0 }] })}
                    className="inline-flex items-center gap-1 rounded-md border border-[#e5e3dc] bg-[#f5f4f0] px-2 py-1 text-xs font-medium text-zinc-800 hover:bg-zinc-100"
                  >
                    <Plus className="h-3 w-3" /> Add Option
                  </button>
                </div>
                {(form.modifiers || []).length === 0 ? (
                  <p className="text-xs text-zinc-500">No add-ons configured (e.g. Extra Cheese, Butter Naan, Large).</p>
                ) : (
                  <div className="space-y-2">
                    {form.modifiers.map((mod, idx) => (
                      <div key={idx} className="flex items-center gap-2">
                        <input
                          placeholder="Option name"
                          value={mod.name}
                          onChange={(e) => {
                            const next = [...form.modifiers];
                            next[idx] = { ...next[idx], name: e.target.value };
                            setForm({ ...form, modifiers: next });
                          }}
                          className="tf-input flex-1 px-2.5 py-1.5 text-xs"
                        />
                        <input
                          type="number"
                          step="1"
                          placeholder={`+${sym}`}
                          value={mod.price}
                          onChange={(e) => {
                            const next = [...form.modifiers];
                            next[idx] = { ...next[idx], price: e.target.value };
                            setForm({ ...form, modifiers: next });
                          }}
                          className="tf-input font-mono-num w-24 px-2.5 py-1.5 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => setForm({ ...form, modifiers: form.modifiers.filter((_, i) => i !== idx) })}
                          className="rounded p-1.5 text-zinc-500 hover:bg-red-50 hover:text-red-700"
                          aria-label="Remove modifier"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
                {deleteDishConfirm && (
                  <PremiumModal open onClose={() => setDeleteDishConfirm(null)} title={`Delete ${deleteDishConfirm.name}?`} description="Past bills stay unchanged. This dish will be removed from the active menu." tone="danger" size="sm" footer={
                    <div className="flex gap-2">
                      <button type="button" onClick={() => setDeleteDishConfirm(null)} className="tf-btn-secondary flex-1 py-2 text-xs">Cancel</button>
                      <button type="button" onClick={() => deleteItem(deleteDishConfirm.id)} className="flex-1 rounded-lg bg-red-700 py-2 text-xs font-semibold text-white">Delete Dish</button>
                    </div>
                  }>
                    <p className="text-xs leading-relaxed text-zinc-600">Existing kitchen tickets and bills will keep the dish name, price, and quantity already recorded.</p>
                  </PremiumModal>
                )}
              </div>
            </div>
            <div className="border-t border-zinc-200 bg-white px-5 py-3">
              <button type="submit" className="tf-btn-primary w-full py-2.5 text-sm">
                {editing ? 'Save Changes' : 'Create Dish'}
              </button>
            </div>
          </form>
        </PremiumDrawer>
      )}
    </div>
  );
}
