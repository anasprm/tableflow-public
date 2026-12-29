import React, { useState, useEffect, useCallback } from 'react';
import { NavLink, Outlet, useNavigate, useLocation, Link } from 'react-router-dom';
import {
  LayoutDashboard,
  ChefHat,
  UtensilsCrossed,
  Bike,
  ReceiptText,
  TrendingUp,
  BookOpen,
  QrCode,
  Users,
  Settings,
  Bell,
  Volume2,
  VolumeX,
  LogOut,
  ExternalLink,
  Menu,
  X,
  CheckCheck,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
  ChevronRight,
  Search,
  Keyboard,
} from 'lucide-react';
import CommandPalette from './CommandPalette.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useRealtime } from '../context/RealtimeContext.jsx';
import { apiFetch } from '../lib/api.js';
import { formatElapsed } from '../lib/format.js';
import { buildMenuUrl, buildDeliveryUrl } from '../lib/qr.js';
import { getPlan, planHasFeature } from '../lib/plans.js';

const NAV_GROUPS = [
  {
    label: 'Operations',
    items: [
      { to: '/app', label: 'Overview', icon: LayoutDashboard, feature: 'overview', end: true },
      { to: '/app/tables', label: 'Tables & POS', icon: UtensilsCrossed, feature: 'tables' },
      { to: '/app/kitchen', label: 'Kitchen Display', icon: ChefHat, feature: 'kitchen' },
      { to: '/app/delivery', label: 'Delivery & Pickup', icon: Bike, feature: 'delivery' },
    ],
  },
  {
    label: 'Menu & QR',
    items: [
      { to: '/app/menu', label: 'Menu', icon: BookOpen, feature: 'menu' },
      { to: '/app/qr-studio', label: 'QR Codes', icon: QrCode, feature: 'qr' },
    ],
  },
  {
    label: 'Business',
    items: [
      { to: '/app/billing', label: 'Bills & Invoices', icon: ReceiptText, feature: 'billing' },
      { to: '/app/revenue', label: 'Revenue & Expenses', icon: TrendingUp, feature: 'revenue' },
      { to: '/app/customers', label: 'Customers & Promos', icon: Users, feature: 'customers' },
      { to: '/app/settings', label: 'Settings', icon: Settings, feature: 'settings' },
    ],
  },
];

const ROUTE_TITLES = {
  '/app': 'Overview',
  '/app/tables': 'Tables & POS',
  '/app/kitchen': 'Kitchen Display',
  '/app/delivery': 'Delivery & Pickup',
  '/app/billing': 'Bills & Invoices',
  '/app/revenue': 'Revenue & Expenses',
  '/app/menu': 'Menu',
  '/app/qr-studio': 'QR Codes',
  '/app/customers': 'Customers & Promos',
  '/app/settings': 'Settings',
};

