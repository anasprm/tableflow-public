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
  ClipboardCheck,
  Send,
  Undo2,
  Video,
} from 'lucide-react';
import CommandPalette from './CommandPalette.jsx';
import { useAuth } from '../context/AuthContext.jsx';
import { useRealtime } from '../context/RealtimeContext.jsx';
import { apiFetch } from '../lib/api.js';
import { formatElapsed } from '../lib/format.js';
import { buildMenuUrl, buildDeliveryUrl } from '../lib/qr.js';
import { getPlan, isSubscriptionExpired, planHasFeature } from '../lib/plans.js';
import { PremiumModal } from './PremiumOverlay.jsx';

const NAV_GROUPS = [
  {
    label: 'Operations',
    items: [
      { to: '/app', label: 'Overview', icon: LayoutDashboard, feature: 'overview', end: true },
      { to: '/app/tables', label: 'Tables & POS', icon: UtensilsCrossed, feature: 'tables' },
      { to: '/app/waiter', label: 'Waiter View', icon: Send, feature: 'tables' },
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
      { to: '/app/day-close', label: 'Day Close', icon: ClipboardCheck, feature: 'billing' },
      { to: '/app/revenue', label: 'Revenue & Expenses', icon: TrendingUp, feature: 'revenue' },
      { to: '/app/customers', label: 'Customers & Promos', icon: Users, feature: 'customers' },
      { to: '/app/settings', label: 'Settings', icon: Settings, feature: 'settings' },
      { to: '/app/cctv', label: 'CCTV', icon: Video, feature: 'overview', ownerOnly: true },
    ],
  },
];