export default function Layout() {
  const { user, restaurant, logout, switchRole } = useAuth();
  const { connected, soundEnabled, setSoundEnabled, toasts, dismissToast, subscribe } = useRealtime();
  const navigate = useNavigate();
  const location = useLocation();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem('tf_sidebar_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const [alerts, setAlerts] = useState([]);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [roleModal, setRoleModal] = useState({ open: false, role: '', pin: '', error: '' });
  const [searchOpen, setSearchOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);

  const toggleCollapsed = () => {
    setCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('tf_sidebar_collapsed', next ? '1' : '0');
      } catch {}
      return next;
    });
  };

  const loadAlerts = useCallback(async () => {
    try {
      const data = await apiFetch('/api/admin/alerts');
      setAlerts(data.alerts || []);
    } catch {}
  }, []);

  useEffect(() => {
    loadAlerts();
    return subscribe((evt) => {
      if (['alert_created', 'alert_resolved', 'order_created', 'bill_paid'].includes(evt.type)) {
        loadAlerts();
      }
    });
  }, [loadAlerts, subscribe]);

  useEffect(() => {
    setSidebarOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    const onKey = (e) => {
      const tag = (e.target?.tagName || '').toLowerCase();
      const typing = tag === 'input' || tag === 'textarea' || tag === 'select' || e.target?.isContentEditable;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((o) => !o);
        return;
      }
      if (e.key === 'Escape') {
        setAlertsOpen(false);
        setSearchOpen(false);
        setShortcutsOpen(false);
        setRoleModal((m) => ({ ...m, open: false }));
        return;
      }
      if (typing) return;
      if (e.key === 'F2' || e.key === 'F3') {
        e.preventDefault();
        navigate('/app/tables');
      } else if (e.key === 'F6') {
        e.preventDefault();
        navigate('/app/kitchen');
      } else if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [navigate]);

  const resolveAlert = async (id) => {
    await apiFetch(`/api/admin/alerts/${id}/resolve`, { method: 'POST' });
    loadAlerts();
  };

  const resolveAll = async () => {
    await apiFetch('/api/admin/alerts/resolve-all', { method: 'POST' });
    loadAlerts();
  };

  const handleRoleSelect = async (nextRole) => {
    if (!nextRole || nextRole === user?.role) return;
    if (user?.role === 'owner') {
      try {
        await switchRole(nextRole);
      } catch (err) {
        setRoleModal({ open: true, role: nextRole, pin: '', error: err.message });
      }
      return;
    }
    setRoleModal({ open: true, role: nextRole, pin: '', error: '' });
  };

  const confirmRoleSwitch = async (e) => {
    e.preventDefault();
    try {
      await switchRole(roleModal.role, roleModal.pin);
      setRoleModal({ open: false, role: '', pin: '', error: '' });
    } catch (err) {
      setRoleModal((m) => ({ ...m, error: err.message }));
    }
  };

  const isKitchenFull = location.pathname === '/app/kitchen';
  const initials = (restaurant?.name || 'TF')
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  const currentPlan = getPlan(restaurant?.plan);
  const hasDelivery = planHasFeature(restaurant?.plan, 'delivery');
  const pageTitle = ROUTE_TITLES[location.pathname] || 'Workspace';

  const renderSidebar = (isCompact = false) => (
    <div className="flex h-full flex-col bg-[#122019] text-[#e7ece9]">
      {/* Brand */}
      <div className={`flex h-14 items-center border-b border-[#253c31] ${isCompact ? 'justify-center px-2' : 'justify-between px-4'}`}>
        <button
          onClick={() => navigate('/app')}
          title={restaurant?.name || 'TableFlow'}
          className="flex min-w-0 items-center gap-2.5 text-left"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#b84323] text-[11px] font-bold tracking-tight text-white">
            {initials}
          </div>
          {!isCompact && (
            <div className="min-w-0">
              <div className="truncate text-[13px] font-semibold tracking-tight text-white">
                {restaurant?.name || 'TableFlow'}
              </div>
              <div className="truncate text-[11px] text-[#8fa599]">
                {currentPlan.name}
              </div>
            </div>
          )}
        </button>
        {!isCompact && (
          <button
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
            className="rounded-lg p-1 text-[#8fa599] hover:bg-[#1a2d24] lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Navigation */}
      <nav aria-label="Workspace navigation" className="flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            {!isCompact && (
              <div className="mb-1.5 px-2.5 text-xs font-semibold uppercase tracking-wide text-[#9db5a7]">
                {group.label}
              </div>
            )}
            <div className="space-y-0.5">
              {group.items.map(({ to, label, icon: Icon, feature, end }) => {
                const locked = !planHasFeature(restaurant?.plan, feature);
                return (
                  <NavLink
                    key={to}
                    to={to}
                    end={end}
                    title={isCompact ? `${label}${locked ? ' (Upgrade required)' : ''}` : undefined}
                    className={({ isActive }) =>
                      `group relative flex items-center rounded-lg py-2 text-[13px] font-medium transition ${
                        isCompact ? 'justify-center px-2' : 'gap-2.5 px-2.5'
                      } ${
                        isActive
                          ? 'bg-[#1f3429] text-white'
                          : locked
                            ? 'text-[#9ab0a3] hover:bg-[#1a2d24]/80 hover:text-white'
                            : 'text-[#d3e0d8] hover:bg-[#1a2d24] hover:text-white'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && (
                          <span
                            aria-hidden="true"
                            className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-[#d96949]"
                          />
                        )}
                        <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-[#e88568]' : locked ? 'text-[#9ab0a3]' : 'text-[#a5bdb0] group-hover:text-white'}`} />
                        {!isCompact && <span className="flex-1 truncate">{label}</span>}
                        {!isCompact && locked && <Lock className="h-3.5 w-3.5 shrink-0 text-[#9ab0a3]" aria-label="Locked" />}
                      </>
                    )}
                  </NavLink>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Live Customer Links */}
      {!isCompact && (
        <div className="border-t border-[#253c31] px-3 py-3">
          <div className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-[#9db5a7]">
            Customer Views
          </div>
          <div className={hasDelivery ? 'grid grid-cols-2 gap-1.5' : 'grid grid-cols-1'}>
            <a
              href={buildMenuUrl(restaurant?.slug || '', 'T-01')}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-center gap-1 rounded-lg border border-[#2a4337] bg-[#16271f] px-2 py-1.5 text-xs font-medium text-[#e0eae4] transition hover:border-[#3c5e4d] hover:text-white"
            >
              QR Menu <ExternalLink className="h-3 w-3 opacity-80" />
            </a>
            {hasDelivery && (
              <a
                href={buildDeliveryUrl(restaurant?.slug || '')}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-center gap-1 rounded-lg border border-[#2a4337] bg-[#16271f] px-2 py-1.5 text-xs font-medium text-[#e0eae4] transition hover:border-[#3c5e4d] hover:text-white"
              >
                Delivery <ExternalLink className="h-3 w-3 opacity-80" />
              </a>
            )}
          </div>
        </div>
      )}

      {/* Account & Role */}
      <div className="border-t border-[#253c31] p-2.5">
        {!isCompact ? (
          <>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-[#253c31] bg-[#16271f] px-2.5 py-2">
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-white">{user?.name}</div>
                <div className="text-xs capitalize text-[#a8bbb0]">{user?.role}</div>
              </div>
              <select
                aria-label="Switch staff role"
                value={user?.role || 'owner'}
                onChange={(e) => handleRoleSelect(e.target.value)}
                className="rounded-md border border-[#3a5c4a] bg-[#122019] px-1.5 py-1 text-xs font-medium text-white outline-none"
              >
                <option value="owner">Owner</option>
                <option value="manager">Manager</option>
                <option value="kitchen">Kitchen</option>
                <option value="waiter">Waiter</option>
                <option value="cashier">Cashier</option>
              </select>
            </div>
            <button
              onClick={() => {
                logout();
                navigate('/');
              }}
              className="mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-[#9fb3a8] transition hover:bg-[#1a2d24] hover:text-white"
            >
              <LogOut className="h-3.5 w-3.5" /> Sign out
            </button>
          </>
        ) : (
          <button
            onClick={() => {
              logout();
              navigate('/');
            }}
            title="Sign out"
            aria-label="Sign out"
            className="flex w-full items-center justify-center rounded-lg py-2 text-[#9fb3a8] transition hover:bg-[#1a2d24] hover:text-white"
          >
            <LogOut className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-[#f6f5f1]">
      {/* Desktop Sidebar */}
      <aside
        className={`no-print sticky top-0 hidden h-screen shrink-0 transition-[width] duration-150 lg:block ${
          collapsed ? 'w-[68px]' : 'w-[244px]'
        }`}
      >
        {renderSidebar(collapsed)}
      </aside>

      {/* Mobile Drawer */}
      {sidebarOpen && (
        <div className="no-print fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true" aria-label="Navigation menu">
          <div className="w-[260px] shadow-2xl">{renderSidebar(false)}</div>
          <div className="flex-1 bg-black/50 backdrop-blur-[1px]" onClick={() => setSidebarOpen(false)} />
        </div>
      )}

      {/* Main Column */}
      <div className={`flex min-w-0 flex-1 flex-col ${isKitchenFull ? 'bg-[#0c110e]' : ''}`}>
        {/* Top Bar */}
        <header
          className={`no-print sticky top-0 z-30 flex h-14 items-center justify-between border-b px-4 backdrop-blur-md lg:px-6 ${
            isKitchenFull
              ? 'border-[#223229] bg-[#101814]/95 text-white'
              : 'border-[#e4e1d9] bg-white/95 text-[#141715]'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
              className={`rounded-lg p-1.5 lg:hidden ${isKitchenFull ? 'hover:bg-[#1a2d24]' : 'hover:bg-[#efede7]'}`}
            >
              <Menu className="h-4 w-4" />
            </button>
            <button
              onClick={toggleCollapsed}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className={`hidden rounded-lg p-1.5 transition lg:inline-flex ${
                isKitchenFull ? 'text-[#8fa599] hover:bg-[#1a2d24] hover:text-white' : 'text-[#6e7671] hover:bg-[#efede7] hover:text-[#141715]'
              }`}
            >
              {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>

            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
              <span className={`hidden truncate text-xs sm:inline ${isKitchenFull ? 'text-[#8fa599]' : 'text-[#6e7671]'}`}>
                {restaurant?.name}
              </span>
              <ChevronRight className={`hidden h-3.5 w-3.5 shrink-0 sm:inline ${isKitchenFull ? 'text-[#486355]' : 'text-[#cfcac0]'}`} />
              <span className={`truncate font-semibold tracking-tight ${isKitchenFull ? 'text-white' : 'text-[#141715]'}`}>
                {pageTitle}
              </span>
            </nav>

            <span
              className={`ml-1 hidden items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium md:inline-flex ${
                connected
                  ? isKitchenFull
                    ? 'border-emerald-500/30 bg-emerald-500/15 text-emerald-300'
                    : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                  : 'border-amber-200 bg-amber-50 text-amber-800'
              }`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-emerald-500' : 'bg-amber-500'}`} />
              {connected ? 'Online' : 'Reconnecting'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={() => setSearchOpen(true)}
              aria-label="Global search"
              className={`flex h-8 items-center gap-2 rounded-lg border px-2.5 text-xs font-medium transition ${
                isKitchenFull
                  ? 'border-[#253c31] bg-[#16271f] text-[#d1ddd6] hover:bg-[#1f3429]'
                  : 'border-[#e4e1d9] bg-[#faf9f6] text-[#525c56] hover:border-[#cfcac0]'
              }`}
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Search</span>
              <kbd className="hidden rounded border border-current/20 px-1 font-mono text-xs opacity-70 lg:inline">⌘K</kbd>
            </button>
            <button
              onClick={() => setShortcutsOpen(true)}
              title="Keyboard shortcuts (?)"
              aria-label="Keyboard shortcuts"
              className={`hidden h-8 w-8 items-center justify-center rounded-lg border transition lg:flex ${
                isKitchenFull
                  ? 'border-[#253c31] bg-[#16271f] text-[#d1ddd6] hover:bg-[#1f3429]'
                  : 'border-[#e4e1d9] bg-white text-[#444d47] hover:bg-[#faf9f6]'
              }`}
            >
              <Keyboard className="h-3.5 w-3.5" />
            </button>
            <Link
              to="/app/settings"
              className={`hidden rounded-md border px-2 py-1 text-[11px] font-medium transition xl:inline-flex ${
                isKitchenFull
                  ? 'border-[#253c31] bg-[#16271f] text-[#b3c3ba] hover:text-white'
                  : 'border-[#e4e1d9] bg-[#faf9f6] text-[#4a524d] hover:border-[#cfcac0]'
              }`}
            >
              {currentPlan.name}
            </Link>

            <button
              onClick={() => setSoundEnabled((s) => !s)}
              title={soundEnabled ? 'Mute order chime' : 'Enable order chime'}
              aria-label={soundEnabled ? 'Mute order chime' : 'Enable order chime'}
              className={`flex h-8 w-8 items-center justify-center rounded-lg border transition ${
                isKitchenFull
                  ? 'border-[#253c31] bg-[#16271f] text-[#d1ddd6] hover:bg-[#1f3429]'
                  : 'border-[#e4e1d9] bg-white text-[#4a524d] hover:bg-[#faf9f6]'
              }`}
            >
              {soundEnabled ? <Volume2 className="h-3.5 w-3.5 text-[#b84323]" /> : <VolumeX className="h-3.5 w-3.5 opacity-55" />}
            </button>

            <div className="relative">
              <button
                onClick={() => setAlertsOpen((o) => !o)}
                aria-expanded={alertsOpen}
                aria-label={`Alerts (${alerts.length} pending)`}
                className={`relative flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition ${
                  isKitchenFull
                    ? 'border-[#253c31] bg-[#16271f] text-[#e7ece9] hover:bg-[#1f3429]'
                    : 'border-[#e4e1d9] bg-white text-[#141715] hover:bg-[#faf9f6]'
                }`}
              >
                <Bell className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Alerts</span>
                {alerts.length > 0 && (
                  <span className="font-mono-num flex h-4 min-w-4 items-center justify-center rounded-md bg-[#b84323] px-1 text-[10px] font-semibold text-white">
                    {alerts.length}
                  </span>
                )}
              </button>

              {alertsOpen && (
                <>
                  <div className="fixed inset-0 z-30" onClick={() => setAlertsOpen(false)} />
                  <div
                    role="region"
                    aria-label="Pending alerts"
                    className="absolute right-0 z-40 mt-2 w-80 overflow-hidden rounded-xl border border-[#e4e1d9] bg-white text-[#141715] shadow-xl"
                  >
                    <div className="flex items-center justify-between border-b border-[#efede7] px-4 py-2.5">
                      <span className="text-xs font-semibold">Pending Alerts</span>
                      {alerts.length > 0 && (
                        <button
                          onClick={resolveAll}
                          className="flex items-center gap-1 text-[11px] font-medium text-[#b84323] hover:underline"
                        >
                          <CheckCheck className="h-3.5 w-3.5" /> Clear all
                        </button>
                      )}
                    </div>
                    <div className="max-h-80 divide-y divide-[#efede7] overflow-y-auto">
                      {alerts.length === 0 ? (
                        <div className="px-4 py-8 text-center text-xs text-[#6e7671]">No pending alerts.</div>
                      ) : (
                        alerts.map((a) => (
                          <div key={a.id} className="flex items-start justify-between gap-2 px-4 py-3 hover:bg-[#faf9f6]">
                            <div className="min-w-0">
                              <span
                                className={`inline-block rounded-md border px-1.5 py-0.5 text-[10px] font-semibold uppercase ${
                                  a.type === 'request_bill'
                                    ? 'border-[#eed3ca] bg-[#fbf3f0] text-[#96341a]'
                                    : a.type === 'call_waiter'
                                      ? 'border-amber-200 bg-amber-50 text-amber-900'
                                      : a.type === 'low_stock'
                                        ? 'border-red-200 bg-red-50 text-red-800'
                                        : 'border-blue-200 bg-blue-50 text-blue-800'
                                }`}
                              >
                                {a.type.replace(/_/g, ' ')}
                              </span>
                              <p className="mt-1 text-xs font-medium text-[#141715]">{a.message}</p>
                              <p className="mt-0.5 text-[10px] text-[#6e7671]">{formatElapsed(a.created_at)}</p>
                            </div>
                            <button
                              onClick={() => resolveAlert(a.id)}
                              className="tf-btn-secondary shrink-0 px-2 py-1 text-[10px]"
                            >
                              Done
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="min-w-0 flex-1 pb-16 lg:pb-0">
          <Outlet />
        </main>
      </div>

      {/* Phone Bottom Bar */}
      <nav aria-label="Mobile quick navigation" className="no-print fixed inset-x-0 bottom-0 z-30 flex h-14 items-center justify-around border-t border-[#e4e1d9] bg-white lg:hidden">
        {[
          { to: '/app', label: 'Home', icon: LayoutDashboard, end: true },
          { to: '/app/tables', label: 'Tables', icon: UtensilsCrossed },
          { to: '/app/kitchen', label: 'Kitchen', icon: ChefHat },
          { to: '/app/billing', label: 'Bills', icon: ReceiptText },
          { to: '/app/menu', label: 'Menu', icon: BookOpen },
        ].map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              `flex flex-col items-center justify-center gap-0.5 px-3 py-1 text-xs font-medium ${
                isActive ? 'text-[#b84323]' : 'text-[#525c56]'
              }`
            }
          >
            <Icon className="h-4 w-4" />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>

      <CommandPalette open={searchOpen} onClose={() => setSearchOpen(false)} currencySymbol={restaurant?.currency_symbol || '₹'} />

      {shortcutsOpen && (
        <div className="tf-animate-fade no-print fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onClick={() => setShortcutsOpen(false)}>
          <div className="tf-animate-modal w-full max-w-sm rounded-xl border border-[#e4e1d9] bg-white p-5 shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b border-zinc-100 pb-2.5">
              <h3 className="text-sm font-semibold text-zinc-950">Keyboard Shortcuts</h3>
              <button onClick={() => setShortcutsOpen(false)} className="rounded p-1 text-zinc-500 hover:bg-zinc-100"><X className="h-4 w-4" /></button>
            </div>
            <div className="mt-3 space-y-2 text-xs">
              {[
                ['Ctrl + K', 'Global search'],
                ['F2 / F3', 'Open Tables & POS'],
                ['F6', 'Open Kitchen Display'],
                ['Ctrl + P', 'Print current view / receipt'],
                ['Esc', 'Close open dialog'],
                ['?', 'Show shortcuts'],
              ].map(([key, desc]) => (
                <div key={key} className="flex items-center justify-between">
                  <span className="text-zinc-700">{desc}</span>
                  <kbd className="rounded border border-zinc-200 bg-zinc-50 px-2 py-0.5 font-mono text-xs font-medium text-zinc-800">{key}</kbd>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Role Switch PIN Modal */}
      {roleModal.open && (
        <div className="tf-animate-fade no-print fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label="Enter staff PIN">
          <form onSubmit={confirmRoleSwitch} className="tf-animate-modal w-full max-w-xs rounded-xl border border-[#e4e1d9] bg-white p-5 shadow-2xl">
            <h3 className="text-sm font-semibold text-zinc-950 capitalize">Switch to {roleModal.role}</h3>
            <p className="mt-1 text-xs text-zinc-600">Enter the PIN for the {roleModal.role} account to continue.</p>
            <input
              type="password"
              inputMode="numeric"
              autoFocus
              required
              value={roleModal.pin}
              onChange={(e) => setRoleModal((m) => ({ ...m, pin: e.target.value, error: '' }))}
              placeholder="4–6 digit PIN"
              className="tf-input font-mono-num mt-3 px-3 py-2 text-sm tracking-widest"
            />
            {roleModal.error && <p className="mt-2 text-xs font-medium text-red-700">{roleModal.error}</p>}
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => setRoleModal({ open: false, role: '', pin: '', error: '' })} className="tf-btn-secondary flex-1 py-2 text-xs">
                Cancel
              </button>
              <button type="submit" className="tf-btn-primary flex-1 py-2 text-xs">
                Unlock
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Live Toast Stack */}
      <div aria-live="polite" className="no-print fixed bottom-16 right-4 z-50 flex flex-col gap-2 lg:bottom-4">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="tf-animate-bar flex w-[calc(100vw-2rem)] max-w-80 items-start justify-between gap-3 rounded-xl border border-[#253c31] bg-[#122019] px-4 py-3 text-white shadow-xl"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    t.tone === 'emerald' ? 'bg-emerald-400' : t.tone === 'amber' ? 'bg-amber-400' : 'bg-[#e88568]'
                  }`}
                />
                <p className="text-xs font-semibold">{t.title}</p>
              </div>
              <p className="mt-0.5 text-xs text-[#b3c3ba]">{t.body}</p>
            </div>
            <button onClick={() => dismissToast(t.id)} aria-label="Dismiss notification" className="text-[#8fa599] hover:text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