const ROUTE_TITLES = {
  '/app': 'Overview',
  '/app/tables': 'Tables & POS',
  '/app/waiter': 'Waiter Handheld',
  '/app/kitchen': 'Kitchen Display',
  '/app/delivery': 'Delivery & Pickup',
  '/app/billing': 'Bills & Invoices',
  '/app/day-close': 'Day Close',
  '/app/revenue': 'Revenue & Expenses',
  '/app/menu': 'Menu',
  '/app/qr-studio': 'QR Codes',
  '/app/customers': 'Customers & Promos',
  '/app/settings': 'Settings',
  '/app/cctv': 'CCTV',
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
  const [clearedAlertIds, setClearedAlertIds] = useState([]);
  const [firstTable, setFirstTable] = useState(null);
  const [roleModal, setRoleModal] = useState({ open: false, role: '', pin: '', error: '' });
  const [searchOpen, setSearchOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  const [subscriptionCheckAt, setSubscriptionCheckAt] = useState(() => new Date());
  const isMac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent || '');
  const subscriptionExpired = isSubscriptionExpired(restaurant, subscriptionCheckAt);

  useEffect(() => {
    const onOnline = () => setOffline(false);
    const onOffline = () => setOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => setSubscriptionCheckAt(new Date()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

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
    apiFetch('/api/admin/tables').then((d) => setFirstTable(d.tables?.[0] || null)).catch(() => {});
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
    if (user?.role === 'waiter' && location.pathname === '/app') {
      navigate('/app/waiter', { replace: true });
    } else if (user?.role === 'kitchen' && location.pathname === '/app') {
      navigate('/app/kitchen', { replace: true });
    }
  }, [user?.role, location.pathname, navigate]);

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
    const res = await apiFetch('/api/admin/alerts/resolve-all', { method: 'POST' });
    if (res?.clearedIds?.length > 0) {
      setClearedAlertIds(res.clearedIds);
    }
    loadAlerts();
  };

  const undoResolveAll = async () => {
    if (!clearedAlertIds.length) return;
    await apiFetch('/api/admin/alerts/unresolve', { method: 'POST', body: { ids: clearedAlertIds } });
    setClearedAlertIds([]);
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
    <div className="flex h-full flex-col bg-[#171a1c] text-[#eef0f2]">
      {/* Brand */}
      <div className={`flex h-14 items-center border-b border-[#2f3439] ${isCompact ? 'justify-center px-2' : 'justify-between px-4'}`}>
        <button
          onClick={() => navigate('/app')}
          title={restaurant?.name || 'TableFlow'}
          className="flex min-w-0 items-center gap-2.5 text-left"
        >
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#d9480f] text-xs font-bold tracking-tight text-white">
            {initials}
          </div>
          {!isCompact && (
            <div className="min-w-0">
              <div className="truncate text-[13px] font-semibold tracking-tight text-white">
                {restaurant?.name || 'TableFlow'}
              </div>
              <div className="truncate text-xs text-[#98a0a8]">
                {currentPlan.name}
              </div>
            </div>
          )}
        </button>
        {!isCompact && (
          <button
            onClick={() => setSidebarOpen(false)}
            aria-label="Close navigation"
            className="rounded-lg p-1 text-[#98a0a8] hover:bg-[#222629] lg:hidden"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Navigation */}
      <nav aria-label="Workspace navigation" className="tf-workspace-nav flex-1 space-y-5 overflow-y-auto px-2.5 py-4">
        {NAV_GROUPS.map((group) => (
          <div key={group.label}>
            {!isCompact && (
              <div className="mb-1.5 px-2.5 text-xs font-semibold uppercase tracking-wide text-ink-3">
                {group.label}
              </div>
            )}
            <div className="space-y-0.5">
              {group.items.map(({ to, label, icon: Icon, feature, end, ownerOnly }) => {
                if (ownerOnly && user?.role !== 'owner') return null;
                if (user?.role === 'kitchen' && to !== '/app/kitchen') return null;
                if (user?.role === 'waiter' && !['/app/waiter', '/app/tables', '/app/delivery'].includes(to)) return null;
                if (user?.role === 'cashier' && ['/app/revenue', '/app/settings', '/app/cctv'].includes(to)) return null;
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
                          ? 'bg-accent-soft text-accent-hover'
                          : locked
                            ? 'text-ink-3 hover:bg-subtle hover:text-ink'
                            : 'text-ink-2 hover:bg-subtle hover:text-ink'
                      }`
                    }
                  >
                    {({ isActive }) => (
                      <>
                        {isActive && (
                          <span
                            aria-hidden="true"
                            className="absolute left-0 top-1.5 bottom-1.5 w-[3px] rounded-r bg-accent"
                          />
                        )}
                        <Icon className={`h-4 w-4 shrink-0 ${isActive ? 'text-accent-hover' : locked ? 'text-ink-3' : 'text-ink-3 group-hover:text-ink'}`} />
                        {!isCompact && <span className="flex-1 truncate">{label}</span>}
                        {!isCompact && locked && <Lock className="h-3.5 w-3.5 shrink-0 text-ink-3" aria-label="Locked" />}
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
        <div className="border-t border-line px-3 py-3">
          <div className="mb-1.5 px-1 text-xs font-semibold uppercase tracking-wide text-ink-3">
            Customer Views
          </div>
          <div className={hasDelivery ? 'grid grid-cols-2 gap-1.5' : 'grid grid-cols-1'}>
            <a
              href={buildMenuUrl(restaurant?.slug || '', firstTable?.code || '', firstTable?.qr_token || '')}
              target="_blank"
              rel="noreferrer"
              className="flex items-center justify-center gap-1 rounded-lg border border-line bg-surface px-2 py-1.5 text-xs font-medium text-ink-2 transition hover:border-line-strong hover:bg-subtle hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
            >
              QR Menu <ExternalLink className="h-3 w-3 opacity-80" />
            </a>
            {hasDelivery && (
              <a
                href={buildDeliveryUrl(restaurant?.slug || '')}
                target="_blank"
                rel="noreferrer"
                className="flex items-center justify-center gap-1 rounded-lg border border-line bg-surface px-2 py-1.5 text-xs font-medium text-ink-2 transition hover:border-line-strong hover:bg-subtle hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
              >
                Delivery <ExternalLink className="h-3 w-3 opacity-80" />
              </a>
            )}
          </div>
        </div>
      )}

      {/* Account (C7: casual role switcher removed from production sidebar) */}
      <div className="border-t border-line p-2.5">
        {!isCompact ? (
          <>
            <div className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface px-2.5 py-2">
              <div className="min-w-0">
                <div className="truncate text-xs font-semibold text-ink">{user?.name}</div>
                <div className="text-xs capitalize text-ink-2">{user?.role} · {currentPlan.name}</div>
              </div>
            </div>
            <button
              onClick={() => {
                logout();
                navigate('/');
              }}
              className="mt-1.5 flex w-full items-center justify-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-medium text-ink-2 transition hover:bg-subtle hover:text-ink focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent focus-visible:outline-offset-2"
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
            className="flex w-full items-center justify-center rounded-lg py-2 text-[#a8b0b8] transition hover:bg-[#222629] hover:text-white"
          >
            <LogOut className="h-4 w-4" />
          </button>
        )}
      </div>
    </div>
  );

  if (subscriptionExpired && location.pathname !== '/app/settings') {
    const canOpenSettings = user?.role === 'owner' || user?.role === 'manager';
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#faf9f7] p-5">
        <section className="w-full max-w-lg rounded-2xl border border-[#e5e3dc] bg-white p-7 shadow-sm">
          <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-red-50 text-red-700">
            <Lock className="h-5 w-5" />
          </div>
          <h1 className="mt-4 text-xl font-bold text-[#141618]">Subscription expired</h1>
          <p className="mt-2 text-sm leading-relaxed text-[#636b73]">
            Restaurant operations are locked. Sign-in remains available, and Settings can still be used to renew the licence and manage backups.
          </p>
          {canOpenSettings ? (
            <Link to="/app/settings" className="tf-btn-primary mt-5 inline-flex px-4 py-2.5 text-sm">
              Open Settings
            </Link>
          ) : (
            <p className="mt-5 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
              Contact the restaurant owner to renew the subscription.
            </p>
          )}
          <button
            onClick={() => {
              logout();
              navigate('/');
            }}
            className="ml-3 mt-5 rounded-lg px-3 py-2.5 text-sm font-medium text-[#636b73] hover:bg-[#f5f4f0]"
          >
            Sign out
          </button>
        </section>
      </main>
    );
  }

  return (
    <div className="flex min-h-screen bg-[#faf9f7]">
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
          <div className="w-[260px] shadow-xl">{renderSidebar(false)}</div>
          <div className="flex-1 bg-black/50" onClick={() => setSidebarOpen(false)} />
        </div>
      )}

      {/* Main Column */}
      <div className={`flex min-w-0 flex-1 flex-col ${isKitchenFull ? 'bg-[#0f1113]' : ''}`}>
        {/* Top Bar */}
        <header
          className={`no-print sticky top-0 z-30 flex h-14 items-center justify-between border-b px-4 lg:px-6 ${
            isKitchenFull
              ? 'border-[#2a2f33] bg-[#141719] text-white'
              : 'border-[#e5e3dc] bg-white text-[#141618]'
          }`}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <button
              onClick={() => setSidebarOpen(true)}
              aria-label="Open navigation"
              className={`rounded-lg p-1.5 lg:hidden ${isKitchenFull ? 'hover:bg-[#222629]' : 'hover:bg-[#efede8]'}`}
            >
              <Menu className="h-4 w-4" />
            </button>
            <button
              onClick={toggleCollapsed}
              title={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
              className={`hidden rounded-lg p-1.5 transition lg:inline-flex ${
                isKitchenFull ? 'text-[#98a0a8] hover:bg-[#222629] hover:text-white' : 'text-[#636b73] hover:bg-[#efede8] hover:text-[#141618]'
              }`}
            >
              {collapsed ? <PanelLeftOpen className="h-4 w-4" /> : <PanelLeftClose className="h-4 w-4" />}
            </button>

            <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm">
              <span className={`hidden truncate text-xs sm:inline ${isKitchenFull ? 'text-[#98a0a8]' : 'text-[#636b73]'}`}>
                {restaurant?.name}
              </span>
              <ChevronRight className={`hidden h-3.5 w-3.5 shrink-0 sm:inline ${isKitchenFull ? 'text-[#565e66]' : 'text-[#d0cec6]'}`} />
              <span className={`truncate font-semibold tracking-tight ${isKitchenFull ? 'text-white' : 'text-[#141618]'}`}>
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
                  ? 'border-[#2f3439] bg-[#1f2326] text-[#d8dce0] hover:bg-[#272c30]'
                  : 'border-[#e5e3dc] bg-[#f5f4f0] text-[#5c646c] hover:border-[#d0cec6]'
              }`}
            >
              <Search className="h-3.5 w-3.5" />
              <span className="hidden md:inline">Search</span>
              <kbd className="hidden rounded border border-current/20 px-1 font-mono text-xs opacity-70 lg:inline">{isMac ? '⌘K' : 'Ctrl K'}</kbd>
            </button>
            <button
              onClick={() => setShortcutsOpen(true)}
              title="Keyboard shortcuts (?)"
              aria-label="Keyboard shortcuts"
              className={`hidden h-8 w-8 items-center justify-center rounded-lg border transition lg:flex ${
                isKitchenFull
                  ? 'border-[#2f3439] bg-[#1f2326] text-[#d8dce0] hover:bg-[#272c30]'
                  : 'border-[#e5e3dc] bg-white text-[#495057] hover:bg-[#f5f4f0]'
              }`}
            >
              <Keyboard className="h-3.5 w-3.5" />
            </button>

            <button
              onClick={() => setSoundEnabled((s) => !s)}
              title={soundEnabled ? 'Mute order chime' : 'Enable order chime'}
              aria-label={soundEnabled ? 'Mute order chime' : 'Enable order chime'}
              className={`flex h-8 w-8 items-center justify-center rounded-lg border transition ${
                isKitchenFull
                  ? 'border-[#2f3439] bg-[#1f2326] text-[#d8dce0] hover:bg-[#272c30]'
                  : 'border-[#e5e3dc] bg-white text-[#495057] hover:bg-[#f5f4f0]'
              }`}
            >
              {soundEnabled ? <Volume2 className="h-3.5 w-3.5 text-[#d9480f]" /> : <VolumeX className="h-3.5 w-3.5 opacity-55" />}
            </button>

            <div className="relative">
              <button
                onClick={() => setAlertsOpen((o) => !o)}
                aria-expanded={alertsOpen}
                aria-label={`Alerts (${alerts.length} pending)`}
                className={`relative flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-medium transition ${
                  isKitchenFull
                    ? 'border-[#2f3439] bg-[#1f2326] text-[#eef0f2] hover:bg-[#272c30]'
                    : 'border-[#e5e3dc] bg-white text-[#141618] hover:bg-[#f5f4f0]'
                }`}
              >
                <Bell className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Alerts</span>
                {alerts.length > 0 && (
                  <span className="font-mono-num flex h-5 min-w-5 items-center justify-center rounded-md bg-[#d9480f] px-1 text-xs font-semibold text-white">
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
                    className="absolute right-0 z-40 mt-2 w-80 overflow-hidden rounded-xl border border-[#e5e3dc] bg-white text-[#141618] shadow-xl"
                  >
                    <div className="flex items-center justify-between border-b border-[#efede8] px-4 py-2.5">
                      <span className="text-xs font-semibold">Pending Alerts</span>
                      <div className="flex items-center gap-2">
                        {clearedAlertIds.length > 0 && (
                          <button
                            onClick={undoResolveAll}
                            className="flex items-center gap-1 text-xs font-medium text-emerald-700 hover:underline"
                          >
                            <Undo2 className="h-3 w-3" /> Undo
                          </button>
                        )}
                        {alerts.length > 0 && (
                          <button
                            onClick={resolveAll}
                            title="Clears non-payment alerts only"
                            className="flex items-center gap-1 text-xs font-medium text-[#d9480f] hover:underline"
                          >
                            <CheckCheck className="h-3.5 w-3.5" /> Clear non-payment
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="max-h-80 divide-y divide-[#efede8] overflow-y-auto">
                      {alerts.length === 0 ? (
                        <div className="px-4 py-8 text-center text-xs text-[#636b73]">No pending alerts.</div>
                      ) : (
                        alerts.map((a) => (
                          <div key={a.id} className="flex items-start justify-between gap-2 px-4 py-3 hover:bg-[#f5f4f0]">
                            <div className="min-w-0">
                              <span
                                className={`inline-block rounded-md border px-1.5 py-0.5 text-xs font-semibold uppercase ${
                                  a.type === 'request_bill'
                                    ? 'border-[#ffd8c4] bg-[#fff4ee] text-[#b83c0c]'
                                    : a.type === 'call_waiter'
                                      ? 'border-amber-200 bg-amber-50 text-amber-900'
                                      : a.type === 'low_stock'
                                        ? 'border-red-200 bg-red-50 text-red-800'
                                        : 'border-blue-200 bg-blue-50 text-blue-800'
                                }`}
                              >
                                {a.type.replace(/_/g, ' ')}
                              </span>
                              <p className="mt-1 text-xs font-medium text-[#141618]">{String(a.message || '').replace(/\b1 items\b/g, '1 item')}</p>
                              <p className="mt-0.5 text-xs text-[#5c646c]">{formatElapsed(a.created_at)}</p>
                            </div>
                            <div className="flex shrink-0 flex-col gap-1">
                              {a.bill_id && ['payment_claimed', 'request_bill'].includes(a.type) && (
                                <Link
                                  to={`/app/billing?bill=${a.bill_id}`}
                                  onClick={() => setAlertsOpen(false)}
                                  className="tf-btn-primary px-2 py-1 text-xs"
                                >
                                  View Bill
                                </Link>
                              )}
                              <button
                                onClick={() => resolveAlert(a.id)}
                                className="tf-btn-secondary px-2 py-1 text-xs"
                              >
                                Done
                              </button>
                            </div>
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
          {offline && (
            <div role="status" className="sticky top-0 z-20 border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs font-semibold text-amber-900">
              You are offline. TableFlow can keep the open screen visible; changes will not be sent until the connection returns.
            </div>
          )}
          <Outlet />
        </main>
      </div>

      {/* Phone Bottom Bar */}
      <nav aria-label="Mobile quick navigation" className="no-print fixed inset-x-0 bottom-0 z-30 flex h-14 items-center justify-around border-t border-[#e5e3dc] bg-white lg:hidden">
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
                isActive ? 'text-[#d9480f]' : 'text-[#5c646c]'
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
        <PremiumModal open onClose={() => setShortcutsOpen(false)} title="Keyboard Shortcuts" description="Fast actions for daily operations." size="sm">
            <div className="space-y-2 text-xs">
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
        </PremiumModal>
      )}

      {/* Role Switch PIN Modal */}
      {roleModal.open && (
        <PremiumModal open onClose={() => setRoleModal({ open: false, role: '', pin: '', error: '' })} title={`Switch to ${roleModal.role}`} description={`Enter the PIN for the ${roleModal.role} account to continue.`} size="sm">
          <form onSubmit={confirmRoleSwitch}>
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
        </PremiumModal>
      )}

      {/* Live Toast Stack */}
      <div aria-live="polite" className="no-print fixed bottom-16 right-4 z-50 flex flex-col gap-2 lg:bottom-4">
        {toasts.map((t) => (
          <div
            key={t.id}
            className="tf-animate-bar flex w-[calc(100vw-2rem)] max-w-80 items-start justify-between gap-3 rounded-xl border border-[#2f3439] bg-[#171a1c] px-4 py-3 text-white shadow-xl"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span
                  className={`h-1.5 w-1.5 rounded-full ${
                    t.tone === 'emerald' ? 'bg-emerald-400' : t.tone === 'amber' ? 'bg-amber-400' : 'bg-[#ff922b]'
                  }`}
                />
                <p className="text-xs font-semibold">{t.title}</p>
              </div>
              <p className="mt-0.5 text-xs text-[#c7cdd2]">{t.body}</p>
            </div>
            <button onClick={() => dismissToast(t.id)} aria-label="Dismiss notification" className="text-[#98a0a8] hover:text-white">
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
